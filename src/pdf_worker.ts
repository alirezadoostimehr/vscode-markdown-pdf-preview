import {join} from 'node:path';
import {parentPort} from 'node:worker_threads';

import {configurePdf, renderPdf} from './render';
import type {RenderRequest, RenderResponse} from './renderer';

configurePdf(join(__dirname, 'fonts'));
const port = parentPort;
if (!port) throw new Error('The PDF renderer requires a worker thread.');

port.on('message', async ({id, markdown, source}: RenderRequest) => {
  try {
    const result = await renderPdf(markdown, source);
    port.postMessage({id, result} satisfies RenderResponse);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    port.postMessage({id, error: message} satisfies RenderResponse);
  }
});
