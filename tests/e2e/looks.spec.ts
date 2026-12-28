// Pictures of the main screens, to look at; nothing is compared. Run with: SHOTS=1 npx playwright test looks
import { test } from './phone';

test.skip(!process.env.SHOTS, 'only when asked');
for (const colorScheme of ['light', 'dark'] as const) {
  test(`screens in ${colorScheme}`, async ({ phone, page }) => {
    await page.emulateMedia({ colorScheme });
    const shot = (name: string) => page.screenshot({ path: `shots/${colorScheme}-${name}.png` });
    await shot('0-empty');
    for (const [title, color] of [
      ['Garden', 'Green'],
      ['Running', 'Orange'],
      ['Moving house', 'Blue'],
    ] as const) {
      await phone.newChapter(title, color);
      await phone.write('The bookshelf is up. It finally feels like ours.');
      await phone.write('Later we walked past the old place. The lights were on already.');
      await shot('2-chapter');
      await phone.tap('Back');
      await page.clock.fastForward(1000);
    }
    await shot('1-home');
    await phone.tap('Write today');
    await phone.tap('Dictate');
    await phone.emit('Dictation', 'state', { listening: true, online: true });
    await phone.emit('Dictation', 'words', { text: 'vanoggend was dit koud', final: false });
    await shot('3-entry');
    await phone.tap('Back');
    await phone.tap('Name and colour');
    await shot('4-colour');
    await phone.tap('Cancel').catch(() => phone.emit('App', 'backButton'));
    await phone.tap('Delete chapter');
    await shot('4-delete');
    await phone.tap('Cancel');
    await phone.tap('Back');
    await phone.hold(/^Garden/);
    await shot('4-hold');
    await phone.emit('App', 'backButton');
    await phone.tap('Settings');
    await shot('5-settings');
    await phone.tap(/^Import/);
    await phone
      .field('Note')
      .fill(
        'Holiday\n\nPacking list\n2025/01/12\nLanded late, straight to bed.\n20261326\nWalked the old town.',
      );
    await shot('6-import');
  });
}
