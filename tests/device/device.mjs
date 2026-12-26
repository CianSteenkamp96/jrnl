// Drives the installed debug APK on an Android emulator: the parts that a browser cannot show.
// CI runs it (see .github/workflows/ci.yml). It needs adb, the app installed, and UPDATE_APK.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { _android } from '@playwright/test';

const APP = 'io.github.ciansteenkamp96.jrnl';
const adb = (...args) => execFileSync('adb', args, { maxBuffer: 64e6 });
const shell = (command) => adb('shell', command).toString().trim();
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
mkdirSync('shots', { recursive: true });
const shot = (name) => writeFileSync(`shots/${name}.png`, adb('exec-out', 'screencap', '-p'));

let device;
/** Get hold of the page, once `sign` is on it. */
async function connect(sign) {
  for (let attempt = 1; ; attempt++) {
    await device?.close().catch(() => {});
    try {
      [device] = await _android.devices({ omitDriverInstall: true });
      const page = await (await device.webView({ pkg: APP }, { timeout: 40_000 })).page();
      page.setDefaultTimeout(15_000);
      await page.waitForSelector(sign, { timeout: 15_000 });
      return page;
    } catch (e) {
      if (attempt === 4) throw e;
      console.log(`Connecting again: ${e.message.split('\n')[0]}`);
      await wait(4000);
    }
  }
}
const open = () => shell(`am start -W -n ${APP}/.MainActivity`);
const tap = (page, name) => page.getByRole('button', { name, exact: typeof name === 'string' }).click();
/** Call a plugin as the app does. Gives back what it answers, or { code } when it refuses. */
const plugin = (page, name, method, options = {}) =>
  page.evaluate(
    ([n, m, o]) => window.Capacitor.Plugins[n][m](o).catch((e) => ({ code: e.code ?? e.message })),
    [name, method, options],
  );
const step = (text) => console.log(`ok  ${text}`);

open();
let page = await connect('.empty');
shot('1-empty');

await tap(page, 'New chapter');
await page.getByLabel('Title', { exact: true }).fill('Garden');
await tap(page, 'Create');
await tap(page, 'Write today');
await page.getByLabel('Entry', { exact: true }).fill('Dug up the old path.');
await wait(1000);
shot('2-writing');
await tap(page, 'Done');
await page.locator('.entry').waitFor();
step('an entry can be written');

// ---------- text from another app
shell(`am start -W -n ${APP}/.MainActivity -a android.intent.action.SEND -t text/plain --es android.intent.extra.SUBJECT 'Holiday' --es android.intent.extra.TEXT '2025/01/12 Landed late.
20250113
Walked the old town.'`);
await page.getByRole('heading', { name: 'Import' }).waitFor();
assert.equal(await page.getByLabel('Chapter title', { exact: true }).inputValue(), 'Holiday');
assert.equal(await page.locator('.block').count(), 2);
await wait(800);
shot('3-import');
await tap(page, 'Import 2 entries');
await page.getByRole('heading', { name: 'Holiday' }).waitFor();
step('a shared note becomes a chapter');

// ---------- the Android side answers
const speech = await plugin(page, 'Dictation', 'info');
assert.equal(typeof speech.available, 'boolean');
assert.equal(speech.auto, true);
assert.match(
  (await plugin(page, 'Dictation', 'offline', { language: 'nl-NL' })).state,
  /^(ready|download|busy|no)$/,
);
shell(`pm grant ${APP} android.permission.RECORD_AUDIO`);
const heard = await page.evaluate(async () => {
  const { Dictation } = window.Capacitor.Plugins;
  const seen = [];
  await Dictation.addListener('state', (e) => seen.push(e.listening ? 'listening' : 'stopped'));
  await Dictation.addListener('problem', (e) => seen.push(e.code));
  await Dictation.start({ language: 'en-US', choices: ['en-US'] });
  await new Promise((done) => setTimeout(done, 6000));
  await Dictation.stop();
  await new Promise((done) => setTimeout(done, 4000));
  return seen;
});
console.log('    dictation:', speech, heard.join(', '));
assert.equal(heard.at(-1), 'stopped', 'dictation always ends');
step('dictation starts and stops');

