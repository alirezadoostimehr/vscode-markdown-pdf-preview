import {strict as assert} from 'node:assert';
import {execFileSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {test} from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';

import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs';
import {_electron as electron, type Page} from 'playwright-core';

const EXECUTABLE =
  process.env.VSCODE_EXECUTABLE ??
  (process.platform === 'darwin'
    ? '/Applications/Visual Studio Code.app/Contents/MacOS/Code'
    : '/usr/share/code/code');

async function waitForPdf(page: Page, text: string) {
  // VS Code recreates the webview frame when moving between groups.
  for (let attempt = 0; attempt < 100; attempt++) {
    const frame = page.frames().find(f => f.url().includes('/fake.html'));
    if (frame) {
      const layer = frame.locator('.textLayer').first();
      const value = await layer.textContent({timeout: 200}).catch(() => null);
      if (value?.includes(text)) return frame;
    }
    await delay(100);
  }
  throw new Error('Missing PDF text: ' + text);
}

void test(
  'switch views, preserve tabs and export the latest unsaved edit',
  {timeout: 90000},
  async t => {
    // Keep the path short enough for macOS domain sockets.
    const temp = await mkdtemp(
      join(process.platform === 'darwin' ? '/tmp' : tmpdir(), 'pdf-ui-'),
    );
    const profile = join(temp, 'profile');
    const source = join(temp, 'Preview.md');
    const target = join(temp, 'Preview.pdf');
    const other = join(temp, 'Notes.txt');
    const args = [
      '--user-data-dir=' + profile,
      '--extensions-dir=' + join(temp, 'extensions'),
    ];
    await mkdir(join(profile, 'User'), {recursive: true});
    await writeFile(
      join(profile, 'User', 'settings.json'),
      JSON.stringify({
        'files.simpleDialog.enable': true,
        'workbench.startupEditor': 'none',
        'workbench.editor.openSideBySideDirection': 'down',
        'editor.minimap.enabled': false,
        'breadcrumbs.enabled': false,
        'chat.disableAIFeatures': true,
        'telemetry.telemetryLevel': 'off',
        'workbench.tips.enabled': false,
      }),
    );
    await copyFile('test/fixtures/Preview.md', source);
    await writeFile(other, 'Keep this tab open.');
    if (process.env.VSIX) {
      execFileSync(
        'code',
        [...args, '--install-extension', resolve(process.env.VSIX)],
        {stdio: 'inherit'},
      );
    } else {
      args.push('--extensionDevelopmentPath=' + process.cwd());
    }
    const app = await electron.launch({
      executablePath: EXECUTABLE,
      args: [
        ...args,
        '--disable-workspace-trust',
        '--disable-updates',
        '--skip-welcome',
        '--skip-release-notes',
        '--disable-gpu',
        '--new-window',
        other,
        source,
      ],
    });
    t.after(async () => {
      await app.close();
      await rm(temp, {recursive: true, force: true});
    });
    const page = await app.firstWindow();
    page.setDefaultTimeout(12000);
    const tabs = page.locator('.tabs-container');
    const picker = page
      .locator('.editor-actions .codicon-file-pdf:visible')
      .first();
    async function choose(label: string) {
      await picker.click();
      await page
        .locator('.quick-input-widget')
        .getByText(label, {exact: true})
        .click();
    }
    const split = 'Markdown and PDF side by side';
    await tabs.getByText('Preview.md', {exact: true}).first().click();
    await choose(split);
    const preview = await waitForPdf(page, 'Choose your view');
    const groups = page.locator('.editor-group-container');
    const left = await groups.first().boundingBox();
    const right = await groups.last().boundingBox();
    assert.ok(left && right && right.x > left.x);
    assert.equal(existsSync(target), false);
    if (process.env.PREVIEW_SCREENSHOT) {
      await preview.locator('.page canvas').first().waitFor();
      await page.screenshot({path: process.env.PREVIEW_SCREENSHOT});
    }
    const editor = page.locator('.view-lines').first();
    await editor.click({position: {x: 3, y: 7}});
    await page.keyboard.press('Home');
    await page.keyboard.insertText('Unsaved ');
    await waitForPdf(page, 'Unsaved');
    await choose('Only PDF');
    await groups.nth(1).waitFor({state: 'detached'});
    await waitForPdf(page, 'Unsaved');
    await choose(split);
    await groups.nth(1).waitFor();
    const updated = await waitForPdf(page, 'Unsaved');
    await updated.locator('#export').click();
    const dialog = page.locator('.quick-input-widget input:visible').first();
    await dialog.waitFor();
    await page.keyboard.press('Escape');
    await dialog.waitFor({state: 'hidden'});
    assert.equal(existsSync(target), false);

    await editor.click({position: {x: 3, y: 7}});
    await page.keyboard.press('Home');
    await page.keyboard.insertText('Latest ');
    await updated.locator('#export').click();
    await dialog.waitFor();
    assert.ok((await dialog.inputValue()).endsWith('/Preview.pdf'));
    await page.keyboard.press('Enter');
    for (let i = 0; i < 100 && !existsSync(target); i++) await delay(50);
    const data = await readFile(target);
    const task = getDocument({data: new Uint8Array(data)});
    try {
      const pdf = await task.promise;
      const {items} = await (await pdf.getPage(1)).getTextContent();
      assert.ok(
        items.some(
          item => 'str' in item && item.str.includes('Latest Unsaved'),
        ),
      );
    } finally {
      await task.destroy();
    }
    assert.doesNotMatch(await readFile(source, 'utf8'), /Unsaved/);
    await choose('Only Markdown');
    await groups.nth(1).waitFor({state: 'detached'});
    await choose('Only PDF');
    await waitForPdf(page, 'Latest Unsaved');
    await choose('Only Markdown');
    await editor.waitFor();
    assert.equal(await tabs.getByText('Notes.txt', {exact: true}).count(), 1);
    assert.match(await editor.innerText(), /Latest\s+Unsaved/);
    assert.equal(
      await tabs.getByText('PDF · Preview.md', {exact: true}).count(),
      0,
    );
  },
);
