import {copyFile, cp, mkdir} from 'node:fs/promises';
import {createRequire} from 'node:module';

import {build} from 'esbuild';

const require = createRequire(import.meta.url);
await mkdir('dist/fonts', {recursive: true});
await cp('node_modules/pdfmake/fonts/Roboto', 'dist/fonts', {recursive: true});
await copyFile(
  require.resolve('@expo-google-fonts/roboto-mono/400Regular/RobotoMono_400Regular.ttf'),
  'dist/fonts/RobotoMono.ttf',
);

await build({
  entryPoints: ['src/pdf_worker.ts', 'src/extension.ts'],
  bundle: true,
  outdir: 'dist',
  platform: 'node',
  // Select unicode-properties' inline lookup table for a standalone worker.
  conditions: ['browser'],
  target: 'node22',
  format: 'cjs',
  external: ['vscode'],
  minify: true,
  legalComments: 'eof',
});

const viewer = 'dist/viewer';
const pdfjs = 'node_modules/pdfjs-dist';
await mkdir(viewer, {recursive: true});
for (const file of ['index.html', 'viewer.css']) {
  await copyFile('src/viewer/' + file, viewer + '/' + file);
}
await copyFile(pdfjs + '/web/pdf_viewer.css', viewer + '/pdf_viewer.css');
await cp(pdfjs + '/web/images', viewer + '/images', {recursive: true});
await copyFile(pdfjs + '/build/pdf.worker.min.mjs', viewer + '/pdf.worker.mjs');
await build({
  entryPoints: ['src/viewer/viewer.ts'],
  bundle: true,
  outfile: viewer + '/viewer.js',
  platform: 'browser',
  target: 'chrome140',
  format: 'esm',
  minify: true,
  legalComments: 'eof',
});
