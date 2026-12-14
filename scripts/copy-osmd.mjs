import { mkdir, copyFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

const source = resolve('node_modules/opensheetmusicdisplay/build/opensheetmusicdisplay.min.js');
const target = resolve('public/metalofono/vendor/opensheetmusicdisplay.min.js');
await mkdir(dirname(target), { recursive: true });
await copyFile(source, target);
console.log('OpenSheetMusicDisplay 3.0.0 preparado para el PWA.');
