import {strict as assert} from 'node:assert';
import {test} from 'node:test';

import {PdfCache} from '../src/pdf_cache';

void test('preview and export share the same current PDF bytes', async () => {
  const document = {version: 1, getText: () => 'unsaved'};
  const cache = new PdfCache(document, async text => Buffer.from(text));
  const [preview, exported] = await Promise.all([
    cache.latest(),
    cache.latest(),
  ]);
  assert.equal(preview.bytes, exported.bytes);
  assert.equal(exported.bytes, (await cache.latest()).bytes);
  assert.equal(exported.bytes.toString(), 'unsaved');
});

for (const fails of [false, true]) {
  void test(`ignore a stale ${fails ? 'error' : 'result'} after a new edit`, async () => {
    const old = Promise.withResolvers<Uint8Array>();
    const document = {version: 1, getText: () => String(document.version)};
    const cache = new PdfCache(document, async text =>
      text === '1' ? old.promise : Buffer.from(text),
    );
    const first = cache.latest();
    document.version++;
    const current = await cache.latest();
    if (fails) old.reject(new Error('obsolete'));
    else old.resolve(Buffer.from('1'));
    assert.equal((await first).bytes, current.bytes);
    assert.equal(current.bytes.toString(), '2');
  });
}

void test('retry a failed render without requiring another edit', async () => {
  const document = {version: 1, getText: () => 'draft'};
  let attempts = 0;
  const cache = new PdfCache(document, async text => {
    if (++attempts === 1) throw new Error('failed');
    return Buffer.from(text);
  });
  await assert.rejects(cache.latest(), /failed/);
  assert.equal((await cache.latest()).bytes.toString(), 'draft');
});
