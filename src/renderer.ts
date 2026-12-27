import {join} from 'node:path';
import {Worker} from 'node:worker_threads';

import type {Source} from './images';
import type {RenderedPdf} from './render';

export interface RenderRequest {
  id: number;
  markdown: string;
  source?: Source;
}

export type RenderResponse =
  {id: number; result: RenderedPdf} | {id: number; error: string};

/** Runs the CPU-intensive PDF layout outside the VS Code extension host. */
export class Renderer {
  private worker?: Worker;
  private nextId = 0;
  private readonly requests = new Map<
    number,
    PromiseWithResolvers<RenderedPdf>
  >();

  constructor(private readonly directory: string) {}

  render(markdown: string, source?: Source): Promise<RenderedPdf> {
    this.worker ??= this.start();
    const request = Promise.withResolvers<RenderedPdf>();
    const id = this.nextId++;
    this.requests.set(id, request);
    this.worker.postMessage({id, markdown, source} satisfies RenderRequest);
    return request.promise;
  }

  private start(): Worker {
    const worker = new Worker(join(this.directory, 'pdf_worker.js'));
    worker.on('message', (message: RenderResponse) => {
      const request = this.requests.get(message.id);
      this.requests.delete(message.id);
      if ('error' in message) request?.reject(new Error(message.error));
      else request?.resolve(message.result);
    });
    worker.on('error', error => this.stop(worker, error));
    worker.on('exit', () =>
      this.stop(worker, new Error('PDF worker stopped.')),
    );
    return worker;
  }

  private stop(worker: Worker, error: Error) {
    if (this.worker !== worker) return;
    this.worker = undefined;
    for (const request of this.requests.values()) request.reject(error);
    this.requests.clear();
  }

  dispose() {
    if (!this.worker) return;
    void this.worker.terminate();
    this.stop(this.worker, new Error('PDF preview closed.'));
  }
}
