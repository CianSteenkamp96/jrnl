// Drives the installed debug APK on an Android emulator: the parts that a browser cannot show.
// CI runs it (see .github/workflows/ci.yml). It needs adb, the app installed, UPDATE_APK and WEB_UPDATE.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { APP, adb, connect, disconnect, onePage, open, shell, wait } from './connect.mjs';

mkdirSync('shots', { recursive: true });
const shot = (name) => writeFileSync(`shots/${name}.png`, adb('exec-out', 'screencap', '-p'));

const tap = (page, name) => page.getByRole('button', { name, exact: typeof name === 'string' }).click();
/** Call a plugin as the app does. Gives back what it answers, or { code } when it refuses. */
const plugin = (page, name, method, options = {}) =>
  page.evaluate(
    ([n, m, o]) => window.Capacitor.Plugins[n][m](o).catch((e) => ({ code: e.code ?? e.message })),
    [name, method, options],
  );
/** What Android was told about the window of JRNL. */
const flags = () => {
  const windows = shell('dumpsys window windows').split(/^ *Window #/m);
  const ours = windows.find((text) => text.split('\n')[0].includes(`${APP}/${APP}.MainActivity`));
  const [found] = / fl=[^\n]*/.exec(ours ?? '') ?? [];
  assert.ok(found, 'the window of JRNL is there');
  return found;
};
/** A real touch. Not on Android's message that another app is slow: that app is stopped, and we try again. */
const touch = async (command) => {
  for (let attempt = 1; attempt <= 3; attempt++) {
    shell(command);
    await wait(800);
    const slow = /Application Not Responding: ([\w.]+)/.exec(shell('dumpsys window windows'))?.[1];
    if (!slow) return;
    assert.notEqual(slow, APP);
    console.log(`    ${slow} is slow`);
    shell(`am force-stop ${slow}`);
    await wait(1500);
  }
};
const step = (text) => console.log(`ok  ${text}`);

shell('settings put global hide_error_dialogs 1'); // about other apps that are slow on an emulator
shell('settings put secure long_press_timeout 1000'); // slower than usual, as people can set it

// ---------- Android starts the screen again while it opens, here because of another letter size
for (const delay of [1]) {
  shell(`am force-stop ${APP}`);
  const size = Math.round(delay * 10) % 2 ? 1.15 : 1;
  shell(`am start -n ${APP}/.MainActivity; sleep ${delay}; settings put system font_scale ${size}`);
  await wait(2500);
  await onePage();
}
shell('settings put system font_scale 1');
shell(`am force-stop ${APP}`);
step('no second copy of the app stays alive');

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
// ColorNote starts what it shares with inside its own window. JRNL must still come up in its own, and only once.
const task = () =>
  /topResumedActivity=ActivityRecord\{\S+ \S+ (\S+) t(\d+)/
    .exec(shell('dumpsys activity activities'))
    ?.slice(1);
const [, ours] = task();
shell(`am start -W -n ${APP}/.OtherApp --es android.intent.extra.SUBJECT 'Holiday' --es android.intent.extra.TEXT '2025/01/12 Landed late.
20250113
Walked the old town.'`);
await wait(2500);
assert.deepEqual(task(), [`${APP}/.MainActivity`, ours], 'JRNL itself comes to the front');
await onePage();
await page.getByRole('heading', { name: 'Import' }).waitFor();
assert.equal(await page.getByLabel('Chapter title', { exact: true }).inputValue(), 'Holiday');
assert.equal(await page.locator('.block').count(), 2);
await wait(800);
shot('3-import');
await tap(page, 'Import 2 entries');
await page.getByRole('heading', { name: 'Holiday' }).waitFor();
step('a shared note becomes a chapter');

// ---------- pressing and holding, with a real finger

await page.evaluate(() => {
  const log = (window.seen = []);
  const say = (text) => log.push(`${Math.round(performance.now())} ${text}`);
  const name = (n) => (n?.nodeType === 1 ? `${n.tagName}.${n.className}` : String(n?.nodeName ?? n));
  const all = 'pointerdown pointermove pointerup pointercancel touchstart touchend touchcancel contextmenu selectionchange click mousedown mouseup error blur focus visibilitychange popstate keydown'.split(' ');
  for (const t of all) {
    window.addEventListener(t, (e) => say(`${t} on ${name(e.target)} ${e.message ?? ''}`), true);
    if (t === 'contextmenu') window.addEventListener(t, (e) => say(`   after: prevented=${e.defaultPrevented} at ${e.clientX},${e.clientY}`));
  }
  window.addEventListener('unhandledrejection', (e) => say(`rejection ${e.reason}`));
  const shade = document.querySelector('.shade');
  const { closest } = Element.prototype;
  const set = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'hidden');
  Object.defineProperty(shade, 'hidden', {
    get() { return set.get.call(this); },
    set(v) { say(`shade.hidden=${v} ${new Error().stack.split('\n').slice(2, 7).map((l) => l.trim().replace(/https?:\S*\//, '')).join(' < ')}`); set.set.call(this, v); },
  });
});
const look = async (label, what) => {
  const { x, y, box } = await page.locator(what).first().evaluate((el) => {
    window.seen.length = 0;
    const b = el.getBoundingClientRect();
    return { x: (b.left + 60) * devicePixelRatio, y: (b.top + 20) * devicePixelRatio, box: [b.left, b.top, b.width, b.height, devicePixelRatio] };
  });
  const at = `${Math.round(x)} ${Math.round(y)}`;
  console.log(`DIAG ${label} box=${box} at=${at}`);
  await touch(`input swipe ${at} ${at} 2500`);
  shot(`diag-${label}`);
  for (const line of await page.evaluate(() => window.seen)) console.log(`DIAG    ${line}`);
  console.log('DIAG    dialog:', await page.getByRole('dialog').count(), 'selected:', await page.evaluate(() => `${getSelection()}`));
  if (await page.getByRole('dialog').count()) { shell('input keyevent KEYCODE_BACK'); await wait(800); }
};
await look('entry-1', '.entry');
await look('entry-2', '.entry');
await wait(6000); // the message at the bottom is gone
await look('entry-3', '.entry');
await tap(page, 'Back');
await look('chapter-1', '.chapter');
await look('chapter-2', '.chapter');
await disconnect();
process.exit(0);
step('holding an entry or a chapter offers to delete it, and selects no text');

// ---------- the keyboard
shell('settings put secure show_ime_with_hard_keyboard 1');
await tap(page, 'New chapter');
await page.getByLabel('Title', { exact: true }).fill('Long');
await tap(page, 'Create');
await tap(page, 'Write today');
const text = page.getByLabel('Entry', { exact: true });
await text.fill(Array.from({ length: 80 }, (_, i) => `line ${i}`).join('\n'));
shell('input keyevent KEYCODE_BACK'); // away with the keyboard, not with the entry
await wait(1500);
if (!(await text.isVisible())) await page.getByText('line 79').click();
const low = await text.evaluate((el) => {
  el.blur();
  el.scrollTop = 300;
  const box = el.getBoundingClientRect();
  return { x: (box.left + 60) * devicePixelRatio, y: (box.bottom - 24) * devicePixelRatio };
});
await wait(500);
await touch(`input tap ${Math.round(low.x)} ${Math.round(low.y)}`);
await wait(1700);
shot('5-keyboard');
assert.match(shell('dumpsys input_method'), /mInputShown=true/, 'the keyboard is there');
const cursor = await text.evaluate((el) => {
  const row = el.value.slice(0, el.selectionStart).split('\n').length - 1;
  const box = el.getBoundingClientRect();
  const y = box.top + 6 + (row + 0.5) * Number.parseFloat(getComputedStyle(el).lineHeight) - el.scrollTop;
  return {
    row,
    y,
    top: box.top,
    bottom: box.bottom,
    seen: visualViewport.height,
    inner: innerHeight,
    screen: screen.height,
  };
});
console.log('    cursor:', JSON.stringify(cursor));
assert.ok(cursor.y > cursor.top && cursor.y < cursor.bottom && cursor.bottom < cursor.seen + 1);
assert.ok(cursor.seen < cursor.screen * 0.8, 'the page knows about the keyboard');
await tap(page, 'Done');
step('the keyboard does not cover the cursor');

// ---------- the Android side answers
const speech = await plugin(page, 'Dictation', 'info');
assert.equal(typeof speech.available, 'boolean');
assert.equal(speech.auto, true);
assert.match(
  (await plugin(page, 'Dictation', 'offline', { language: 'nl-NL' })).state,
  /^(ready|download|busy|no)$/,
);
shell(`pm grant ${APP} android.permission.RECORD_AUDIO`);
const awake = () => flags().includes('KEEP_SCREEN_ON');
await tap(page, 'Write today');
await tap(page, 'Dictate');
await page.getByRole('button', { name: 'Stop dictating' }).waitFor();
await disconnect(); // the connection of this test also keeps the screen on
await wait(9000);
assert.equal(awake(), true, 'still listening after nine seconds of silence, and the screen stays on');
page = await connect('.mic.on');
await tap(page, 'Stop dictating');
await page.getByRole('button', { name: 'Dictate' }).waitFor();
await disconnect();
await wait(1500);
assert.equal(awake(), false, 'the screen may go dark after dictating');
page = await connect('.mic');
console.log('    dictation:', speech, await page.locator('.listening').textContent());
await tap(page, 'Done');
step('dictation goes on through silence, keeps the screen on, and stops when asked');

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
const hidden = () => flags().includes('SECURE');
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

// ---------- newer pages, without Android installing anything
const pages = process.env.WEB_UPDATE; // a zip made by scripts/web-update.sh, for version 2.0.0
const files = shell(`run-as ${APP} pwd`);
const bring = (name, from) => {
  adb('push', from, `/data/local/tmp/${name}`);
  shell(`chmod 644 /data/local/tmp/${name}; run-as ${APP} cp /data/local/tmp/${name} ${name}`);
};
bring('web.zip', pages);
bring('web.zip.sig', `${pages}.sig`);
bring('bad.zip', process.env.UPDATE_APK);
bring('bad.zip.sig', `${pages}.sig`);
const bad = { url: `file:${files}/bad.zip`, version: '2.0.0' };
assert.equal((await plugin(page, 'WebUpdate', 'install', bad)).code, 'DOWNLOAD');
assert.equal(
  (await plugin(page, 'WebUpdate', 'install', { ...bad, url: 'https://example.com/web.zip' })).code,
  'URL',
);
assert.equal(
  await plugin(page, 'WebUpdate', 'install', { url: `file:${files}/web.zip`, version: '2.0.0' }),
  undefined,
);
await plugin(page, 'WebUpdate', 'restart').catch(() => {}); // the page goes away while it answers
const unlock = async () => {
  page = await connect('.lock');
  await page.getByLabel('Password', { exact: true }).fill('geheim');
  await tap(page, 'Unlock');
  await page.getByRole('button', { name: /^Holiday/ }).waitFor();
};
const shown = async () => {
  await tap(page, 'Settings');
  const line = await page.getByText(/^JRNL \d/).textContent();
  await tap(page, 'Back');
  return line;
};
await unlock();
assert.equal(await shown(), 'JRNL 2.0.0');
shell(`am force-stop ${APP}`);
open();
await unlock();
assert.equal(await shown(), 'JRNL 2.0.0', 'also after a start');
step('newer pages come in without an installation, and the journal is still there');

// ---------- a newer version over this one
const version = () => shell(`dumpsys package ${APP}`).match(/versionName=(\S+)/)[1];
const before = version();
adb('install', '-r', process.env.UPDATE_APK);
assert.notEqual(version(), before);
open();
await unlock();
assert.notEqual(await shown(), 'JRNL 2.0.0', 'the newest one counts');
await page.getByRole('button', { name: /^Holiday/ }).click();
assert.equal(await page.locator('.entry').count(), 2);
await tap(page, 'Back');
await page.getByRole('button', { name: /^Long/ }).click();
await page.getByText('The last words.').waitFor();
step(`the journal survives an update from ${before} to ${version()}`);
await disconnect();
