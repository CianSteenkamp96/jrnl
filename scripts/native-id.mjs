// Names the Android side of the app: the same name means that newer pages work in an app that is already installed.
// `npm run android:sync` puts the name into the app, and scripts/web-update.sh into the pages for an update.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const LEFT_OUT = /^android\/(app\/src\/(test|debug)\/|(.*\/)?\.gitignore$)/;
const files = execFileSync('git', [
  'ls-files',
  '-co',
  '--exclude-standard',
  'android',
  'capacitor.config.json',
])
  .toString()
  .split('\n')
  .filter((file) => file && !LEFT_OUT.test(file))
  .sort();
const hash = createHash('sha256');
for (const file of files) hash.update(`${file}\0`).update(readFileSync(file)).update('\0');
const { packages } = JSON.parse(readFileSync('package-lock.json', 'utf8'));
for (const [name, { version }] of Object.entries(packages)) {
  if (name.startsWith('node_modules/@capacitor/') && !name.endsWith('/cli'))
    hash.update(`${name}@${version}\0`);
}
const id = hash.digest('hex').slice(0, 12);
mkdirSync('android/app/src/main/assets', { recursive: true });
writeFileSync('android/app/src/main/assets/native-id.txt', `${id}\n`);
console.log(`Android side: ${id}`);