assert.match(
  (await plugin(page, 'DriveAuth', 'authorize', { email: null, interactive: false })).code,
  /^(TAP|FAILED)$/,
);
assert.equal(
  (await plugin(page, 'Updater', 'install', { url: 'https://example.com/other.apk' })).code,
  'URL',
);
assert.equal((await plugin(page, 'Guard', 'available')).fingerprint, false);
assert.equal((await plugin(page, 'Guard', 'check')).code, 'CHANGED');
step('Drive, updates and fingerprint refuse what they should');

// ---------- signing in through the browser, which here goes straight to where a sign-in ends
shell('am set-debug-app --persistent com.android.chrome'); // so that it reads this file
shell(
  'echo "chrome --disable-fre --no-first-run --no-default-browser-check" > /data/local/tmp/chrome-command-line',
);
const back = await page.evaluate(async () => {
  const { Loopback } = window.Capacitor.Plugins;
  const { port } = await Loopback.listen({ state: 's1' });
  const answer = Loopback.open({ url: `http://127.0.0.1:${port}/auth/callback?code=c1&state=s1` });
  const tooLong = new Promise((done) => setTimeout(() => done({ query: 'nothing came back' }), 40_000));
  return (await Promise.race([answer, tooLong])).query;
});
if (back !== 'code=c1&state=s1') shot('failed-browser');
assert.equal(back, 'code=c1&state=s1');
await wait(3000);
shot('5-after-browser');
assert.match(
  shell('dumpsys activity activities | grep -i resumedactivity'),
  new RegExp(`${APP}/`),
  'JRNL is in front again',
);
step('the browser hands its answer to the app, and the app comes back');

// ---------- the lock
const hidden = () =>
  /SECURE/.test(
    shell('dumpsys window windows')
      .split(APP)
      .slice(1)
      .join()
      .match(/ fl=[^\n]*/)?.[0] ?? '',
  );
await tap(page, 'Back');
await tap(page, 'Settings');
await wait(800);
shot('4-settings');
assert.equal(hidden(), false);
await page.getByRole('switch', { name: /App password/ }).click();
await page.getByLabel('New password', { exact: true }).fill('geheim');
await page.getByLabel('Same password again', { exact: true }).fill('geheim');
await tap(page, 'Turn on');
await page.locator('[role=switch][aria-checked=true]').waitFor();
assert.equal(hidden(), true, 'the app is hidden in the list of recent apps');
shell(`am force-stop ${APP}`);
open();
page = await connect('.lock');
assert.equal(hidden(), true, 'also right after a start');
assert.ok(!(await page.content()).includes('Garden'));
await page.getByLabel('Password', { exact: true }).fill('geheim');
await tap(page, 'Unlock');
await page.getByRole('button', { name: /^Garden/ }).waitFor();
step('the lock holds after a restart');

// ---------- Android clears the web view's storage because the phone is full
await tap(page, 'Write today');
await page.getByLabel('Entry', { exact: true }).fill('The last words.');
shell('input keyevent KEYCODE_HOME');
const copies = () => shell(`run-as ${APP} sh -c 'cat files/copy-*.json' 2>&1`);
const began = Date.now();
while (!copies().includes('The last words.') && Date.now() - began < 20_000) await wait(250);
console.log(
  `    the second copy was ready after ${Date.now() - began} ms:`,
  shell(`run-as ${APP} ls -l files`),
);
assert.ok(copies().includes('The last words.') && copies().includes('"hash"'));
shell(`am force-stop ${APP}`);
shell(`run-as ${APP} rm -rf app_webview`);
open();
page = await connect('.lock');
await page.getByLabel('Password', { exact: true }).fill('geheim');
await tap(page, 'Unlock');
await page.getByRole('button', { name: /^Garden/ }).waitFor();
await page.getByRole('button', { name: /^Holiday/ }).waitFor();
step('the journal and the password survive losing the storage of the web view');

// ---------- a newer version over this one
const version = () => shell(`dumpsys package ${APP}`).match(/versionName=(\S+)/)[1];
const before = version();
adb('install', '-r', process.env.UPDATE_APK);
assert.notEqual(version(), before);
open();
page = await connect('.lock');
await page.getByLabel('Password', { exact: true }).fill('geheim');
await tap(page, 'Unlock');
await page.getByRole('button', { name: /^Holiday/ }).click();
assert.equal(await page.locator('.entry').count(), 3);
step(`the journal survives an update from ${before} to ${version()}`);
await device.close();
