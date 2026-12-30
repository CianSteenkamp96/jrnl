import type { JurnoChat } from '../../app/jurnoChat';
import { chatSheet } from '../chatSheet';
import { button, h, icon, onHold } from '../dom';
import { bar, timeOf } from '../parts';
import { afterProof } from '../password';
import type { MakeScreen, Ui } from '../ui';
import { askJurno, jurnoScreen } from './jurno';

/** From the first screen: the chats that are there, or a new one when there are none. */
export const openJurno = (ui: Ui) => (ui.services.chats.list.length ? ui.open(chatsScreen) : askJurno(ui));

/** The conversations with Jurno, the newest first. */
export const chatsScreen: MakeScreen = (ui) => {
  const { chats, lock } = ui.services;
  const line = (chat: JurnoChat) => {
    // A chat repeats what is in the chapters that it is about, so it is locked with them.
    const closed = chat.read.some((id) => lock.isClosed(id));
    const strip = button(
      [
        h('span', {}, closed ? 'Locked chat' : chat.title),
        h('small', {}, closed && icon('lock'), chat.busy ? 'Reading…' : timeOf(ui, chat.askedAt)),
      ],
      () => ui.open(jurnoScreen(chat)),
      { class: 'row chat' },
    );
    return onHold(strip, () =>
      closed ? afterProof(ui, 'Locked chat', 'Continue', () => chatSheet(ui, chat)) : chatSheet(ui, chat),
    );
  };
  const { list } = chats;
  return {
    el: h(
      'div',
      { class: 'screen' },
      bar(ui, 'Jurno'),
      h(
        'div',
        { class: 'body' },
        button('New chat', () => askJurno(ui), { class: 'go' }),
        list.map(line),
        list.length === 0 && h('p', { class: 'none' }, 'There are no chats.'),
      ),
    ),
  };
};
