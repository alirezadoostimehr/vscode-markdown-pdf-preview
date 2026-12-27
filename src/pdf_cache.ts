import type {TextDocument} from 'vscode';

import type {RenderedPdf} from './render';

export interface Snapshot extends RenderedPdf {
  readonly version: number;
}

/** Shares the current PDF between a document's live preview and its exports. */
export class PdfCache {
  private pending?: {version: number; result: Promise<RenderedPdf>};

  constructor(
    private readonly document: Pick<TextDocument, 'getText' | 'version'>,
    private readonly render: (markdown: string) => Promise<RenderedPdf>,
  ) {}

  async latest(): Promise<Snapshot> {
    // An edit can arrive while images are loading or a PDF is being built.
    // Follow the latest revision even when the previous render failed.
    for (;;) {
      const version = this.document.version;
      if (this.pending?.version !== version) {
        this.pending = {version, result: this.render(this.document.getText())};
      }
      const request = this.pending;
      try {
        const result = await request.result;
        if (this.document.version === version) return {version, ...result};
      } catch (error) {
        if (this.pending === request) this.pending = undefined;
        if (this.document.version === version) throw error;
      }
    }
  }
}
