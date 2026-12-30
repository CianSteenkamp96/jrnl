import type { JurnoChat } from '../../app/jurnoChat';
import { button, h, icon, onHold } from '../dom';
import { bar, confirmSheet, timeOf } from '../parts';
import { afterProof } from '../password';
import type { MakeScreen, Ui } from '../ui';
import { askJurno, jurnoScreen } from './jurno';

export const deleteChat = (ui: Ui, chat: JurnoChat, then = () => {}) =>
  confirmSheet(ui, 'Delete chat', `“${chat.title}”`, () => {
    then();
    ui.services.chats.remove(chat);
    ui.toast('The chat is deleted.', { label: 'Undo', run: () => ui.services.chats.putBack(chat) });
  });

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
      closed ? afterProof(ui, 'Locked chat', 'Continue', () => deleteChat(ui, chat)) : deleteChat(ui, chat),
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
