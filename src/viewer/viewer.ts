import {
  AnnotationEditorType,
  GlobalWorkerOptions,
  getDocument,
  type PDFDocumentLoadingTask,
} from 'pdfjs-dist';
import {EventBus, PDFViewer} from 'pdfjs-dist/web/pdf_viewer.mjs';

interface ViewState {
  scale: string;
  top: number;
  left: number;
}

declare function acquireVsCodeApi(): {
  getState(): ViewState | undefined;
  setState(state: ViewState): void;
  postMessage(message: {type: 'ready' | 'export'}): void;
};

const host = acquireVsCodeApi();
const container = document.querySelector<HTMLDivElement>('#document')!;
const status = document.querySelector<HTMLDivElement>('#status')!;
const page = document.querySelector<HTMLInputElement>('#page')!;
const count = document.getElementById('count')!;
const button = (id: string) =>
  document.querySelector<HTMLButtonElement>('#' + id)!;
const events = new EventBus();
const viewer = new PDFViewer({
  container,
  eventBus: events,
  annotationEditorMode: AnnotationEditorType.DISABLE,
  enableAutoLinking: false,
});
GlobalWorkerOptions.workerSrc = new URL(
  './pdf.worker.mjs',
  import.meta.url,
).href;

let state = host.getState() ?? {scale: 'page-width', top: 0, left: 0};
let loading: PDFDocumentLoadingTask | undefined;
let active: PDFDocumentLoadingTask | undefined;
let ready = false;

function updateControls() {
  page.disabled = false;
  if (document.activeElement !== page)
    page.value = String(viewer.currentPageNumber);
  count.textContent = String(viewer.pagesCount);
  button('previous').disabled = viewer.currentPageNumber <= 1;
  button('next').disabled = viewer.currentPageNumber >= viewer.pagesCount;
  button('fit').textContent = Math.round(viewer.currentScale * 100) + '%';
  for (const id of ['in', 'out', 'fit', 'export']) button(id).disabled = false;
}

function remember() {
  if (!ready) return;
  state = {
    scale: viewer.currentScaleValue,
    top: container.scrollTop,
    left: container.scrollLeft,
  };
  host.setState(state);
}

events.on('pagesinit', () => {
  viewer.currentScaleValue = state.scale;
  container.scrollTo(state.left, state.top);
  ready = true;
  updateControls();
  status.hidden = true;
});
events.on('pagechanging', updateControls);
events.on('scalechanging', () => {
  updateControls();
  remember();
});
container.addEventListener('scroll', remember, {passive: true});

new ResizeObserver(() => {
  if (ready && state.scale === 'page-width')
    viewer.currentScaleValue = 'page-width';
}).observe(container);

button('previous').onclick = () => viewer.previousPage();
button('next').onclick = () => viewer.nextPage();
button('in').onclick = () => viewer.increaseScale();
button('out').onclick = () => viewer.decreaseScale();
button('fit').onclick = () => {
  viewer.currentScaleValue = 'page-width';
};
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

async function display(data: Uint8Array) {
  const task = getDocument({data, useWasm: false});
  loading = task;
  try {
    const pdf = await task.promise;
    if (task !== loading) {
      await task.destroy();
      return;
    }
    remember();
    ready = false;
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
  if (message?.type === 'pdf') void display(message.bytes);
  if (message?.type === 'error') showError(message.message);
});
host.postMessage({type: 'ready'});
