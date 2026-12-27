import {LineMap, type Anchor} from './line_map';

export interface ScrollMessage {
  type: 'scroll' | 'select';
  revision: number;
  line: number;
}

export interface Layout {
  revision: number;
  lineCount: number;
  sync?: {first: number; selected: number};
}

/** Synchronize an independently scrolling webview with its text editor. */
export class Follow {
  private readonly marker = document.createElement('div');
  private layout?: Layout;
  private map?: LineMap;
  private lastScroll = 0;
  private first = 0;
  private selected?: number;

  constructor(
    private readonly container: HTMLElement,
    private readonly measure: () => Anchor[],
    private readonly post: (message: ScrollMessage) => void,
  ) {
    this.marker.id = 'active-line';
    this.marker.setAttribute('aria-hidden', 'true');
    new ResizeObserver(() => this.resize()).observe(container);
    container.addEventListener('load', () => this.resize(), true);
    container.addEventListener('scroll', () => this.onScroll(), {
      passive: true,
    });
    container.addEventListener('click', event => this.onClick(event));
    window.addEventListener('message', event => {
      const message = event.data;
      if (!this.layout?.sync || message?.revision !== this.layout.revision)
        return;
      if (message.type === 'scroll') this.scrollTo(message.line);
      if (message.type === 'select') this.select(message.line, true);
    });
  }

  clear() {
    this.layout = undefined;
    this.map = undefined;
    this.marker.remove();
  }

  show(layout: Layout) {
    // Preserve a preview-only adjustment across edits at the same location.
    if (!this.layout || layout.sync?.first !== this.layout.sync?.first) {
      this.first = layout.sync?.first ?? 0;
    }
    this.layout = layout;
    this.selected = layout.sync?.selected;
    this.marker.hidden = true;
    this.container.append(this.marker);
    this.resize();
  }

  resize() {
    if (!this.layout) return;
    const anchors = this.measure();
    this.map = new LineMap(
      anchors,
      this.layout.lineCount,
      this.container.scrollHeight,
    );
    if (this.layout.sync) this.scrollTo(this.first);
    this.select(this.selected, false);
  }

  private scrollTo(first: number) {
    if (!this.map) return;
    this.first = first;
    // Keep a little space above the first visible line, including headings.
    this.container.scrollTop = first === 0 ? 0 : this.map.top(first) - 10;
    this.lastScroll = this.container.scrollTop;
  }

  private select(line: number | undefined, reveal: boolean) {
    this.selected = line;
    if (line === undefined || !this.map) return;
    const top = this.map.top(line);
    this.marker.hidden = false;
    this.marker.dataset.sourceLine = String(line);
    this.marker.style.transform = `translateY(${top}px)`;
    if (!reveal) return;
    const view = this.container;
    if (top < view.scrollTop || top + 18 > view.scrollTop + view.clientHeight) {
      view.scrollTop = top - view.clientHeight / 2;
      this.lastScroll = view.scrollTop;
      this.first = this.map.line(view.scrollTop + 10);
    }
  }

  private onScroll() {
    if (!this.map || !this.layout?.sync) return;
    const top = this.container.scrollTop;
    // Programmatic movement must never bounce back to the source editor.
    if (top === this.lastScroll) return;
    this.lastScroll = top;
    this.first = top <= 0 ? 0 : this.map.line(top + 10);
    this.post({
      type: 'scroll',
      revision: this.layout.revision,
      line: this.first,
    });
  }

  private onClick(event: MouseEvent) {
    if (!this.map || !this.layout || !(event.target instanceof Element)) return;
    if (
      event.target.closest('a, input, button') ||
      !window.getSelection()?.isCollapsed
    )
      return;
    const view = this.container;
    const y = event.clientY - view.getBoundingClientRect().top + view.scrollTop;
    // Several soft Markdown lines can share one row of rendered text.
    const anchor = event.target.closest<HTMLElement>('[data-line]');
    const line =
      anchor && !anchor.querySelector('[data-line]')
        ? Number(anchor.dataset.line)
        : this.map.hit(y);
    this.select(line, false);
    if (this.layout.sync)
      this.post({type: 'select', revision: this.layout.revision, line});
  }
}
