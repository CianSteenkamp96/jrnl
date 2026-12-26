# 5. Android's own speech recognition

**Decision:** Dictation uses Android's `SpeechRecognizer`: on the phone when it has the language, through Google otherwise.

**Why:** It is free and needs no key, and Google covers Afrikaans, which few offline recognisers do. A paid service would mean an account and sending every recording to a company of our choice.

**Consequence:** Quality depends on the phone. Auto needs Android 14 and is a best effort, since Afrikaans and Dutch are close.
