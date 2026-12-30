# 7. Jurno runs on the person's own ChatGPT plan

**Decision:** Jurno uses OpenAI's "Sign in with ChatGPT" for open-source apps. Questions count towards the ChatGPT Plus or Pro plan of the person. There is no key and no server of ours.

**Why:** The person already pays for ChatGPT. A model on the phone would be slow and weak in Afrikaans, and an API key would mean a second bill.

**How:**

- The sign-in ends at an address on the phone itself (`http://127.0.0.1:…/auth/callback`), because OpenAI documents only that for apps without a fixed registration. `Loopback.java` waits there and turns away anything without the right `state`.
- The answer arrives while the browser still covers JRNL, and Android 15 refuses the network to an app that is covered for a while. On an emulator the first request failed then, and worked as soon as JRNL was back. So JRNL asks for its tokens only when Android says that the app is on the screen, and tries for a while. `document.hidden` does not help: it stays false behind the browser.
- On a real phone the sign-in worked, but the page got no answer about the models: "no connection", which is also what a page gets when a server does not let web pages read its answer. With a made-up token OpenAI does let it, so this could not be repeated without an account. When Android asked instead (1.4.2), questions went through. So Android asks everything after the sign-in, with a plugin of our own (`Stream.java`): Capacitor's `CapacitorHttp` gives an answer only when it is complete, and people want to see it word by word.
- Each question sends the chosen entries along, up to 300,000 characters, newest first. OpenAI is asked not to store them (`store: false`).
- Every entry has a number, and Jurno has to name it. The app turns the number into a link to the entry, so an answer can be checked.
- Chats and the connection stay on this phone: not in Drive, not in an export. Whether chats should be backed up is [issue 26](https://github.com/CianSteenkamp96/jrnl/issues/26). A chat keeps the questions, the answers and which entries an answer names, but no copy of the entries. It repeats what is in the chapters it read, so it is locked when one of them is.
- OpenAI is asked to think little (`reasoning: low`). Looking things up in entries needs no more, and thinking is a good part of the wait.
- The screen draws an answer at most four times a second. Until 1.4.2 it did so for every word. An answer that came in one piece then froze the app: 93 seconds for 1,500 words in a browser slowed down to about the speed of a phone.

**Consequence:** It depends on a service that OpenAI calls a preview, and whose documentation does not mention Android. `ChatModel` in `ports.ts` is the only thing that the rest of the app knows, so another model can take its place.
