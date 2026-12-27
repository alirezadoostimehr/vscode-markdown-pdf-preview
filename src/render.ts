import {readFileSync} from 'node:fs';
import {join} from 'node:path';

import {decodeHTMLStrict} from 'entities';
import {marked, type MarkedToken, type Token, type Tokens} from 'marked';
import pdfMake from 'pdfmake';
import type {
  Content,
  ContentText,
  TDocumentDefinitions,
} from 'pdfmake/interfaces';

import {loadImages, type Images, type Source} from './images';
import {codeStart, indexLines, tableLine} from './source_lines';

export interface PdfPosition {
  line: number;
  page: number;
  fraction: number;
}

export interface RenderedPdf {
  bytes: Uint8Array;
  positions: PdfPosition[];
}

interface BlockContext {
  images: Images;
  line: (token: Token) => number;
}

const TOP = 50;
const BOTTOM = 52;

// Named style references are exposed by pdfmake's layout callback. Unlike
// PDF destinations or annotations they leave no trace in the exported file.
function lineStyle(line: number) {
  return 'source-' + line;
}

const INK = '#172133';
const ACCENT = '#145f99';
const MUTED = '#546477';
const TINT = '#f0f4f8';

/** Supply only bundled font bytes. Never let Markdown select files or URLs. */
export function configurePdf(fontDir: string) {
  const load = (name: string) => readFileSync(join(fontDir, name));
  const mono = load('RobotoMono.ttf');
  pdfMake.setLocalAccessPolicy(() => false);
  pdfMake.setUrlAccessPolicy(() => false);
  pdfMake.setFonts({
    Roboto: {
      normal: load('Roboto-Regular.ttf'),
      bold: load('Roboto-Medium.ttf'),
      italics: load('Roboto-Italic.ttf'),
      bolditalics: load('Roboto-MediumItalic.ttf'),
    },
    Mono: {normal: mono, bold: mono, italics: mono, bolditalics: mono},
  });
}

// pdfmake flattens nested text arrays and loses their parent styles.
// Apply each layer of formatting to the individual text runs instead.
function inline(
  tokens: Token[],
  style: Partial<ContentText> = {},
): ContentText[] {
  const parts: ContentText[] = [];
  // Marked also exposes generic tokens for user plugins. We use its built-ins.
  for (const token of tokens as MarkedToken[]) {
    switch (token.type) {
      case 'strong':
        parts.push(...inline(token.tokens, {bold: true}));
        break;
      case 'em':
        parts.push(...inline(token.tokens, {italics: true}));
        break;
      case 'del':
        parts.push(...inline(token.tokens, {decoration: 'lineThrough'}));
        break;
      case 'codespan':
        parts.push({
          text: token.text,
          font: 'Mono',
          background: TINT,
          fontSize: 9.5,
        });
        break;
      case 'link': {
        const href = decodeHTMLStrict(token.href);
        const link = /^(https?:\/\/|mailto:)/i.test(href) ? href : undefined;
        parts.push(...inline(token.tokens, {color: ACCENT, link}));
        break;
      }
      case 'image':
        parts.push({
          text: token.text || '[Image]',
          color: MUTED,
          italics: true,
        });
        break;
      case 'br':
        parts.push({text: '\n'});
        break;
      case 'text':
        parts.push({
          text: token.tokens
            ? inline(token.tokens)
            : decodeHTMLStrict(token.text).replace(/\n/g, ' '),
        });
        break;
      case 'checkbox':
        // The list marker draws the box for both tight and loose lists.
        break;
      case 'escape':
        parts.push({text: token.text});
        break;
      default:
        parts.push({text: token.raw});
    }
  }
  return parts.map(part => ({...style, ...part}));
}

