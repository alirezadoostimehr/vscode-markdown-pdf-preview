import {strict as assert} from 'node:assert';
import {resolve} from 'node:path';
import {test} from 'node:test';

import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs';

import {Renderer} from '../src/renderer';

void test('the bundled worker associates concurrent PDFs with their sources', async t => {
  const renderer = new Renderer(resolve('dist'));
  t.after(() => renderer.dispose());
  const drafts = ['First document', 'Another document'];
  const results = await Promise.all(
    drafts.map(draft => renderer.render('# ' + draft)),
  );
  for (const [index, {bytes: data, positions}] of results.entries()) {
    assert.equal(positions[0].line, 0);
    const task = getDocument({data});
    try {
      const page = await (await task.promise).getPage(1);
      const {items} = await page.getTextContent();
      assert.ok(
        items.some(item => 'str' in item && item.str === drafts[index]),
      );
    } finally {
      await task.destroy();
    }
  }
});
