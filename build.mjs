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
  entryPoints: ['src/pdf_worker.ts'],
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
