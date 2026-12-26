// Gets hold of the app on the emulator.
import { execFileSync } from 'node:child_process';
import { _android } from '@playwright/test';

export const APP = 'io.github.ciansteenkamp96.jrnl';
export const adb = (...args) => execFileSync('adb', args, { maxBuffer: 64e6 });
export const shell = (command) => adb('shell', command).toString().trim();
export const open = () => shell(`am start -W -n ${APP}/.MainActivity`);
export const wait = (ms) => new Promise((done) => setTimeout(done, ms));

/** How many pages the app has alive, seen or unseen. 0 when it is not running. */
async function countPages() {
  const pid = shell(`pidof ${APP} || true`);
  if (!pid) return 0;
  const socket = `localabstract:webview_devtools_remote_${pid}`;
  const port = adb('forward', 'tcp:0', socket).toString().trim();
  try {
    const res = await fetch(`http://127.0.0.1:${port}/json`, { signal: AbortSignal.timeout(5000) });
    return (await res.json()).length;
  } catch {
    return 0; // still starting
  } finally {
    adb('forward', '--remove', `tcp:${port}`);
  }
}

/** Android may start the screen a second time while it opens. The page of the first time must be gone then. */
export async function onePage() {
  let count = 0;
  for (const end = Date.now() + 20_000; Date.now() < end; await wait(500)) {
    count = await countPages();
    if (count === 1) return;
  }
  throw new Error(`The app has ${count} pages alive, and that should be 1`);
}

let device;
export const disconnect = () => device?.close().catch(() => {});
/** Get hold of the page, once `sign` is on it. */
export async function connect(sign) {
  for (let attempt = 1; ; attempt++) {
    await disconnect();
    await onePage();
    try {
      [device] = await _android.devices({ omitDriverInstall: true });
      const page = await (await device.webView({ pkg: APP }, { timeout: 40_000 })).page();
      page.setDefaultTimeout(15_000);
      await page.waitForSelector(sign, { timeout: 15_000 });
      return page;
    } catch (e) {
      if (attempt === 4) throw e;
      console.log(`Connecting again: ${e.message.split('\n')[0]}`);
      await wait(2000);
    }
  }
}
