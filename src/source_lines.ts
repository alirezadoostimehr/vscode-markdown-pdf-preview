import type {MarkedToken, Token, Tokens} from 'marked';

/**
 * Marked normalizes line endings and preserves consumed newlines in raw.
 * List items and quotes remove indentation, but retain those line breaks.
 * Count each sibling's raw text once, including spaces and hidden definitions.
 */
export function indexLines(tokens: Token[]) {
  const starts = new WeakMap<Token, number>();
  function visit(siblings: Token[], start: number) {
    let line = start;
    for (const token of siblings as MarkedToken[]) {
      starts.set(token, line);
      if (token.type === 'list') {
        visit(token.items, line);
      } else if ('tokens' in token && token.tokens) {
        visit(token.tokens, line);
      }
      line += token.raw.match(/\n/g)?.length ?? 0;
    }
  }
  visit(tokens, 0);
  return (token: Token) => starts.get(token) ?? 0;
}

export function codeStart(token: Tokens.Code, line: number) {
  return token.codeBlockStyle === 'indented' ? line : line + 1;
}

/** The row of dashes between the header and body has no rendered row. */
export function tableLine(start: number, row: number) {
  return start + row + (row === 0 ? 0 : 1);
}
