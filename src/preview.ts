import {readFileSync} from 'node:fs';
import {basename} from 'node:path';

import {
  Uri,
  window,
  type TextDocument,
  type ViewColumn,
  type WebviewPanel,
} from 'vscode';

import type {PdfCache} from './pdf_cache';

export class Preview {
  readonly panel: WebviewPanel;
  private timer?: NodeJS.Timeout;
  private ready = false;
  private closed = false;
  private delivered?: number;

  constructor(
    readonly document: TextDocument,
    readonly cache: PdfCache,
    assets: Uri,
    column: ViewColumn,
    onExport: () => void,
    onClose: () => void,
  ) {
    const html = readFileSync(
      Uri.joinPath(assets, 'index.html').fsPath,
      'utf8',
    );
    this.panel = window.createWebviewPanel(
      'markdownPdfPreview.pdf',
      'PDF · ' + basename(document.fileName),
      column,
      {
        enableScripts: true,
        enableFindWidget: true,
        localResourceRoots: [assets],
      },
    );
    const webview = this.panel.webview;
    this.panel.onDidDispose(() => {
      this.closed = true;
      clearTimeout(this.timer);
      onClose();
    });
    this.panel.onDidChangeViewState(() => {
      if (!this.panel.visible) this.ready = false;
    });
    webview.onDidReceiveMessage(message => {
      if (message?.type === 'ready') {
        this.ready = true;
        this.delivered = undefined;
        void this.refresh();
      } else if (message?.type === 'export') {
        onExport();
      }
    });
    webview.html = html
      .replaceAll('{{source}}', webview.cspSource)
      .replaceAll('{{assets}}', webview.asWebviewUri(assets).toString());
  }

  schedule() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.refresh(), 220);
  }

  private async refresh() {
    if (this.closed || !this.ready || !this.panel.visible) return;
    try {
      const {version, bytes} = await this.cache.latest();
      if (this.closed || !this.ready || version === this.delivered) return;
      this.delivered = version;
      await this.panel.webview.postMessage({type: 'pdf', bytes});
    } catch (error) {
      if (this.closed) return;
      await this.panel.webview.postMessage({
        type: 'error',
        message: 'Could not update the PDF. ' + String(error),
      });
    }
  }

  dispose() {
    this.panel.dispose();
  }
}
