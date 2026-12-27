import {escapeAttribute, escapeText} from 'entities';
import {marked, Renderer, type Token, type Tokens} from 'marked';

import {loadImages, type Source} from './images';
import {codeStart, indexLines, tableLine} from './source_lines';

function span(line: number, html: string) {
  return `<span data-line="${line}">${html}</span>`;
}

/** Attach zero-based source lines without inserting visible line breaks. */
class ReadingRenderer extends Renderer {
  constructor(private readonly line: (token: Token) => number) {
    super();
  }

  private tag(token: Token, html: string) {
    return html.replace('>', ` data-line="${this.line(token)}">`);
  }

  override heading(token: Tokens.Heading) {
    return this.tag(token, super.heading(token));
  }

  override paragraph(token: Tokens.Paragraph) {
    return this.tag(token, super.paragraph(token));
  }

  override listitem(token: Tokens.ListItem) {
    return this.tag(token, super.listitem(token));
  }

  override hr(token: Tokens.Hr) {
    return this.tag(token, super.hr(token));
  }

  override html(token: Tokens.HTML | Tokens.Tag) {
    const html = escapeText(token.text);
    return token.block ? span(this.line(token), html) : html;
  }

  override text(token: Tokens.Text | Tokens.Escape) {
    const html = super.text(token);
    if ('tokens' in token && token.tokens) return html;
    if (!html.includes('\n')) return html;
    const start = this.line(token);
    return html
      .split('\n')
      .map((part, i) => span(start + i, part))
      .join('\n');
  }

  override br(token: Tokens.Br) {
    return '<br>' + span(this.line(token) + 1, '');
  }

  override code(token: Tokens.Code) {
    const start = codeStart(token, this.line(token));
    const lines = token.text
      .split('\n')
      .map((text, i) => span(start + i, escapeText(text)));
    return '<pre><code>' + lines.join('\n') + '</code></pre>\n';
  }

  override table(token: Tokens.Table) {
    let row = 0;
    const start = this.line(token);
    return super
      .table(token)
      .replace(/<tr>/g, () => `<tr data-line="${tableLine(start, row++)}">`);
  }
}

/** Render flowing Markdown without starting PDF layout or fetching resources. */
export async function renderReading(markdown: string, source?: Source) {
  const tokens = marked.lexer(markdown, {gfm: true});
  const images = await loadImages(tokens, source);
  const renderer = new ReadingRenderer(indexLines(tokens));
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
