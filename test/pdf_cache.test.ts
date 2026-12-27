import {strict as assert} from 'node:assert';
import {test} from 'node:test';

import {PdfCache} from '../src/pdf_cache';
import type {RenderedPdf} from '../src/render';

function render(text: string): RenderedPdf {
  return {bytes: Buffer.from(text), positions: []};
}

void test('preview and export share the same current PDF bytes', async () => {
  const document = {version: 1, getText: () => 'unsaved'};
  const cache = new PdfCache(document, async text => render(text));
  const [preview, exported] = await Promise.all([
    cache.latest(),
    cache.latest(),
  ]);
  assert.equal(preview.bytes, exported.bytes);
  assert.equal(preview.positions, exported.positions);
  assert.equal(exported.bytes, (await cache.latest()).bytes);
  assert.equal(exported.bytes.toString(), 'unsaved');
});

for (const fails of [false, true]) {
  void test(`ignore a stale ${fails ? 'error' : 'result'} after a new edit`, async () => {
    const old = Promise.withResolvers<RenderedPdf>();
    const document = {version: 1, getText: () => String(document.version)};
    const cache = new PdfCache(document, async text =>
      text === '1' ? old.promise : render(text),
    );
    const first = cache.latest();
    document.version++;
    const current = await cache.latest();
    if (fails) old.reject(new Error('obsolete'));
    else old.resolve(render('1'));
    assert.equal((await first).bytes, current.bytes);
    assert.equal(current.bytes.toString(), '2');
  });
}

void test('retry a failed render without requiring another edit', async () => {
  const document = {version: 1, getText: () => 'draft'};
  let attempts = 0;
  const cache = new PdfCache(document, async text => {
    if (++attempts === 1) throw new Error('failed');
    return render(text);
  });
  await assert.rejects(cache.latest(), /failed/);
  assert.equal((await cache.latest()).bytes.toString(), 'draft');
});
