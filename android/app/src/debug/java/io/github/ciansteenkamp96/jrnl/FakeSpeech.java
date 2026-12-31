package io.github.ciansteenkamp96.jrnl;

import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.RemoteException;
import android.speech.RecognitionService;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import androidx.annotation.RequiresApi;
import java.util.ArrayList;
import java.util.List;

/**
 * Only for tests: a recogniser that hears what it is told to, a different kind for each language.
 *
 * English goes on through pauses. Dutch ends at each pause, once without words. Afrikaans refuses to go on through pauses.
 */
@RequiresApi(Build.VERSION_CODES.TIRAMISU)
public class FakeSpeech extends RecognitionService {

    private static final long START_MS = 3_000;
    private static int dutchTurns;

    private interface Saying {
        void run() throws RemoteException;
    }

    private boolean english;
    private final Handler main = new Handler(Looper.getMainLooper());

    @Override
    protected void onStartListening(Intent request, Callback to) {
        main.removeCallbacksAndMessages(null);
        String language = String.valueOf(request.getStringExtra(RecognizerIntent.EXTRA_LANGUAGE));
        boolean goOn = request.hasExtra(RecognizerIntent.EXTRA_SEGMENTED_SESSION);
        english = language.startsWith("en");
        if (english) {
            later(START_MS, () -> to.readyForSpeech(new Bundle()));
            later(START_MS + 1_000, () -> to.partialResults(words(goOn ? "we walked" : "it was not asked to go on")));
            later(START_MS + 1_500, () -> to.segmentResults(words("We walked to the beach.")));
            later(START_MS + 4_000, () -> to.partialResults(words("then we had")));
        } else if (language.startsWith("af")) {
            if (goOn) later(100, () -> to.error(SpeechRecognizer.ERROR_CLIENT));
            else {
                later(100, () -> to.readyForSpeech(new Bundle()));
                later(500, () -> to.partialResults(words("dit werk")));
            }
        } else {
            boolean first = dutchTurns++ == 0;
            later(100, () -> to.readyForSpeech(new Bundle()));
            later(500, () -> to.partialResults(words(first ? "de zon scheen" : "daarna regende het")));
            if (first) later(700, () -> to.results(words("")));
        }
    }

    /** The last words come after this. */
    @Override
    protected void onStopListening(Callback to) {
        main.removeCallbacksAndMessages(null);
        if (!english) {
            later(100, () -> to.error(SpeechRecognizer.ERROR_NO_MATCH));
            return;
        }
        later(300, () -> to.segmentResults(words("Then we had coffee.")));
        later(600, () -> to.endOfSegmentedSession());
    }

    @Override
    protected void onCancel(Callback to) {
        main.removeCallbacksAndMessages(null);
    }

    private void later(long wait, Saying say) {
        main.postDelayed(
            () -> {
                try {
                    say.run();
                } catch (RemoteException e) {
                    throw new IllegalStateException(e);
                }
            },
            wait
        );
    }

    private static Bundle words(String text) {
        Bundle result = new Bundle();
        result.putStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION, new ArrayList<>(List.of(text)));
        return result;
    }
}
