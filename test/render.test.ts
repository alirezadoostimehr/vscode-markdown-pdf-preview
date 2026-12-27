import {strict as assert} from 'node:assert';
import {mkdir, mkdtemp, rm, symlink, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';

import {getDocument, OPS} from 'pdfjs-dist/legacy/build/pdf.mjs';

import type {Source} from '../src/images';
import {configurePdf, renderPdf} from '../src/render';

configurePdf('dist/fonts');

async function readPdf(markdown: string, source?: Source) {
  const data = new Uint8Array((await renderPdf(markdown, source)).bytes);
  const task = getDocument({data, useSystemFonts: false});
  try {
    const pdf = await task.promise;
    const pages = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const content = await page.getTextContent();
      const strings = content.items.filter(item => 'str' in item);
      const links = (await page.getAnnotations()).map(link => link.url);
      pages.push({
        text: strings
          .map(item => item.str)
          .join('')
          .replace(/\s+/g, ' '),
        right: Math.max(...strings.map(item => item.transform[4] + item.width)),
        links,
        hasImage: (await page.getOperatorList()).fnArray.includes(
          OPS.paintImageXObject,
        ),
      });
    }
    return pages;
  } finally {
    await task.destroy();
  }
}

void test('render a blank page for an empty editor', async () => {
  assert.equal((await readPdf('')).length, 1);
});

void test('keep the preview readable while a heading is incomplete', async () => {
  const [page] = await readPdf('Introduction\n\n# [](/link)\n\n##');
  assert.match(page.text, /Introduction/);
  assert.equal((await readPdf('#')).length, 1);
});

void test('render GitHub formatting and preserve literal source safely', async () => {
  const [page] = await readPdf(
    [
      '# A &amp; B',
      '**Bold** *italic* ~~strike~~ `inline`',
      '',
      '> Quote',
      '',
      '- [x] Done',
      '- [ ] Todo',
      '  - Nested',
      '',
      '[External](https://example.com) https://example.org',
      '[Unsafe](javascript:alert) [File](file:///private/test)',
      '',
      '<script>literal</script>',
      '',
      '```mermaid',
      'graph LR',
      '```',
      '$x^2$',
    ].join('\n'),
  );
  for (const expected of [
    'A & B',
    'Bold',
    'italic',
    'strike',
    'inline',
    'Quote',
    'Done',
    'Todo',
    'Nested',
    '<script>literal</script>',
    'graph LR',
    '$x^2$',
  ]) {
    assert.ok(page.text.includes(expected), page.text);
  }
  // The same URL can span multiple PDF text runs.
  assert.deepEqual(
    [...new Set(page.links)],
    ['https://example.com/', 'https://example.org/'],
  );
});

void test('repeat table headings across pages', async () => {
  const rows = Array.from({length: 85}, (_, i) => `| Package ${i} | Ready |`);
  const pages = await readPdf(
    ['| Name | Status |', '| --- | --- |', ...rows].join('\n'),
  );
  assert.ok(pages.length > 1);
  for (const page of pages) assert.match(page.text, /Name\s*Status/);
  assert.match(pages.at(-1)!.text, /Package 84/);
});

void test('wrap long code lines within the page margins', async () => {
  const [page] = await readPdf(
    '```\n' + 'const value = 5;\n' + 'a'.repeat(240) + 'end\n```',
  );
  assert.match(page.text, /end/);
  assert.ok(page.right < 545, String(page.right));
});

void test('embed project images and preserve alt text for blocked paths', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'pdf-test-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  const root = join(dir, 'project');
  await mkdir(root);
  const image = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64',
  );
  await writeFile(join(root, 'my photo.png'), image);
  await writeFile(join(dir, 'outside.png'), image);
  await symlink(join(dir, 'outside.png'), join(root, 'alias.png'));
  const markdown = [
    'Before ![Inside](my%20photo.png) After',
    '![Missing](none.png)',
    '![Remote](https://example.org/p.png)',
    '![Outside](../outside.png)',
    '![Alias](alias.png)',
  ].join('\n\n');
  const [page] = await readPdf(markdown, {file: join(root, 'doc.md'), root});
  assert.ok(page.hasImage);
  assert.doesNotMatch(page.text, /Inside/);
  assert.match(page.text, /Before.*After.*Missing.*Remote.*Outside.*Alias/);
  const [restricted] = await readPdf(markdown);
  assert.equal(restricted.hasImage, false);
  assert.match(restricted.text, /Inside/);
});

void test('wrap a long identifier without pushing adjacent columns off the page', async () => {
  const [page] = await readPdf(
    [
      'Name | Stage | Status',
      '--- | --- | ---',
      '`' + 'q'.repeat(220) + '` | Review | Complete',
    ].join('\n'),
  );
  assert.match(page.text, /Complete/);
  assert.equal(page.text.split('q').length - 1, 220);
  assert.ok(page.right < 545, String(page.right));
});

void test('locate PDF rows and code lines across page breaks', async () => {
  const rows = Array.from({length: 90}, (_, i) => '| Item ' + i + ' | Ready |');
  const source = [
    '# Overview',
    '',
    '- One',
    '  - Two',
    '',
    'Name | Status',
    '--- | ---',
    ...rows,
    '',
    '```ts',
    'let first = 1;',
    'let second = 2;',
    '```',
  ];
  const {positions} = await renderPdf(source.join('\n'));
  assert.deepEqual(
    positions.map(position => position.line),
    [0, 2, 3, 5, ...rows.map((_, i) => i + 7), 99, 100],
  );
  assert.ok(positions.at(-1)!.page > 1);
  let previous = 0;
  for (const {page, fraction} of positions) {
    assert.ok(fraction > 0 && fraction < 1);
    assert.ok(page + fraction > previous);
    previous = page + fraction;
  }
});
