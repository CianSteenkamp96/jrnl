package io.github.ciansteenkamp96.jrnl;

import android.Manifest;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.speech.RecognitionListener;
import android.speech.RecognitionSupport;
import android.speech.RecognitionSupportCallback;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.view.Window;
import android.view.WindowManager;
import androidx.annotation.NonNull;
import androidx.annotation.RequiresApi;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Consumer;
import org.json.JSONException;

/**
 * Turns speech into text with Android's own recogniser, on the phone itself where it can.
 *
 * Asks Android to go on through pauses. Where it stops anyway, this class starts it again, until the person taps stop or
 * has said nothing for three minutes. Sends "words" { text, final }, "state" { listening, online, ready } and "problem"
 * { code, detail }.
 * Everything runs on the main thread, as Android wants.
 */
@CapacitorPlugin(
    name = "Dictation",
    permissions = @Permission(alias = Dictation.MICROPHONE, strings = { Manifest.permission.RECORD_AUDIO })
)
public class Dictation extends Plugin {

    static final String MICROPHONE = "microphone";
    private static final long SILENCE_MS = 180_000;
    private static final long LAST_WORDS_MS = 2_500;
    private static final int PAUSE_MS = 1_500;
    /** The same when it can give words in between. Starting again takes a moment in which nothing is heard, so do it less. */
    private static final int LONG_PAUSE_MS = 10_000;
    /** Listening this long without an error means that it works, also when nothing was said. */
    private static final long WORKS_MS = 3_000;

    private final Handler main = new Handler(Looper.getMainLooper());
    private Session session;
    /** What the phone said about a language, so that dictation does not have to wait for it each time. */
    private final Map<String, String> offline = new HashMap<>();
    /** For each recogniser and language. */
    private final Map<String, LongListening> longListening = new HashMap<>();

    // ---------- called from the page

    /** auto: this Android can find out by itself which language is spoken. */
    @PluginMethod
    public void info(PluginCall call) {
        boolean available = SpeechRecognizer.isRecognitionAvailable(getContext()) || hasOnDevice();
        call.resolve(new JSObject().put("available", available).put("auto", Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE));
    }

    /** { language, choices }: a tag such as nl-NL, or "auto" to choose between the choices. */
    @PluginMethod
    public void start(PluginCall call) {
        if (getPermissionState(MICROPHONE) == PermissionState.GRANTED) begin(call);
        else requestPermissionForAlias(MICROPHONE, call, "asked");
    }

    @PermissionCallback
    private void asked(PluginCall call) {
        if (getPermissionState(MICROPHONE) == PermissionState.GRANTED) {
            begin(call);
            return;
        }
        problem("PERMISSION", 0);
        call.resolve();
    }

    private void begin(PluginCall call) {
        String language = call.getString("language", "en-GB");
        List<String> choices;
        try {
            choices = call.getArray("choices", new JSArray()).toList();
        } catch (JSONException e) {
            choices = new ArrayList<>();
        }
        ArrayList<String> tags = new ArrayList<>(choices);
        main.post(() -> {
            if (session != null) session.end(false); // going on in another language
            Session next = new Session(language, tags);
            session = next;
            next.tell(false);
            String known = offline.get(language);
            if (known != null) next.open("ready".equals(known));
            else offlineState(language, (state) -> next.open("ready".equals(state)));
            call.resolve();
        });
    }

    @PluginMethod
    public void stop(PluginCall call) {
        main.post(() -> {
            if (session != null) session.stop();
            call.resolve();
        });
    }

    /** Not on pause: the question whether JRNL may use the microphone also pauses the app. */
    @Override
    protected void handleOnStop() {
        if (session != null) session.end(true);
    }

    /** { language } to { state }: ready, download, busy or no. */
    @PluginMethod
    public void offline(PluginCall call) {
        main.post(() -> offlineState(call.getString("language", ""), (state) -> call.resolve(new JSObject().put("state", state))));
    }

