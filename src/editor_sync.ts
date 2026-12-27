import {
  Range,
  Selection,
  TextEditorRevealType,
  ThemeColor,
  window,
  type Disposable,
  type TextEditor,
  type Webview,
} from 'vscode';

/** Keep one editor paired with the matching revision in the sidebar. */
export class EditorSync {
  private readonly subscriptions: Disposable[];
  private readonly marker = window.createTextEditorDecorationType({
    isWholeLine: true,
    borderStyle: 'solid',
    borderColor: new ThemeColor('focusBorder'),
    borderWidth: '0 0 0 2px',
  });
  private revision?: number;
  private lastTop = 0;
  private lastSelection = -1;
  private reveal?: {line: number; expires: number};

  constructor(
    readonly editor: TextEditor,
    private readonly webview: Webview,
  ) {
    this.subscriptions = [
      this.marker,
      window.onDidChangeTextEditorVisibleRanges(event => {
        if (event.textEditor !== editor || !this.revision) return;
        const first = this.firstLine();
        if (first === this.lastTop) return;
        this.lastTop = first;
        // A smooth reveal can deliver several intermediate scroll events.
        if (this.reveal && performance.now() < this.reveal.expires) {
          if (Math.floor(first) === this.reveal.line) this.reveal = undefined;
          return;
        }
        this.reveal = undefined;
        this.send('scroll', first);
      }),
      window.onDidChangeTextEditorSelection(event => {
        if (event.textEditor !== editor) return;
        const line = editor.selection.active.line;
        if (line === this.lastSelection) return;
        this.mark(line);
        if (this.revision) this.send('select', line);
      }),
      webview.onDidReceiveMessage(message => {
        if (
          !this.revision ||
          message?.revision !== this.revision ||
          editor !== window.activeTextEditor
        )
          return;
        const line = message.line;
        if (
          !Number.isFinite(line) ||
          line < 0 ||
          line >= editor.document.lineCount
        )
          return;
        if (message.type === 'scroll') this.scroll(line);
        if (message.type === 'select' && Number.isInteger(line))
          this.select(line);
      }),
    ];
  }

  private firstLine() {
    const start = this.editor.visibleRanges[0]?.start;
    if (!start) return 0;
    const length = this.editor.document.lineAt(start.line).text.length;
    return start.line + start.character / (length + 1);
  }

  private mark(line: number) {
    this.lastSelection = line;
    this.editor.setDecorations(this.marker, [
      this.editor.document.lineAt(line).range,
    ]);
  }

  private send(type: 'scroll' | 'select', line: number) {
    void this.webview.postMessage({type, line, revision: this.revision});
  }

  private scroll(first: number) {
    const line = Math.floor(first);
    const text = this.editor.document.lineAt(line);
    const column = Math.floor((first - line) * text.text.length);
    const position = text.range.start.with({character: column});
    this.reveal = {line, expires: performance.now() + 200};
    this.editor.revealRange(
      new Range(position, position),
      TextEditorRevealType.AtTop,
    );
  }

  private select(line: number) {
    const text = this.editor.document.lineAt(line);
    const position = text.range.start.with({
      character: text.firstNonWhitespaceCharacterIndex,
    });
    this.editor.selection = new Selection(position, position);
    if (!this.editor.visibleRanges.some(range => range.contains(position))) {
      this.reveal = {line, expires: performance.now() + 200};
      this.editor.revealRange(
        text.range,
        TextEditorRevealType.InCenterIfOutsideViewport,
      );
    }
  }

  pause() {
    this.revision = undefined;
    this.reveal = undefined;
  }

  snapshot(revision: number) {
    this.revision = revision;
    this.lastTop = this.firstLine();
    this.mark(this.editor.selection.active.line);
    return {first: this.lastTop, selected: this.lastSelection};
  }

  dispose() {
    for (const subscription of this.subscriptions) subscription.dispose();
  }
}
