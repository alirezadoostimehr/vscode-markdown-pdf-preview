import {readFile, realpath, stat} from 'node:fs/promises';
import {dirname, isAbsolute, relative, resolve, sep} from 'node:path';

import {imageSize} from 'image-size';
import {marked, type Token} from 'marked';

export interface Source {
  readonly file: string;
  readonly root: string;
}

interface Image {
  readonly url: string;
  readonly width: number;
}

export type Images = ReadonlyMap<string, Image>;

function inside(root: string, file: string) {
  const path = relative(root, file);
  return path !== '..' && !path.startsWith('..' + sep) && !isAbsolute(path);
}

/** Resolve only relative references inside the trusted document folder. */
async function readImage(
  source: Source,
  href: string,
): Promise<Image | undefined> {
  const path = decodeURIComponent(href.split(/[?#]/)[0]);
  if (!path || isAbsolute(path) || /^([a-z][\w+.-]*:|\\)/i.test(path)) return;
  const file = resolve(dirname(source.file), path);
  if (!inside(source.root, file)) return;
  const actual = await realpath(file);
  if (!inside(await realpath(source.root), actual)) return;
  const info = await stat(actual);
  if (!info.isFile() || info.size > 8 * 1024 * 1024) return;
  const bytes = await readFile(actual);
  const {width, height, type} = imageSize(bytes);
  if (!width || !height || width * height > 16_000_000) return;
  if (type !== 'png' && type !== 'jpg') return;
  return {
    width: width * 0.75,
    url:
      'data:image/' +
      (type === 'png' ? 'png' : 'jpeg') +
      ';base64,' +
      bytes.toString('base64'),
  };
}

export async function loadImages(
  tokens: Token[],
  source?: Source,
): Promise<Images> {
  const images = new Map<string, Image>();
  if (!source) return images;
  const paths = new Set<string>();
  void marked.walkTokens(tokens, token => {
    if (token.type === 'image') paths.add(token.href);
  });
  for (const path of paths) {
    try {
      const image = await readImage(source, path);
      if (image) images.set(path, image);
    } catch {
      // A missing, malformed, or unreadable image keeps its alt text.
    }
  }
  return images;
}