// A PDF image occupies a block. Preserve the text on either side of it.
function paragraph(tokens: Token[], images: Images, width: number): Content[] {
  const stack: Content[] = [];
  let run: Token[] = [];
  function flush() {
    if (run.length) stack.push({text: inline(run)});
    run = [];
  }
  for (const token of tokens as MarkedToken[]) {
    const child =
      token.type === 'link' && token.tokens.length === 1
        ? token.tokens[0]
        : token;
    const image = child.type === 'image' ? images.get(child.href) : undefined;
    if (!image) {
      run.push(token);
      continue;
    }
    flush();
    const link =
      token.type === 'link' && /^https?:\/\//i.test(token.href)
        ? token.href
        : undefined;
    stack.push({
      image: image.url,
      fit: [Math.min(image.width, width), 600],
      link,
      margin: [0, 4],
    });
  }
  flush();
  return stack;
}

function list(
  token: Tokens.List,
  context: BlockContext,
  width: number,
): Content {
  const stack = token.items.map((item, index): Content => {
    const label = token.ordered
      ? String(Number(token.start) + index) + '.'
      : '•';
    const marker = item.task
      ? {
          canvas: [
            {
              type: 'rect' as const,
              x: 1,
              y: 3,
              w: 9,
              h: 9,
              r: 1.5,
              lineColor: ACCENT,
              color: item.checked ? ACCENT : '#ffffff',
            },
            ...(item.checked
              ? [
                  {
                    type: 'polyline' as const,
                    lineWidth: 1.2,
                    lineColor: '#ffffff',
                    points: [
                      {x: 3, y: 7},
                      {x: 5, y: 9},
                      {x: 8, y: 5.5},
                    ],
                  },
                ]
              : []),
          ],
        }
      : {text: label, color: MUTED, alignment: 'right' as const};
    return {
      columns: [
        {...marker, width: token.ordered ? 26 : 12},
        {stack: blocks(item.tokens, context, width - 33)},
      ],
      columnGap: 7,
    };
  });
  return {stack, margin: [0, 1, 0, 4]};
}

function table(
  token: Tokens.Table,
  context: BlockContext,
  width: number,
): Content {
  // Explicit widths keep an unbroken identifier from stretching every
  // column to its own minimum width.
  const cellWidth = Math.max(1, width / token.header.length - 12);
  const body = [token.header, ...token.rows].map((row, index) =>
    row.map(cell => ({
      stack: paragraph(cell.tokens, context.images, cellWidth),
      style: lineStyle(tableLine(context.line(token), index)),
      alignment: cell.align ?? ('left' as const),
      bold: cell.header,
      fillColor: cell.header ? '#e2ebf4' : index % 2 ? '#ffffff' : '#f6f8fb',
    })),
  );
  return {
    table: {headerRows: 1, widths: token.header.map(() => cellWidth), body},
    layout: {
      hLineWidth: () => 0,
      vLineWidth: () => 0,
      paddingTop: () => 5,
      paddingBottom: () => 5,
      paddingLeft: () => 6,
      paddingRight: () => 6,
    },
    fontSize: 10,
    margin: [0, 4, 0, 11],
  };
}

