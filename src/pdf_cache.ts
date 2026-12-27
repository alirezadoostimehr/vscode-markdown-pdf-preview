import type {TextDocument} from 'vscode';

export interface Snapshot {
  readonly version: number;
  readonly bytes: Uint8Array;
}

/** Shares the current PDF between a document's live preview and its exports. */
export class PdfCache {
  private pending?: {version: number; bytes: Promise<Uint8Array>};

  constructor(
    private readonly document: Pick<TextDocument, 'getText' | 'version'>,
    private readonly render: (markdown: string) => Promise<Uint8Array>,
  ) {}

  async latest(): Promise<Snapshot> {
    // An edit can arrive while images are loading or a PDF is being built.
    // Follow the latest revision even when the previous render failed.
    for (;;) {
      const version = this.document.version;
      if (this.pending?.version !== version) {
        this.pending = {version, bytes: this.render(this.document.getText())};
      }
      const request = this.pending;
      try {
        const bytes = await request.bytes;
        if (this.document.version === version) return {version, bytes};
      } catch (error) {
        if (this.pending === request) this.pending = undefined;
        if (this.document.version === version) throw error;
      }
    }
  }
}
