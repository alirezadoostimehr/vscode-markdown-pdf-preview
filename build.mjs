import {copyFile, cp, mkdir} from 'node:fs/promises';
import {createRequire} from 'node:module';

const require = createRequire(import.meta.url);
await mkdir('dist/fonts', {recursive: true});
await cp('node_modules/pdfmake/fonts/Roboto', 'dist/fonts', {recursive: true});
await copyFile(
  require.resolve('@expo-google-fonts/roboto-mono/400Regular/RobotoMono_400Regular.ttf'),
  'dist/fonts/RobotoMono.ttf',
);
