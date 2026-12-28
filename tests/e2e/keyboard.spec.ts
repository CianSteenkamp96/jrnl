import { expect, type Phone, test } from './phone';

const LINE = 27.2; // of the text field of an entry
const lines = (n: number) => Array.from({ length: n }, (_, i) => `line ${i}`).join('\n');

/** The middle of the cursor on the screen, taken from its line; every line is short here. */
const cursorY = (phone: Phone) =>
  phone.page.locator('textarea').evaluate((el: HTMLTextAreaElement, line) => {
    const row = el.value.slice(0, el.selectionStart).split('\n').length - 1;
    return el.getBoundingClientRect().top + 6 + (row + 0.5) * line - el.scrollTop;
  }, LINE);
/** The part of the screen where the text can be read: between the date and the microphone. */
const inSight = async (phone: Phone) => {
  const box = await phone.page.locator('textarea').boundingBox();
  const y = await cursorY(phone);
  return box !== null && y > box.y && y < box.y + box.height;
};

test.beforeEach(async ({ phone, page }) => {
  await phone.newChapter('Garden');
  await phone.tap('Write today');
  await phone.field('Entry').fill(lines(100));
  await page.locator('textarea').evaluate((el: HTMLTextAreaElement) => {
    el.scrollTop = 400;
    el.blur();
  });
});

test('the keyboard does not cover the line that was tapped', async ({ phone, page }) => {
  const box = await page.locator('textarea').boundingBox();
  if (!box) throw new Error('no text');
  await page.mouse.click(box.x + 60, box.y + box.height - 20); // the lowest line
  expect(await inSight(phone)).toBe(true);
  await page.setViewportSize({ width: 412, height: 480 }); // the keyboard slides up
  await expect.poll(() => inSight(phone)).toBe(true);
});

test('also when the web view only says that a part is covered', async ({ phone, page }) => {
  const box = await page.locator('textarea').boundingBox();
  if (!box) throw new Error('no text');
  await page.mouse.click(box.x + 60, box.y + box.height - 20);
  await page.evaluate(() => {
    Object.defineProperty(window.visualViewport, 'height', { value: 480 });
    window.visualViewport?.dispatchEvent(new Event('resize'));
  });
  await expect.poll(() => inSight(phone)).toBe(true);
  const bottom = await page.locator('footer').evaluate((el) => el.getBoundingClientRect().bottom);
  expect(bottom).toBeLessThanOrEqual(480);
});

test('the view does not jump when the cursor is in sight already', async ({ page }) => {
  const box = await page.locator('textarea').boundingBox();
  if (!box) throw new Error('no text');
  await page.mouse.click(box.x + 60, box.y + 40);
  await page.setViewportSize({ width: 412, height: 480 });
  await page.waitForTimeout(200);
  expect(await page.locator('textarea').evaluate((el) => el.scrollTop)).toBe(400);
});

test('a field on a longer page moves above the keyboard as well', async ({ phone, page }) => {
  await phone.tap('Done');
  await phone.tap('Back');
  await phone.tap('Settings');
  await phone.tap(/^Import from ColorNote/);
  const note = page.locator('textarea').first();
  await note.fill(lines(60));
  await note.click({ position: { x: 40, y: 100 } });
  await page.setViewportSize({ width: 412, height: 330 });
  await expect
    .poll(() =>
      note.evaluate((el: HTMLTextAreaElement) => {
        const box = el.getBoundingClientRect();
        return el === document.activeElement && box.top < innerHeight - 30 && box.bottom > 80;
      }),
    )
    .toBe(true);
});
