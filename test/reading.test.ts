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
  assert.match(html, /<h1>Working draft<\/h1>/);
  assert.match(html, /<input [^>]*checked/);
  assert.match(html, /<strong>Done<\/strong>/);
  assert.match(html, /<table>/);
  assert.match(html, /<del>Pending<\/del>/);
  assert.match(html, /<pre><code>const answer/);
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
