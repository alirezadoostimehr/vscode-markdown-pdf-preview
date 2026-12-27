export interface Anchor {
  line: number;
  top: number;
}

/** Find the last anchor at or before the requested line or pixel. */
function preceding(points: Anchor[], key: keyof Anchor, value: number) {
  let low = 0;
  let high = points.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (points[mid][key] <= value) low = mid + 1;
    else high = mid;
  }
  return Math.max(0, low - 1);
}

/** A monotone map between source lines and measured content positions. */
export class LineMap {
  private readonly points: Anchor[] = [];

  constructor(anchors: Anchor[], count: number, height: number) {
    // A list item and its paragraph can start on the same line. Inline
    // spans can also sit a few pixels above the preceding text baseline.
    for (const {line, top} of anchors) {
      const previous = this.points.at(-1);
      if (!Number.isFinite(line) || line < 0 || line >= count) continue;
      if (previous && previous.line >= line) continue;
      this.points.push({line, top: Math.max(previous?.top ?? 0, top)});
    }
    if (!this.points.length) this.points.push({line: 0, top: 0});
    const last = this.points.at(-1)!;
    this.points.push({line: count, top: Math.max(last.top, height)});
  }

  private convert(input: keyof Anchor, output: keyof Anchor, value: number) {
    const index = preceding(this.points, input, value);
    const from = this.points[index];
    const to = this.points[index + 1];
    if (!to || value <= from[input]) return from[output];
    const fraction = (value - from[input]) / (to[input] - from[input]);
    return from[output] + fraction * (to[output] - from[output]);
  }

  top(line: number) {
    return this.convert('line', 'top', line);
  }

  line(top: number) {
    return this.convert('top', 'line', top);
  }

  /** Clicking a wrapped paragraph belongs to its source, not a blank line. */
  hit(top: number) {
    const index = preceding(this.points, 'top', top);
    return this.points[Math.min(index, this.points.length - 2)].line;
  }
}