function blocks(
  tokens: Token[],
  context: BlockContext,
  width = 487,
): Content[] {
  const content: Content[] = [];
  for (const token of tokens as MarkedToken[]) {
    const line = context.line(token);
    const style = lineStyle(line);
    switch (token.type) {
      case 'heading': {
        const title = inline(token.tokens);
        // While the author is typing, a heading can have no visible text.
        // pdfmake needs a nonempty line to attach a PDF outline entry.
        if (!title.some(run => run.text)) break;
        content.push({
          text: title,
          style,
          bold: true,
          color: INK,
          headlineLevel: token.depth,
          outline: true,
          fontSize: [25, 18, 15, 13, 12, 11][token.depth - 1],
          margin: [0, content.length ? 10 : 0, 0, 6],
        });
        break;
      }
      case 'code':
        content.push({
          table: {
            widths: ['*'],
            body: [
              [
                {
                  stack: token.text.split('\n').map((text, i) => ({
                    text: text.replace(/\t/g, '    ') || ' ',
                    style: lineStyle(codeStart(token, line) + i),
                  })),
                  font: 'Mono',
                  fontSize: 9,
                  color: INK,
                  fillColor: TINT,
                  preserveLeadingSpaces: true,
                  wordBreak: 'break-all',
                  margin: [7, 6],
                },
              ],
            ],
          },
          layout: 'noBorders',
          margin: [0, 2, 0, 10],
        });
        break;
      case 'blockquote':
        content.push({
          table: {
            widths: ['*'],
            body: [
              [
                {
                  stack: blocks(token.tokens, context, width - 17),
                  color: MUTED,
                },
              ],
            ],
          },
          layout: {
            hLineWidth: () => 0,
            vLineWidth: i => (i === 0 ? 2 : 0),
            vLineColor: () => '#9cb9d0',
            paddingLeft: () => 11,
          },
          margin: [0, 2, 0, 9],
        });
        break;
      case 'table':
        content.push(table(token, context, width));
        break;
      case 'list':
        content.push(list(token, context, width));
        break;
      case 'hr':
        content.push({
          table: {
            widths: ['*'],
            body: [
              [{text: '', fontSize: 1, lineHeight: 0.1, fillColor: '#ced9e4'}],
            ],
          },
          layout: {
            hLineWidth: () => 0,
            vLineWidth: () => 0,
            paddingTop: () => 0.7,
            paddingBottom: () => 0,
          },
          margin: [0, 6, 0, 10],
        });
        break;
      case 'paragraph':
      case 'text':
        content.push({
          style,
          stack: paragraph(token.tokens ?? [token], context.images, width),
          margin: [0, 0, 0, token.type === 'text' ? 3 : 8],
        });
        break;
      case 'checkbox':
      case 'space':
      case 'def':
        break;
      default:
        content.push({text: token.raw, style, margin: [0, 0, 0, 8]});
    }
  }
  return content;
}

export async function renderPdf(
  markdown: string,
  source?: Source,
): Promise<RenderedPdf> {
  const tokens = marked.lexer(markdown, {gfm: true});
  const images = await loadImages(tokens, source);
  const content = blocks(tokens, {images, line: indexLines(tokens)});
  const positions: PdfPosition[] = [];
  const definition: TDocumentDefinitions = {
    content: content.length ? content : [' '],
    pageSize: 'A4',
    pageMargins: [54, TOP, 54, BOTTOM],
    defaultStyle: {font: 'Roboto', fontSize: 11, lineHeight: 1.28, color: INK},
    pageBreakBefore: (node, queries) => {
      const moveHeading =
        !!node.headlineLevel &&
        !queries.getFollowingNodesOnPage().length &&
        !!queries.getNodesOnNextPage().length;
      if (typeof node.style === 'string' && node.style.startsWith('source-')) {
        const line = Number(node.style.slice('source-'.length));
        // All cells in a table row refer to the same Markdown line.
        if (line > (positions.at(-1)?.line ?? -1)) {
          const {pageNumber, top, pageInnerHeight} = node.startPosition;
          positions.push({
            line,
            page: moveHeading ? pageNumber + 1 : pageNumber,
            fraction:
              (moveHeading ? TOP : top) / (pageInnerHeight + TOP + BOTTOM),
          });
        }
      }
      return moveHeading;
    },
    footer: (page, pages) => ({
      text: page + '  /  ' + pages,
      alignment: 'right',
      fontSize: 9,
      color: MUTED,
      margin: [0, 16, 54, 0],
    }),
  };
  try {
    const bytes = await pdfMake.createPdf(definition).getBuffer();
    return {bytes, positions};
  } catch (error) {
    // A damaged image can pass a header check but fail during PDF decoding.
    if (
      images.size &&
      error instanceof Error &&
      error.message.startsWith('Invalid image')
    ) {
      return renderPdf(markdown);
    }
    throw error;
  }
}
