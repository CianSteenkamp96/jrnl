# 10. ChatGPT corrects what was dictated, as text

**Decision:** When dictation in an entry stops, ChatGPT can correct the text: full stops, capitals, words that were clearly heard wrongly. It is off until the person turns it on, and never used in locked chapters.

**Why:** Android's recogniser gives no full stops in Auto and hears some words wrongly. OpenAI's own speech recognition is better, but the ChatGPT plan does not cover it for other apps ("Audio/video input, the Files upload API, and the transcription API are not supported by this flow", [preview limitations](https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations)). It would need an API key and a second bill, which was not wanted. Text is covered.

**How words stay safe:** The spoken words are in the entry before anything is sent, and stay when there is no answer. The app refuses an answer that is not nearly the same words, and one tap undoes a correction.

**Consequence:** It cannot bring back words that the phone did not hear, and a wrong correction of a word or two gets through. It uses some of the same allowance as Jurno.
