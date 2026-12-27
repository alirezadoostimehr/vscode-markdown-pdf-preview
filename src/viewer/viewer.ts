import {
  AnnotationEditorType,
  PDFWorker,
  getDocument,
  type PDFDocumentLoadingTask,
} from 'pdfjs-dist';
import {EventBus, PDFViewer} from 'pdfjs-dist/web/pdf_viewer.mjs';

interface ViewState {
  id: string;
  scale: string;
  top: number;
  left: number;
}

declare function acquireVsCodeApi(): {
  getState(): ViewState | undefined;
  setState(state: ViewState): void;
  postMessage(message: {type: 'ready' | 'export' | 'read'}): void;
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
    id: state.id,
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

async function display(data: Uint8Array, id: string) {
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
    ready = false;
    container.hidden = true;
    showError('Preparing PDF…');
  }
  if (message?.type === 'pdf') void display(message.bytes, message.id);
  if (message?.type === 'error') showError(message.message);
});
try {
  worker = await startWorker();
  host.postMessage({type: 'ready'});
} catch (error) {
  showError(String(error));
}
