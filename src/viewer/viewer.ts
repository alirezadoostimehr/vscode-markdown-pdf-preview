import {
  AnnotationEditorType,
  PDFWorker,
  getDocument,
  type PDFDocumentLoadingTask,
} from 'pdfjs-dist';
import {EventBus, PDFViewer} from 'pdfjs-dist/web/pdf_viewer.mjs';

import type {PdfPosition} from '../render';
import {Follow, type Layout, type ScrollMessage} from './follow';

interface PageLayout extends Layout {
  id: string;
  positions: PdfPosition[];
}

interface ViewState {
  id: string;
  scale: string;
  top: number;
  left: number;
}

declare function acquireVsCodeApi(): {
  getState(): ViewState | undefined;
  setState(state: ViewState): void;
  postMessage(
    message: ScrollMessage | {type: 'ready' | 'export' | 'read'},
  ): void;
};

const host = acquireVsCodeApi();
const container = document.querySelector<HTMLDivElement>('#document')!;
const status = document.querySelector<HTMLDivElement>('#status')!;
const page = document.querySelector<HTMLInputElement>('#page')!;
const count = document.getElementById('count')!;
const zoom = document.getElementById('zoom')!;
const button = (id: string) =>
  document.querySelector<HTMLButtonElement>('#' + id)!;
const events = new EventBus();
const viewer = new PDFViewer({
  container,
  eventBus: events,
  // The webview supplies its own page styling. Let PDF.js use the entire
  // client width instead of reserving extra space for its default borders.
  removePageBorders: true,
  annotationEditorMode: AnnotationEditorType.DISABLE,
  enableAutoLinking: false,
});
// VS Code webviews can start workers from a blob, but the worker itself
// cannot import a module directly from the extension's resource URL.
async function startWorker() {
  const response = await fetch(new URL('./pdf.worker.mjs', import.meta.url));
  if (!response.ok) throw new Error('Cannot load the bundled PDF viewer.');
  const url = URL.createObjectURL(
    new Blob([await response.arrayBuffer()], {type: 'text/javascript'}),
  );
  const port = new Worker(url, {type: 'module'});
  port.onerror = () => showError('The PDF viewer failed to start.');
  URL.revokeObjectURL(url);
  return PDFWorker.create({port});
}

let worker: PDFWorker;
let state = host.getState() ?? {id: '', scale: 'page-width', top: 0, left: 0};
let loading: PDFDocumentLoadingTask | undefined;
let active: PDFDocumentLoadingTask | undefined;
let ready = false;
let layout: PageLayout | undefined;
const follow = new Follow(container, measurePages, message =>
  host.postMessage(message),
);

// Measure each page once per zoom or layout change. PDF.js draws the text
// layer lazily, so matching text nodes would miss pages outside the viewport.
function measurePages() {
  const origin = container.getBoundingClientRect();
  const pages = Array.from(
    container.querySelectorAll('.pdfViewer .page'),
    page => page.getBoundingClientRect(),
  );
  if (!pages.length || !layout) return [];
  const first = pages[0];
  const left =
    first.left - origin.left + container.scrollLeft + first.width * 0.06;
  container.style.setProperty('--marker-left', left + 'px');
  container.style.setProperty(
    '--marker-height',
    Math.max(7, first.height * 0.018) + 'px',
  );
  const anchors = [];
  for (const {line, page, fraction} of layout.positions) {
    const bounds = pages[page - 1];
    if (!bounds) continue;
    const top =
      bounds.top - origin.top + container.scrollTop + bounds.height * fraction;
    anchors.push({line, top});
  }
  return anchors;
}

function updateControls() {
  page.disabled = false;
  if (document.activeElement !== page)
    page.value = String(viewer.currentPageNumber);
  count.textContent = String(viewer.pagesCount);
  button('previous').disabled = viewer.currentPageNumber <= 1;
  button('next').disabled = viewer.currentPageNumber >= viewer.pagesCount;
  zoom.textContent = Math.round(viewer.currentScale * 100) + '%';
  for (const id of ['in', 'out', 'fit', 'export']) button(id).disabled = false;
}

function remember() {
  if (!ready) return;
  state = {
    id: state.id,
    scale: viewer.currentScaleValue,
    top: container.scrollTop,
    left: container.scrollLeft,
  };
  host.setState(state);
}

function fitWidth() {
  // Loading a page at its natural size can temporarily add a scrollbar.
  // Refit if scaling the page changed the space available to it.
  const width = container.clientWidth;
  viewer.currentScaleValue = 'page-width';
  if (container.clientWidth !== width) viewer.currentScaleValue = 'page-width';
}

events.on('pagesinit', () => {
  if (state.scale === 'page-width') fitWidth();
  else viewer.currentScaleValue = state.scale;
  container.scrollTo(state.left, state.top);
  ready = true;
  if (layout) follow.show(layout);
  updateControls();
  status.hidden = true;
});
events.on('pagechanging', updateControls);
events.on('scalechanging', () => {
  updateControls();
  remember();
  if (ready) requestAnimationFrame(() => follow.resize());
});
container.addEventListener('scroll', remember, {passive: true});

new ResizeObserver(() => {
  if (ready && state.scale === 'page-width' && container.clientWidth)
    fitWidth();
}).observe(container, {box: 'border-box'});

button('previous').onclick = () => viewer.previousPage();
button('next').onclick = () => viewer.nextPage();
button('in').onclick = () => viewer.increaseScale();
button('out').onclick = () => viewer.decreaseScale();
button('fit').onclick = fitWidth;
button('read').onclick = () => host.postMessage({type: 'read'});
button('export').onclick = () => host.postMessage({type: 'export'});
page.onfocus = () => page.select();
page.onkeydown = event => {
  if (event.key === 'Enter') page.blur();
};
page.onchange = () => {
  const number = Number(page.value);
  if (Number.isInteger(number) && number >= 1 && number <= viewer.pagesCount) {
    viewer.currentPageNumber = number;
  }
  page.value = String(viewer.currentPageNumber);
};

function showError(message: string) {
  status.textContent = message;
  status.hidden = false;
}

async function display(data: Uint8Array, next: PageLayout) {
  const {id} = next;
  const task = getDocument({data, worker, useWasm: false});
  loading = task;
  try {
    const pdf = await task.promise;
    if (task !== loading) {
      await task.destroy();
      return;
    }
    remember();
    ready = false;
    if (state.id !== id) {
      state = {id, scale: 'page-width', top: 0, left: 0};
    }
    layout = next;
    container.hidden = false;
    viewer.setDocument(pdf);
    const old = active;
    active = task;
    await old?.destroy();
  } catch (error) {
    if (task === loading) showError('Cannot display PDF. ' + String(error));
  }
}

window.addEventListener('message', event => {
  const message = event.data;
  if (message?.type === 'clear') {
    loading = undefined;
    layout = undefined;
    follow.clear();
    ready = false;
    container.hidden = true;
    showError('Preparing PDF…');
  }
  if (message?.type === 'pdf') void display(message.bytes, message);
  if (message?.type === 'error') showError(message.message);
});
try {
  worker = await startWorker();
  host.postMessage({type: 'ready'});
} catch (error) {
  showError(String(error));
}
