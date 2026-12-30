import type { About } from '../domain/jurno';
import { JurnoChat, type SavedChat, type Surroundings } from './jurnoChat';
import type { Storage } from './ports';

const KEY = 'jurno-chats';

/** All conversations with Jurno. They are kept on this device only. */
export class JurnoChats {
  /** Called when a question was asked or its answer ended, in any of them. */
  changed: () => void = () => {};
  private readonly chats = new Set<JurnoChat>();

  private constructor(
    private readonly storage: Storage,
    private readonly around: Surroundings,
  ) {}

  static async open(storage: Storage, around: Surroundings): Promise<JurnoChats> {
    const all = new JurnoChats(storage, around);
    for (const saved of (await storage.get<SavedChat[]>(KEY)) ?? []) all.add(saved);
    return all;
  }

  private add(saved: SavedChat): JurnoChat {
    const chat = new JurnoChat(this.around, saved, () => {
      if (this.chats.has(chat)) this.save();
      this.changed();
    });
    this.chats.add(chat);
    return chat;
  }
  private save() {
    void this.storage.set(
      KEY,
      this.list.map((c) => c.toSave()),
    );
  }

  /** The ones in which something was asked, the newest first. */
  get list(): JurnoChat[] {
    return [...this.chats].filter((c) => c.title !== null).sort((a, b) => b.askedAt - a.askedAt);
  }
  /** A new one. It is only kept once something is asked. */
  start(about: About): JurnoChat {
    return this.add({
      id: crypto.randomUUID(),
      about,
      messages: [],
      unanswered: null,
      read: [],
      askedAt: this.around.clock.now(),
    });
  }
  remove(chat: JurnoChat) {
    chat.stop();
    this.chats.delete(chat);
    this.save();
    this.changed();
  }
  /** Undo remove(). */
  putBack(chat: JurnoChat) {
    this.chats.add(chat);
    this.save();
    this.changed();
  }

  /** Did Jurno read something of this chapter in a chat that is still there? */
  readIn = (chapterId: string) => this.list.some((c) => c.read.includes(chapterId));
  /** ChatGPT was connected again: that is no problem any more. */
  connected() {
    for (const chat of this.chats) if (chat.problem?.kind === 'signin') chat.problem = null;
  }
  stop() {
    for (const chat of this.chats) chat.stop();
  }
}
