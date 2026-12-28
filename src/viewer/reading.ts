import DOMPurify from 'dompurify';

import {Follow, type ScrollMessage} from './follow';

declare function acquireVsCodeApi(): {
  postMessage(
    message: ScrollMessage | {type: 'ready' | 'pages' | 'export'},
  ): void;
};

const host = acquireVsCodeApi();
const article = document.querySelector('article')!;
const file = document.getElementById('name')!;
let current: string | undefined;
const follow = new Follow(
  article,
  () => {
    const origin = article.getBoundingClientRect().top - article.scrollTop;
    return Array.from(
      article.querySelectorAll<HTMLElement>('[data-line]'),
      node => {
        const box = node.getBoundingClientRect();
        const inset = Math.min(8, Math.max(0, (box.height - 18) / 2));
        return {line: Number(node.dataset.line), top: box.top - origin + inset};
      },
    );
  },
  message => host.postMessage(message),
);

document.getElementById('pages')!.onclick = () =>
  host.postMessage({type: 'pages'});
document.getElementById('export')!.onclick = () =>
  host.postMessage({type: 'export'});

window.addEventListener('message', event => {
  const message = event.data;
  if (message?.type === 'clear') {
    follow.clear();
    file.textContent = file.title = '';
    article.replaceChildren();
    return;
  }
  if (message?.type === 'error') {
    follow.clear();
    article.textContent = message.message;
    return;
  }
  if (message?.type !== 'reading') return;
  const top = message.id === current ? article.scrollTop : 0;
  current = message.id;
  file.textContent = file.title = message.name;
  article.replaceChildren(
    DOMPurify.sanitize(message.html, {
      RETURN_DOM_FRAGMENT: true,
      ALLOWED_TAGS: [
        'a',
        'blockquote',
        'br',
        'code',
        'del',
        'em',
        'h1',
        'h2',
        'h3',
        'h4',
        'h5',
        'h6',
        'hr',
        'img',
        'input',
        'li',
        'ol',
        'p',
        'pre',
        'span',
        'strong',
        'table',
        'tbody',
        'td',
        'th',
        'thead',
        'tr',
        'ul',
      ],
      ALLOWED_ATTR: [
        'align',
        'alt',
        'checked',
        'data-line',
        'disabled',
        'href',
        'src',
        'start',
        'title',
        'type',
      ],
    }) ?? '',
  );
  // Keep native column sizing and confine overflow to the widest tables.
  for (const table of article.querySelectorAll('table')) {
    const wrapper = document.createElement('div');
    wrapper.className = 'table-scroll';
    table.replaceWith(wrapper);
    wrapper.append(table);
  }
  article.scrollTop = top;
  follow.show(message);
});
host.postMessage({type: 'ready'});
