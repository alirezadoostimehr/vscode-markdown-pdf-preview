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
import {_electron as electron, type Frame, type Page} from 'playwright-core';

const EXECUTABLE =
  process.env.VSCODE_EXECUTABLE ??
  (process.platform === 'darwin'
    ? '/Applications/Visual Studio Code.app/Contents/MacOS/Code'
    : '/usr/share/code/code');

async function waitForText(page: Page, text: string, selector = 'article') {
  // VS Code recreates the webview frame when switching layouts.
  for (let attempt = 0; attempt < 100; attempt++) {
    for (const frame of page
      .frames()
      .filter(f => f.url().includes('/fake.html'))) {
      const layer = frame.locator(selector).first();
      const value = await layer.textContent({timeout: 200}).catch(() => null);
      if (value?.includes(text)) return frame;
    }
    await delay(100);
  }
  throw new Error('Missing preview text: ' + text);
}

async function checkReadingWidth(frame: Frame) {
  const size = await frame.locator('article').evaluate(article => ({
    width: article.clientWidth,
    content: article.querySelector('p')!.clientWidth,
    table: article.querySelector('tr')!.getBoundingClientRect().width,
    code: article.querySelector('pre')!.getBoundingClientRect().width,
    scroll: article.scrollWidth,
  }));
  assert.equal(size.scroll, size.width);
  assert.ok(size.width - size.content <= 58);
  assert.ok(Math.abs(size.code - size.content) < 2);
  assert.ok(size.table >= size.content - 2);
  return size;
}

async function checkPageWidth(frame: Frame) {
  await frame.waitForFunction(() => {
    const view = document.getElementById('document')!;
    const sheet = view.querySelector('.page')!.getBoundingClientRect();
    return (
      // PDF.js rounds down to a multiple of the canvas pixel step.
      view.clientWidth - sheet.width < 4 &&
      view.scrollWidth <= view.clientWidth + 1 &&
      Math.abs(sheet.height / sheet.width - Math.SQRT2) < 0.02
    );
  });
}

async function waitForTopLine(page: Page, minimum: number, maximum = minimum) {
  // Monaco recycles its gutter nodes. DOM order can differ from screen order.
  await page.waitForFunction(
    ([min, max]) => {
      let top = Infinity;
      let line = 0;
      for (const node of document.querySelectorAll(
        '.margin-view-overlays .line-numbers',
      )) {
        const box = node.getBoundingClientRect();
        if (box.height && box.top < top) {
          top = box.top;
          line = Number(node.textContent);
        }
      }
      return line >= min && line <= max;
    },
    [minimum, maximum],
  );
}

