import {readFileSync} from 'node:fs';
import {basename, dirname} from 'node:path';

import {
  Uri,
  workspace,
  type Disposable,
  type TextDocument,
  type TextEditor,
  type Webview,
} from 'vscode';

import {EditorSync} from './editor_sync';
import type {PdfCache} from './pdf_cache';
import {renderReading} from './reading';

export function sourceFor(document: TextDocument) {
  if (!workspace.isTrusted || document.uri.scheme !== 'file') return undefined;
  const file = document.uri.fsPath;
  const root =
    workspace.getWorkspaceFolder(document.uri)?.uri.fsPath ?? dirname(file);
  return {file, root};
}

/** One reusable reading surface, hosted by either a document or the sidebar. */
export class Preview {
  private readonly subscriptions: Disposable[];
  private document?: TextDocument;
  private sync?: EditorSync;
  private timer?: NodeJS.Timeout;
  private generation = 0;
  private ready = false;
  private pages = false;

  constructor(
    private readonly webview: Webview,
    private readonly assets: Uri,
    private readonly cacheFor: (document: TextDocument) => PdfCache,
    onExport: (document: TextDocument) => void,
  ) {
    webview.options = {enableScripts: true, localResourceRoots: [assets]};
    this.subscriptions = [
      webview.onDidReceiveMessage(message => {
        switch (message?.type) {
          case 'ready':
            this.ready = true;
            void this.refresh();
            break;
          case 'export':
            if (this.document) onExport(this.document);
            break;
          case 'pages':
          case 'read':
            this.setLayout(message.type === 'pages');
            break;
        }
      }),
      workspace.onDidChangeTextDocument(({document, contentChanges}) => {
        if (document !== this.document || !contentChanges.length) return;
        this.invalidate();
        this.timer = setTimeout(
          () => void this.refresh(),
          this.pages ? 220 : 90,
        );
      }),
    ];
    this.setLayout(false);
  }

  show(document: TextDocument | undefined, editor?: TextEditor) {
    const source = editor?.document === document ? editor : undefined;
    if (document === this.document && this.sync?.editor === source) return;
    this.sync?.dispose();
    this.sync = source ? new EditorSync(source, this.webview) : undefined;
    this.invalidate();
    this.document = document;
    if (this.ready) {
      void this.webview.postMessage({type: 'clear'});
      void this.refresh();
    }
  }

  private setLayout(pages: boolean) {
    this.invalidate();
    this.ready = false;
    this.pages = pages;
    const file = pages ? 'index.html' : 'reading.html';
    const html = readFileSync(Uri.joinPath(this.assets, file).fsPath, 'utf8');
    this.webview.html = html
      .replaceAll('{{source}}', this.webview.cspSource)
      .replaceAll(
        '{{assets}}',
        this.webview.asWebviewUri(this.assets).toString(),
      );
  }

  private invalidate() {
    clearTimeout(this.timer);
    this.generation++;
    this.sync?.pause();
  }

  private async refresh() {
    const document = this.document;
    if (!this.ready || !document || document.isClosed) return;
    // File changes, edits and layout switches can overtake an in-flight render.
    const generation = ++this.generation;
    const id = document.uri.toString();
    try {
      const message = this.pages
        ? {
            type: 'pdf',
            id,
            bytes: (await this.cacheFor(document).latest()).bytes,
          }
        : {
            type: 'reading',
            id,
            name: basename(document.fileName),
            html: await renderReading(document.getText(), sourceFor(document)),
          };
      if (generation !== this.generation) return;
      await this.webview.postMessage({
        ...message,
        revision: generation,
        lineCount: document.lineCount,
        sync: this.sync?.snapshot(generation),
      });
    } catch (error) {
      if (generation !== this.generation) return;
      await this.webview.postMessage({
        type: 'error',
        message: 'Could not update the preview. ' + String(error),
      });
    }
  }

  dispose() {
    this.invalidate();
    this.sync?.dispose();
    this.document = undefined;
    for (const subscription of this.subscriptions) subscription.dispose();
  }
}