    @PluginMethod
    public void download(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU || !hasOnDevice()) {
            call.reject("This phone cannot download languages for JRNL.");
            return;
        }
        main.post(() -> {
            SpeechRecognizer recogniser = SpeechRecognizer.createOnDeviceSpeechRecognizer(getContext());
            String language = call.getString("language", "");
            offline.remove(language);
            recogniser.triggerModelDownload(request(language, List.of(), false));
            main.postDelayed(recogniser::destroy, 5_000);
            call.resolve();
        });
    }

    // ---------- helpers

    /** `detail`: Android's own number of the error, or 0. */
    private void problem(String code, int detail) {
        notifyListeners("problem", new JSObject().put("code", code).put("detail", detail));
    }

    /** Speaking is not touching: without this the screen goes dark in the middle of a story, and Android stops the app. */
    private void keepScreenOn(boolean on) {
        Window window = getActivity().getWindow();
        if (on) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }

    private boolean hasOnDevice() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && SpeechRecognizer.isOnDeviceRecognitionAvailable(getContext());
    }

    private void offlineState(String language, Consumer<String> answer) {
        // Before Android 13 there is no way to know, and Auto needs all languages, so those go through Google.
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU || !hasOnDevice() || "auto".equals(language)) answer.accept("no");
        else askSupport(language, answer);
    }

    @RequiresApi(Build.VERSION_CODES.TIRAMISU)
    private void askSupport(String language, Consumer<String> answer) {
        SpeechRecognizer recogniser = SpeechRecognizer.createOnDeviceSpeechRecognizer(getContext());
        boolean[] done = { false };
        Consumer<String> once = (state) -> {
            if (done[0]) return;
            done[0] = true;
            recogniser.destroy();
            answer.accept(state);
        };
        recogniser.checkRecognitionSupport(
            request(language, List.of(), false),
            main::post,
            new RecognitionSupportCallback() {
                @Override
                public void onSupportResult(@NonNull RecognitionSupport support) {
                    String state = "no";
                    if (has(support.getInstalledOnDeviceLanguages(), language)) state = "ready";
                    else if (has(support.getPendingOnDeviceLanguages(), language)) state = "busy";
                    else if (has(support.getSupportedOnDeviceLanguages(), language)) state = "download";
                    if ("ready".equals(state) || "no".equals(state)) offline.put(language, state);
                    else offline.remove(language); // that can change any moment
                    once.accept(state);
                }

                @Override
                public void onError(int error) {
                    once.accept("no");
                }
            }
        );
        main.postDelayed(() -> once.accept("no"), 3_000); // some phones never answer
    }

    private static boolean isSilence(int error) {
        return error == SpeechRecognizer.ERROR_NO_MATCH || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT;
    }

    /** Errors that say nothing about what was asked of the recogniser. */
    private static boolean isPassing(int error) {
        return switch (error) {
            case SpeechRecognizer.ERROR_NETWORK,
                SpeechRecognizer.ERROR_NETWORK_TIMEOUT,
                SpeechRecognizer.ERROR_AUDIO,
                SpeechRecognizer.ERROR_RECOGNIZER_BUSY,
                SpeechRecognizer.ERROR_TOO_MANY_REQUESTS -> true;
            default -> isSilence(error);
        };
    }

    private static String reason(int error) {
        return switch (error) {
            case SpeechRecognizer.ERROR_NETWORK, SpeechRecognizer.ERROR_NETWORK_TIMEOUT -> "OFFLINE";
            case SpeechRecognizer.ERROR_AUDIO, SpeechRecognizer.ERROR_RECOGNIZER_BUSY -> "BUSY";
            default -> "FAILED";
        };
    }

    private static boolean has(List<String> tags, String language) {
        for (String tag : tags) if (tag.replace('_', '-').equalsIgnoreCase(language)) return true;
        return false;
    }

    private static Intent request(String language, List<String> choices, boolean goOn) {
        boolean auto = "auto".equals(language);
        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE, auto && !choices.isEmpty() ? choices.get(0) : language)
            .putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, goOn ? LONG_PAUSE_MS : PAUSE_MS);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            // Punctuation and capitals.
            intent.putExtra(RecognizerIntent.EXTRA_ENABLE_FORMATTING, RecognizerIntent.FORMATTING_OPTIMIZE_QUALITY);
            // Gives each sentence when it is ready, and goes on until it has been quiet for as long as is set above.
            if (goOn) intent.putExtra(
                RecognizerIntent.EXTRA_SEGMENTED_SESSION,
                RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS
            );
        }
        if (auto && Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            ArrayList<String> tags = new ArrayList<>(choices);
            intent
                .putExtra(RecognizerIntent.EXTRA_ENABLE_LANGUAGE_DETECTION, true)
                .putStringArrayListExtra(RecognizerIntent.EXTRA_LANGUAGE_DETECTION_ALLOWED_LANGUAGES, tags)
                .putExtra(RecognizerIntent.EXTRA_ENABLE_LANGUAGE_SWITCH, RecognizerIntent.LANGUAGE_SWITCH_BALANCED)
                .putStringArrayListExtra(RecognizerIntent.EXTRA_LANGUAGE_SWITCH_ALLOWED_LANGUAGES, tags);
        }
        return intent;
    }

    // ---------- one time listening, from the tap on the microphone until stop

    private class Session {

        private final String language;
        private final List<String> choices;
        private SpeechRecognizer recogniser;
        private Turn turn;
        private boolean onDevice;
        private boolean ready;
        private boolean stopping;
        private boolean ended;
        private final Patience patience = new Patience();
        private long lastWords = SystemClock.elapsedRealtime();

        Session(String language, List<String> choices) {
            this.language = language;
            this.choices = choices;
            main.postDelayed(this::checkSilence, SILENCE_MS);
        }

        /** Whether it listens, and whether words are really heard already. */
        void tell(boolean isReady) {
            ready = isReady;
            notifyListeners("state", new JSObject().put("listening", true).put("online", !onDevice).put("ready", ready));
        }

        void open(boolean useOnDevice) {
            if (ended) return;
            if (!useOnDevice && !SpeechRecognizer.isRecognitionAvailable(getContext())) {
                fail("LANGUAGE", 0);
                return;
            }
            keepScreenOn(true);
            onDevice = useOnDevice;
            if (ready) tell(false); // the other recogniser still has to start
            listen();
        }

        /** A new recogniser each time: using one again fails on some phones. */
        private void listen() {
            close();
            recogniser = onDevice && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
                ? SpeechRecognizer.createOnDeviceSpeechRecognizer(getContext())
                : SpeechRecognizer.createSpeechRecognizer(getContext());
            LongListening goOn = longListening.computeIfAbsent(onDevice + language, (key) -> new LongListening());
            boolean asked = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && goOn.wanted();
            turn = new Turn(this, asked ? goOn : null);
            recogniser.setRecognitionListener(turn);
            recogniser.startListening(request(language, choices, asked));
        }

        private void close() {
            if (turn != null) turn.over = true;
            if (recogniser != null) recogniser.destroy();
        }

        private void again() {
            if (ended) return;
            if (stopping) end(true);
            else listen();
        }

        private void checkSilence() {
            if (ended) return;
            long left = lastWords + SILENCE_MS - SystemClock.elapsedRealtime();
            if (left > 0) main.postDelayed(this::checkSilence, left);
            else fail("SILENCE", 0);
        }

        /** Stop listening, but wait for the last words. */
        void stop() {
            if (stopping || ended) return;
            stopping = true;
            if (recogniser == null) {
                end(true);
                return;
            }
            recogniser.stopListening();
            main.postDelayed(() -> end(true), LAST_WORDS_MS);
        }

        void end(boolean tell) {
            if (ended) return;
            ended = true;
            close();
            if (session == this) {
                session = null;
                keepScreenOn(false);
            }
            if (tell) notifyListeners("state", new JSObject().put("listening", false).put("online", false).put("ready", false));
        }

        private void fail(String code, int detail) {
            problem(code, detail);
            end(true);
        }

        private void isReady() {
            if (!ready) tell(true);
        }

        private void words(String text, boolean last) {
            if (!text.isEmpty()) {
                isReady();
                lastWords = SystemClock.elapsedRealtime();
                patience.good();
            }
            // A last phrase without words also matters: the page then keeps what it has, and the next words are new ones.
            if (last || !text.isEmpty()) notifyListeners("words", new JSObject().put("text", text).put("final", last));
        }

        /** `listened`: for how many milliseconds, or -1 when it did not even start. */
        private void wrong(int error, long listened) {
            if (stopping) {
                end(true);
                return;
            }
            switch (error) {
                case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> fail("PERMISSION", error);
                case SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED, SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE -> {
                    offline.remove(language);
                    if (onDevice) open(false); // Google may know it
                    else fail("LANGUAGE", error);
                }
                default -> {
                    // Nothing said, a bad connection, busy, disconnected: that often passes.
                    boolean quiet = listened >= 0 && isSilence(error);
                    if (quiet || listened > WORKS_MS) patience.good();
                    long wait = patience.bad(SystemClock.elapsedRealtime());
                    if (wait != Patience.GIVE_UP) {
                        if (ready && !quiet) tell(false);
                        main.postDelayed(this::again, quiet ? 0 : wait);
                    } else if (onDevice && SpeechRecognizer.isRecognitionAvailable(getContext())) {
                        patience.good();
                        open(false); // Google may do better
                    } else fail(reason(error), error);
                }
            }
        }
    }

    /** What one recogniser says, until it is done. After that it is not listened to any more. */
    private static class Turn implements RecognitionListener {

        private final Session session;
        /** Null when it was not asked to go on through pauses. */
        private final LongListening goOn;
        private long since = -1;
        private boolean spoke;
        boolean over;

        Turn(Session session, LongListening goOn) {
            this.session = session;
            this.goOn = goOn;
        }

        private void words(Bundle results, boolean last) {
            if (over) return;
            ArrayList<String> found = results == null ? null : results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
            String text = found == null || found.isEmpty() || found.get(0) == null ? "" : found.get(0);
            if (goOn != null && !text.isEmpty()) goOn.heard();
            session.words(text, last);
        }

        private void done() {
            if (over) return;
            over = true;
            session.again();
        }

        @Override
        public void onReadyForSpeech(Bundle params) {
            if (over) return;
            since = SystemClock.elapsedRealtime();
            session.isReady();
        }

        @Override
        public void onPartialResults(Bundle results) {
            words(results, false);
        }

        /** A sentence is ready, and it goes on listening. */
        @Override
        public void onSegmentResults(@NonNull Bundle results) {
            words(results, true);
        }

        @Override
        public void onEndOfSegmentedSession() {
            words(null, true);
            done();
        }

        @Override
        public void onResults(Bundle results) {
            words(results, true);
            done();
        }

        @Override
        public void onError(int error) {
            if (over) return;
            words(null, true); // what was heard so far stays
            over = true;
            // Somebody spoke and it understood nothing: that can also be how it refuses.
            if (goOn != null) goOn.failed(isPassing(error) && !(spoke && isSilence(error)));
            session.wrong(error, since < 0 ? -1 : SystemClock.elapsedRealtime() - since);
        }

        @Override
        public void onBeginningOfSpeech() {
            spoke = true;
        }

        @Override
        public void onRmsChanged(float volume) {}

        @Override
        public void onBufferReceived(byte[] buffer) {}

        @Override
        public void onEndOfSpeech() {}

        @Override
        public void onEvent(int type, Bundle params) {}
    }
}
