import {
  copyFile,
  cp,
  mkdir,
  readFile,
  readdir,
  writeFile,
} from 'node:fs/promises';
import {createRequire} from 'node:module';

import {build} from 'esbuild';

const require = createRequire(import.meta.url);
await mkdir('dist/fonts', {recursive: true});
await cp('node_modules/pdfmake/fonts/Roboto', 'dist/fonts', {recursive: true});
await copyFile(
  require.resolve('@expo-google-fonts/roboto-mono/400Regular/RobotoMono_400Regular.ttf'),
  'dist/fonts/RobotoMono.ttf',
);

const worker = await build({
  metafile: true,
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
for (const file of [
  'index.html',
  'viewer.css',
  'reading.html',
  'reading.css',
  'toolbar.css',
]) {
  await copyFile('src/viewer/' + file, viewer + '/' + file);
}
await copyFile(pdfjs + '/web/pdf_viewer.css', viewer + '/pdf_viewer.css');
await cp(pdfjs + '/web/images', viewer + '/images', {recursive: true});
await copyFile(pdfjs + '/build/pdf.worker.min.mjs', viewer + '/pdf.worker.mjs');
await build({
  entryPoints: ['src/viewer/viewer.ts', 'src/viewer/reading.ts'],
  bundle: true,
  outdir: viewer,
  platform: 'browser',
  target: 'chrome140',
  format: 'esm',
  minify: true,
  legalComments: 'eof',
});

// Ship notices for the packages that actually contributed bundled code.
const packages = new Set(['pdfjs-dist', 'dompurify']);
for (const output of Object.values(worker.metafile.outputs)) {
  for (const path of Object.keys(output.inputs)) {
    const match = path.match(/^node_modules\/((?:@[^/]+\/)?[^/]+)\//);
    if (match) packages.add(match[1]);
  }
}
const notices = [];
for (const name of [...packages].sort()) {
  const directory = 'node_modules/' + name;
  const metadata = require('./' + directory + '/package.json');
  const file = (await readdir(directory)).find(f =>
    /^license(\.md|\.txt)?$/i.test(f),
  );
  let license;
  if (file) {
    license = await readFile(directory + '/' + file, 'utf8');
  } else if (name === 'dfa' && metadata.license === 'MIT') {
    // The dfa package lists its author and MIT license only in package.json.
    const mit = await readFile('node_modules/fontkit/LICENSE', 'utf8');
    license =
      'Copyright Devon Govett\n\n' +
      mit.slice(mit.indexOf('Permission is hereby granted'));
  } else {
    throw new Error('Missing third-party license for ' + name);
  }
  notices.push(name + ' ' + metadata.version + '\n\n' + license.trim());
}
const fontLicense = await readFile(
  'node_modules/@expo-google-fonts/roboto-mono/LICENSE_FONT',
  'utf8',
);
notices.push(
  'Roboto and Roboto Mono\n\n' +
    'Copyright 2011 The Roboto Project Authors (https://github.com/googlefonts/roboto-classic)\n' +
    fontLicense,
);
await writeFile('dist/THIRD_PARTY_NOTICES.txt', notices.join('\n\n---\n\n'));
