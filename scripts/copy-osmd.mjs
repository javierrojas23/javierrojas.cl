import { mkdir, copyFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

const source = resolve('node_modules/opensheetmusicdisplay/build/opensheetmusicdisplay.min.js');
const target = resolve('public/metalofono/vendor/opensheetmusicdisplay.min.js');
const licenseSource = resolve('node_modules/opensheetmusicdisplay/LICENSE');
const licenseTarget = resolve('public/metalofono/vendor/OSMD-LICENSE.txt');
await mkdir(dirname(target), { recursive: true });
await copyFile(source, target);
await copyFile(licenseSource, licenseTarget);
console.log('OpenSheetMusicDisplay 3.0.0 preparado para el PWA.');
