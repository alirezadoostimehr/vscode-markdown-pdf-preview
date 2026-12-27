import {strict as assert} from 'node:assert';
import {test} from 'node:test';

import {renderReading} from '../src/reading';

void test('render Markdown as flowing text with GitHub formatting', async () => {
  const html = await renderReading(
    [
      '# Working draft',
      '',
      '- [x] **Done**',
      '',
      'Name | Progress',
      '--- | ---',
      'Preview | ~~Pending~~',
      '',
      '    const answer = 42;',
    ].join('\n'),
  );
  assert.match(html, /<h1 data-line="0">Working draft<\/h1>/);
  assert.match(html, /<input [^>]*checked/);
  assert.match(html, /<strong>Done<\/strong>/);
  assert.match(html, /<table>/);
  assert.match(html, /<del>Pending<\/del>/);
  assert.match(html, /<pre><code><span data-line="8">const answer/);
});

void test('leave raw HTML, remote images, and command links inert', async () => {
  const html = await renderReading(
    [
      '<script>alert("unsafe")</script>',
      '',
      '[**link**](https://example.org)',
      '[click](command:example)',
      '![thumbnail](https://example.org/a.jpg)',
      '<img src="https://example.org/secret">',
    ].join('\n\n'),
  );
  assert.doesNotMatch(html, /<script|<img|command:|a\.jpg/);
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /<a href="https:\/\/example.org"><strong>link/);
  assert.match(html, /thumbnail/);
});

void test('map nested blocks, table rows and code to original source lines', async () => {
  const lines = [
    '[ref]: https://example.org',
    '',
    '> # Quote',
    '>',
    '> Paragraph',
    '',
    '- [x] First',
    '  - Inner',
    '- Second',
    '',
    'Name | Result',
    '--- | ---',
    'A | OK',
    'B | OK',
    '',
    '```ts',
    'const one = 1;',
    'const two = 2;',
    '```',
    '',
    'Wrapped',
    'paragraph  ',
    'after a break',
    '',
    '---',
  ];
  const html = await renderReading(lines.join('\r\n'));
  const numbers = Array.from(html.matchAll(/data-line="(\d+)"/g), match =>
    Number(match[1]),
  );
  assert.deepEqual(
    [...new Set(numbers)],
    [2, 4, 6, 7, 8, 10, 12, 13, 16, 17, 20, 21, 22, 24],
  );
  assert.match(html, /<tr data-line="13">/);
  assert.match(html, /<span data-line="17">const two/);
});

void test('never treat source-looking raw HTML as a real line marker', async () => {
  const html = await renderReading('<span data-line="999">text</span>');
  assert.doesNotMatch(html, /<span data-line="999"/);
  assert.match(html, /&lt;span/);
});