void test(
  'follow Markdown files in one view and export the latest unsaved edit',
  {timeout: 90000},
  async t => {
    // Keep the path short enough for macOS domain sockets.
    const temp = await mkdtemp(
      join(process.platform === 'darwin' ? '/tmp' : tmpdir(), 'pdf-ui-'),
    );
    const profile = join(temp, 'profile');
    const source = join(temp, 'Preview.md');
    const second = join(temp, 'Second.md');
    const third = join(temp, 'New.md');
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
        'editor.stickyScroll.enabled': false,
        'breadcrumbs.enabled': false,
        'chat.disableAIFeatures': true,
        'telemetry.telemetryLevel': 'off',
        'workbench.tips.enabled': false,
      }),
    );
    await copyFile('test/fixtures/Preview.md', source);
    await writeFile(
      second,
      [
        '# Another document',
        ...Array.from(
          {length: 160},
          (_, i) => 'Section ' + (i + 1) + ' with **content**.',
        ),
      ].join('\n\n'),
    );
    await writeFile(
      third,
      [
        '# A new file',
        '',
        'Name | Value',
        '--- | ---',
        'Long | ' + 'x'.repeat(400),
      ].join('\n'),
    );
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
        second,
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
      .locator('.editor-actions .codicon-book:visible')
      .first();
    async function choose(label: string) {
      await picker.click();
      await page
        .locator('.quick-input-widget')
        .getByText(label, {exact: true})
        .click();
    }
    const split = 'Markdown and Preview side by side';
    const groups = page.locator('.editor-group-container');
    const side = page.locator('.part.auxiliarybar');
    const editor = page.locator('.view-lines:visible').first();
    const tab = (name: string) => tabs.getByText(name, {exact: true}).first();
    const checkTabs = async () => {
      assert.equal(await groups.count(), 1);
      assert.equal(await tabs.locator('.tab').count(), 3);
      for (const name of ['Notes.txt', 'Second.md', 'Preview.md']) {
        assert.equal(await tabs.getByText(name, {exact: true}).count(), 1);
      }
    };
    const quickInput = page
      .locator('.quick-input-widget input:visible')
      .first();

    async function reloadWindow() {
      await page.keyboard.press('F1');
      await quickInput.waitFor();
      await page.keyboard.insertText('Developer: Reload Window');
      await Promise.all([
        page.waitForEvent('domcontentloaded'),
        page.keyboard.press('Enter'),
      ]);
    }

    async function checkNewFile(mode: 'split' | 'preview') {
      await page.keyboard.press('ControlOrMeta+p');
      await quickInput.waitFor();
      await page.keyboard.insertText(third);
      await page
        .locator('.quick-input-widget')
        .getByText('New.md', {exact: true})
        .first()
        .click();
      const opened = await waitForText(page, 'A new file');
      const overflow = await opened.locator('article').evaluate(article => {
        const wrapper = article.querySelector('table')!.parentElement!;
        return {
          article: article.scrollWidth > article.clientWidth,
          table: wrapper.scrollWidth > wrapper.clientWidth,
        };
      });
      assert.deepEqual(overflow, {article: false, table: true});
      assert.equal(await tabs.locator('.tab').count(), 4);
      assert.equal(await editor.isVisible(), mode === 'split');
      assert.equal(await side.isVisible(), mode === 'split');
      await page.keyboard.press('ControlOrMeta+w');
      await tab('New.md').waitFor({state: 'detached'});
    }

    await tab('Preview.md').click();
    await side.waitFor({state: 'hidden'});
    await choose(split);
    const preview = await waitForText(page, 'Choose your view');
    await checkReadingWidth(preview);
    const policy = await preview
      .locator('meta[http-equiv="Content-Security-Policy"]')
      .getAttribute('content');
    assert.match(policy ?? '', /default-src 'none'/);
    assert.equal(await preview.locator('article table').count(), 1);
    assert.equal(
      await preview.locator('input[type=checkbox]:checked').count(),
      2,
    );
    await checkTabs();
    const left = await groups.first().boundingBox();
    const right = await side.boundingBox();
    assert.ok(left && right && right.x > left.x);
    assert.equal(existsSync(target), false);
    await preview.locator('p span[data-line="3"]').first().click();
    await page.getByText('Ln 4, Col 1', {exact: true}).waitFor();
    if (process.env.PREVIEW_SCREENSHOT) {
      // Exercise VS Code's resize handle and capture the wider preview.
      const divider = page.locator('.monaco-sash.vertical:visible');
      for (const handle of await divider.all()) {
        const box = await handle.boundingBox();
        if (!box || Math.abs(box.x + box.width / 2 - right.x) > 8) continue;
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.down();
        await page.mouse.move(right.x - 200, box.y + box.height / 2, {
          steps: 8,
        });
        await page.mouse.up();
        break;
      }
      await preview.locator('tr[data-line="11"] td').first().click();
      await page.getByText('Ln 12, Col 1', {exact: true}).waitFor();
      await page.mouse.move(0, 0);
      await page.screenshot({
        path: process.env.PREVIEW_SCREENSHOT,
        scale: 'css',
      });
    }
    await reloadWindow();
    await waitForText(page, 'Choose your view');
    await checkTabs();
    await tab('Notes.txt').click();
    await side.waitFor({state: 'hidden'});
    await tab('Second.md').click();
    const long = await waitForText(page, 'Another document');
    await editor.click({position: {x: 7, y: 8}});
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await long.locator('#active-line[data-source-line="2"]').waitFor();
    await page.mouse.wheel(0, 750);
    await long.waitForFunction(
      () => document.querySelector('article')!.scrollTop > 20,
    );
    const marker = long.locator('#active-line');
    assert.equal(await marker.getAttribute('data-source-line'), '2');
    // Revealing a source range should not change the cursor or cause the
    // preview to jump back in response to the editor's scroll event.
    const article = long.locator('article');
    await long
      .locator('p[data-line="120"]')
      .evaluate(element => element.scrollIntoView());
    const top = await article.evaluate(element => element.scrollTop);
    await waitForTopLine(page, 121);
    assert.equal(await marker.getAttribute('data-source-line'), '2');
    await long.locator('p[data-line="126"]').click();
    await long.locator('#active-line[data-source-line="126"]').waitFor();
    await page.getByText('Ln 127, Col 1', {exact: true}).waitFor();
    assert.equal(await article.evaluate(element => element.scrollTop), top);
    await article.evaluate(element => (element.scrollTop = 0));
    await waitForTopLine(page, 1);
    assert.equal(await marker.getAttribute('data-source-line'), '126');
    // Immediately switch back to scrolling the source.
    await editor.hover({position: {x: 7, y: 8}});
    await page.mouse.wheel(0, 750);
    await long.waitForFunction(
      () => document.querySelector('article')!.scrollTop > 20,
    );
    await article.evaluate(element => (element.scrollTop = 0));
    await waitForTopLine(page, 1);
    await checkNewFile('split');
    await tab('Preview.md').click();
    await waitForText(page, 'Choose your view');
    await editor.click({position: {x: 3, y: 7}});
    await page.keyboard.press('Home');
    await page.keyboard.insertText('Unsaved ');
    const edited = await waitForText(page, 'Unsaved');
    await edited.locator('#pages').click();
    const pdfView = await waitForText(page, 'Unsaved', '.textLayer');
    await checkPageWidth(pdfView);
    await checkTabs();
    await tab('Second.md').click();
    const paged = await waitForText(page, 'Another document', '.textLayer');
    const pdfMarker = paged.locator('#active-line[data-source-line="126"]');
    await pdfMarker.waitFor();
    await paged
      .locator('.page[data-page-number="3"]')
      .evaluate(element => element.scrollIntoView());
    await waitForTopLine(page, 100, 199);
    const pdfText = paged
      .locator('.page[data-page-number="3"] .textLayer span')
      .filter({hasText: /Section/})
      .nth(3);
    const section = /Section\s+(\d+)/.exec((await pdfText.textContent()) ?? '');
    assert.ok(section);
    const sourceLine = Number(section[1]) * 2;
    await pdfText.click();
    await paged
      .locator(`#active-line[data-source-line="${sourceLine}"]`)
      .waitFor();
    await page
      .getByText(`Ln ${sourceLine + 1}, Col 1`, {exact: true})
      .waitFor();
    await editor
      .locator('.view-line')
      .nth(4)
      .click({position: {x: 3, y: 6}});
    await page.keyboard.press(
      process.platform === 'darwin' ? 'Meta+ArrowUp' : 'Control+Home',
    );
    await waitForTopLine(page, 1);
    await paged.waitForFunction(
      () => document.getElementById('document')!.scrollTop === 0,
    );
    await paged.locator('#active-line[data-source-line="0"]').waitFor();
    await tab('Preview.md').click();
    await waitForText(page, 'Unsaved', '.textLayer');
    await pdfView.locator('#read').click();
    await waitForText(page, 'Unsaved');
    await choose('Only Preview');
    await side.waitFor({state: 'hidden'});
    await editor.waitFor({state: 'hidden'});
    const wide = await waitForText(page, 'Unsaved');
    const original = await checkReadingWidth(wide);
    await page.keyboard.press('ControlOrMeta+Minus');
    await wide.waitForFunction(
      width => document.querySelector('article')!.clientWidth > width,
      original.width,
    );
    const expanded = await checkReadingWidth(wide);
    assert.ok(expanded.content > original.content);
    await wide.locator('#pages').click();
    const widePdf = await waitForText(page, 'Unsaved', '.textLayer');
    await checkPageWidth(widePdf);
    await widePdf.locator('#out').click();
    await widePdf.waitForFunction(() => {
      const view = document.getElementById('document')!;
      return view.querySelector('.page')!.clientWidth < view.clientWidth - 10;
    });
    await widePdf.locator('#fit').click();
    await checkPageWidth(widePdf);
    await page.keyboard.press('ControlOrMeta+Equal');
    await widePdf.waitForFunction(
      width => document.getElementById('document')!.clientWidth < width,
      expanded.width - 50,
    );
    await checkPageWidth(widePdf);
    await widePdf.locator('#read').click();
    await waitForText(page, 'Unsaved');
    await checkTabs();
    await tab('Second.md').click();
    await waitForText(page, 'Another document');
    await editor.waitFor({state: 'hidden'});
    await checkTabs();
    await checkNewFile('preview');
    await tab('Preview.md').click();
    await waitForText(page, 'Unsaved');
    await choose(split);
    await editor.waitFor();
    const updated = await waitForText(page, 'Unsaved');
    await updated.locator('#export').click();
    await quickInput.waitFor();
    await page.keyboard.press('Escape');
    await quickInput.waitFor({state: 'hidden'});
    assert.equal(existsSync(target), false);

    await editor.click({position: {x: 3, y: 7}});
    await page.keyboard.press('Home');
    await page.keyboard.insertText('Latest ');
    await updated.locator('#export').click();
    await quickInput.waitFor();
    assert.ok((await quickInput.inputValue()).endsWith('/Preview.pdf'));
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
    await side.waitFor({state: 'hidden'});
    await tab('Second.md').click();
    await editor.waitFor();
    await tab('Preview.md').click();
    await editor.waitFor();
    assert.match(await editor.innerText(), /Latest\s+Unsaved/);
    await checkTabs();
  },
);
