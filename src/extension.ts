import {
  commands,
  TabInputCustom,
  TabInputText,
  Uri,
  window,
  workspace,
  type ExtensionContext,
  type Tab,
  type TextDocument,
  type Webview,
  type WebviewView,
} from 'vscode';

import {PdfCache} from './pdf_cache';
import {Preview, sourceFor} from './preview';
import {Renderer} from './renderer';

const READER = 'markdownPdfPreview.reader';
const SIDEBAR = 'markdownPdfPreview.live';
const MODES = [
  {label: 'Only Markdown', mode: 'markdown'},
  {label: 'Only Preview', mode: 'preview'},
  {label: 'Markdown and Preview side by side', mode: 'split'},
] as const;
type Mode = (typeof MODES)[number]['mode'];

function activeMarkdown() {
  const input = window.tabGroups.activeTabGroup.activeTab?.input;
  const reader = input instanceof TabInputCustom && input.viewType === READER;
  if (!reader && !(input instanceof TabInputText)) return;
  const document = reader
    ? workspace.textDocuments.find(
        d => d.uri.toString() === input.uri.toString(),
      )
    : window.activeTextEditor?.document;
  if (
    document?.languageId !== 'markdown' ||
    document.uri.toString() !== input.uri.toString()
  )
    return;
  return {document, reader};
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
  const caches = new WeakMap<TextDocument, PdfCache>();
  const selectedMode = () =>
    context.globalState.get<Mode>('viewMode', 'markdown');
  let sidebar: {view: WebviewView; preview: Preview} | undefined;
  let sideDocument: TextDocument | undefined;

  function cacheFor(document: TextDocument) {
    let cache = caches.get(document);
    if (!cache) {
      cache = new PdfCache(document, markdown =>
        renderer.render(markdown, sourceFor(document)),
      );
      caches.set(document, cache);
    }
    return cache;
  }

  function save(document: TextDocument) {
    return exportPdf(document, cacheFor(document)).catch(report);
  }

  function createPreview(webview: Webview) {
    return new Preview(
      webview,
      assets,
      cacheFor,
      document => void save(document),
    );
  }

  async function showSide(document?: TextDocument) {
    const wasOpen = !!sideDocument;
    sideDocument = document;
    sidebar?.preview.show(document, window.activeTextEditor);
    // Removing the last view alone can leave an empty secondary sidebar.
    // Leave it alone if the user has switched to another view such as Chat.
    if (!document && sidebar?.view.visible) {
      await commands.executeCommand('workbench.action.closeAuxiliaryBar');
    }
    if (wasOpen !== !!document) {
      await commands.executeCommand(
        'setContext',
        'markdownPdfPreview.showSide',
        !!document,
      );
    }
    if (!document || document !== sideDocument || sidebar?.view.visible) return;
    if (sidebar) {
      sidebar.view.show(true);
    } else {
      await commands.executeCommand(SIDEBAR + '.focus', {preserveFocus: true});
    }
  }

  let last:
    | {tab?: Tab; document?: TextDocument; reader?: boolean; mode: Mode}
    | undefined;

  async function update() {
    const current = activeMarkdown();
    const tab = window.tabGroups.activeTabGroup.activeTab;
    const mode = selectedMode();
    if (
      last &&
      last.tab === tab &&
      last.mode === mode &&
      last.document === current?.document &&
      last.reader === current?.reader
    )
      return;
    last = {tab, mode, ...current};
    const needsReader = mode === 'preview';
    if (current && current.reader !== needsReader) {
      // Use VS Code's own "Reopen Editor With" action. Both editors share
      // the text model, so there is no sibling tab to pin, save or close.
      await commands.executeCommand(
        'reopenActiveEditorWith',
        needsReader ? READER : 'default',
      );
      return;
    }
    await showSide(mode === 'split' ? current?.document : undefined);
  }

  // Tab and text editor notifications arrive separately during one switch.
  let timer: NodeJS.Timeout | undefined;
  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(() => void update().catch(report), 25);
  }

  async function chooseView() {
    if (!activeMarkdown()) return;
    const choice = await window.showQuickPick(
      MODES.map(item => ({
        ...item,
        description: item.mode === selectedMode() ? 'Current' : undefined,
      })),
      {
        title: 'Markdown Preview',
        placeHolder: 'Choose a view for this and future Markdown files',
      },
    );
    if (!choice) return;
    await context.globalState.update('viewMode', choice.mode);
    last = undefined;
    schedule();
  }

  context.subscriptions.push(
    renderer,
    window.registerCustomEditorProvider(
      READER,
      {
        resolveCustomTextEditor(document: TextDocument, panel) {
          const preview = createPreview(panel.webview);
          preview.show(document);
          panel.onDidDispose(() => preview.dispose());
          panel.onDidChangeViewState(schedule);
          schedule();
        },
      },
      {webviewOptions: {enableFindWidget: true}},
    ),
    window.registerWebviewViewProvider(SIDEBAR, {
      resolveWebviewView(view) {
        const preview = createPreview(view.webview);
        sidebar = {view, preview};
        preview.show(sideDocument, window.activeTextEditor);
        view.onDidDispose(() => {
          preview.dispose();
          if (sidebar?.view === view) sidebar = undefined;
        });
      },
    }),
    commands.registerCommand('markdownPdfPreview.chooseView', () =>
      chooseView().catch(report),
    ),
    commands.registerCommand('markdownPdfPreview.export', () => {
      const current = activeMarkdown();
      if (current) return save(current.document);
      return undefined;
    }),
    window.onDidChangeActiveTextEditor(schedule),
    window.tabGroups.onDidChangeTabs(schedule),
    window.tabGroups.onDidChangeTabGroups(schedule),
    workspace.onDidOpenTextDocument(schedule),
    {dispose: () => clearTimeout(timer)},
  );
  schedule();
}
