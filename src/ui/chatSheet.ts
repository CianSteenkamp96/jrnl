import type { JurnoChat } from '../app/jurnoChat';
import { button, h } from './dom';
import { confirmSheet } from './parts';
import type { Ui } from './ui';

function remove(ui: Ui, chat: JurnoChat, leave: () => void) {
  leave();
  ui.services.chats.remove(chat);
  ui.toast('The chat is deleted.', { label: 'Undo', run: () => ui.services.chats.putBack(chat) });
}

/** Asks first. `leave` is called before the chat goes away. */
export const deleteChat = (ui: Ui, chat: JurnoChat, leave = () => {}) =>
  confirmSheet(ui, 'Delete chat', `“${chat.title}”`, () => remove(ui, chat, leave));

/** The sheet to change the title of a chat, or to delete it. */
export function chatSheet(ui: Ui, chat: JurnoChat, leave = () => {}) {
  const title = h('input', {
    class: 'field',
    'aria-label': 'Title',
    placeholder: 'Title',
    value: chat.title ?? '',
    autocomplete: 'off',
  });
  const shown = title.value; // on one line, also when the question was not
  const save = (e: Event) => {
    e.preventDefault();
    ui.closeSheet();
    if (title.value !== shown) chat.rename(title.value);
  };
  ui.sheet(
    'Chat',
    h(
      'form',
      { on: { submit: save } },
      title,
      h(
        'div',
        { class: 'ends stay' },
        button('Delete chat', () => {
          ui.closeSheet();
          remove(ui, chat, leave);
        }),
        h('button', { class: 'go' }, 'Save'),
      ),
    ),
  );
}
