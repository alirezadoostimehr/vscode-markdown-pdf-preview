import {escapeAttribute, escapeText} from 'entities';
import {marked, Renderer} from 'marked';

import {loadImages, type Source} from './images';

/** Render flowing Markdown without starting PDF layout or fetching resources. */
export async function renderReading(markdown: string, source?: Source) {
  const tokens = marked.lexer(markdown, {gfm: true});
  const images = await loadImages(tokens, source);
  const renderer = new Renderer();
  renderer.html = token => escapeText(token.text);
  renderer.image = token => {
    const image = images.get(token.href);
    const alt = token.text || '[Image]';
    if (!image) return '<em>' + escapeText(alt) + '</em>';
    return `<img src="${image.url}" alt="${escapeAttribute(alt)}">`;
  };
  renderer.link = function (token) {
    const label = this.parser.parseInline(token.tokens);
    if (!/^(?:https?:\/\/|mailto:)/i.test(token.href)) return label;
    return `<a href="${escapeAttribute(token.href)}">${label}</a>`;
  };
  return marked.parser(tokens, {renderer});
}
