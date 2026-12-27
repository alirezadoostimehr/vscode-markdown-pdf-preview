import {strict as assert} from 'node:assert';
import {test} from 'node:test';

import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs';

import {configurePdf, renderPdf} from '../src/render';

configurePdf('dist/fonts');

async function readPdf(markdown: string) {
  const data = new Uint8Array(await renderPdf(markdown));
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
