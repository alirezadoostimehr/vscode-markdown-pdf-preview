import {dirname} from 'node:path';

import {
  commands,
  TabInputText,
  Uri,
  ViewColumn,
  window,
  workspace,
  type ExtensionContext,
  type TextDocument,
} from 'vscode';

import {PdfCache} from './pdf_cache';
import {Preview} from './preview';
import {Renderer} from './renderer';

const MODES = [
  {label: 'Only Markdown', mode: 'markdown'},
  {label: 'Only PDF', mode: 'pdf'},
  {label: 'Markdown and PDF side by side', mode: 'split'},
] as const;

function sourceColumn(document: TextDocument): ViewColumn {
  const editor = window.visibleTextEditors.find(e => e.document === document);
  if (editor?.viewColumn) return editor.viewColumn;
  const uri = document.uri.toString();
  const group = window.tabGroups.all.find(group =>
    group.tabs.some(
      tab =>
        tab.input instanceof TabInputText && tab.input.uri.toString() === uri,
    ),
  );
  return group?.viewColumn ?? ViewColumn.Active;
}

async function exportPdf(document: TextDocument, cache: PdfCache) {
  const uri = document.uri;
  const target = await window.showSaveDialog({
    defaultUri:
      uri.scheme === 'untitled'
        ? undefined
        : uri.with({
            path: uri.path.replace(/\.[^/.]+$/, '') + '.pdf',
          }),
    filters: {PDF: ['pdf']},
    saveLabel: 'Export PDF',
  });
  if (!target) return;
  if (target.toString() === uri.toString() || !/\.pdf$/i.test(target.path)) {
    throw new Error('Choose a .pdf file separate from the Markdown source.');
  }
  const {bytes} = await cache.latest();
  await workspace.fs.writeFile(target, bytes);
}

function report(error: unknown) {
  const reason = error instanceof Error ? error.message : String(error);
  void window.showErrorMessage('Markdown PDF Preview — ' + reason);
}

export function activate(context: ExtensionContext) {
  const dist = Uri.joinPath(context.extensionUri, 'dist');
  const assets = Uri.joinPath(dist, 'viewer');
  const renderer = new Renderer(dist.fsPath);
  const previews = new Map<TextDocument, Preview>();

  function currentDocument() {
    for (const preview of previews.values()) {
      if (preview.panel.active) return preview.document;
    }
    const document = window.activeTextEditor?.document;
    return document?.languageId === 'markdown' ? document : undefined;
  }

  function cacheFor(document: TextDocument) {
    return (
      previews.get(document)?.cache ??
      new PdfCache(document, markdown => {
        const file = document.uri.fsPath;
        const root =
          workspace.getWorkspaceFolder(document.uri)?.uri.fsPath ??
          dirname(file);
        const source =
          workspace.isTrusted && document.uri.scheme === 'file'
            ? {file, root}
            : undefined;
        return renderer.render(markdown, source);
      })
    );
  }

  async function chooseView(document: TextDocument) {
    const choice = await window.showQuickPick(MODES, {
      title: 'Markdown PDF',
      placeHolder: 'Choose a view',
    });
    if (!choice || document.isClosed) return;

    // Pin the source in its existing group even when it was a preview tab.
    // Hiding it under a PDF must never close or save an unsaved document.
    const editor = await window.showTextDocument(document, {
      viewColumn: sourceColumn(document),
      preview: false,
    });
    const existing = previews.get(document);
    if (choice.mode === 'markdown') {
      existing?.dispose();
      return;
    }

    const source = editor.viewColumn ?? ViewColumn.Active;
    let column = source;
    if (choice.mode === 'split') {
      if (existing?.panel.viewColumn && existing.panel.viewColumn !== source) {
        column = existing.panel.viewColumn;
      } else {
        // Respect existing tabs and guarantee a horizontal split even when
        // the user's default direction for opening editors is down.
        await commands.executeCommand('workbench.action.newGroupRight');
        column = window.tabGroups.activeTabGroup.viewColumn;
      }
    }

    if (existing) {
      existing.panel.reveal(column);
    } else {
      const cache = cacheFor(document);
      const preview = new Preview(
        document,
        cache,
        assets,
        column,
        () => void exportPdf(document, cache).catch(report),
        () => previews.delete(document),
      );
      previews.set(document, preview);
    }
    if (choice.mode === 'split') {
      await window.showTextDocument(document, {
        viewColumn: source,
        preview: false,
      });
    }
  }

  context.subscriptions.push(
    commands.registerCommand('markdownPdfPreview.chooseView', () => {
      const document = currentDocument();
      if (document) return chooseView(document).catch(report);
      return undefined;
    }),
    commands.registerCommand('markdownPdfPreview.export', () => {
      const document = currentDocument();
      if (document)
        return exportPdf(document, cacheFor(document)).catch(report);
      return undefined;
    }),
    workspace.onDidChangeTextDocument(({document, contentChanges}) => {
      if (contentChanges.length) previews.get(document)?.schedule();
    }),
    workspace.onDidCloseTextDocument(document =>
      previews.get(document)?.dispose(),
    ),
    {
      dispose: () => {
        for (const preview of previews.values()) preview.dispose();
        renderer.dispose();
      },
    },
  );
}
