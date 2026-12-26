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
import java.util.List;
import java.util.function.Consumer;
import org.json.JSONException;

/**
 * Turns speech into text with Android's own recogniser, on the phone itself where it can.
 *
 * Android stops listening after every pause. This class starts it again until the person taps stop, or has said
 * nothing for a minute. Sends "words" { text, final }, "state" { listening, online } and "problem" { code }.
 * Everything runs on the main thread, as Android wants.
 */
@CapacitorPlugin(
    name = "Dictation",
    permissions = @Permission(alias = Dictation.MICROPHONE, strings = { Manifest.permission.RECORD_AUDIO })
)
public class Dictation extends Plugin {

    static final String MICROPHONE = "microphone";
    private static final long SILENCE_MS = 60_000;
    private static final long LAST_WORDS_MS = 2_500;
    private static final int PAUSE_MS = 1_500;
    private static final int MOST_RETRIES = 3;

    private final Handler main = new Handler(Looper.getMainLooper());
    private Session session;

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
        problem("PERMISSION");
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
            offlineState(language, (state) -> next.open("ready".equals(state)));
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
            recogniser.triggerModelDownload(request(call.getString("language", ""), List.of()));
            main.postDelayed(recogniser::destroy, 5_000);
            call.resolve();
        });
    }

    // ---------- helpers

    private void problem(String code) {
        notifyListeners("problem", new JSObject().put("code", code));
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
            request(language, List.of()),
            main::post,
            new RecognitionSupportCallback() {
                @Override
                public void onSupportResult(@NonNull RecognitionSupport support) {
                    if (has(support.getInstalledOnDeviceLanguages(), language)) once.accept("ready");
                    else if (has(support.getPendingOnDeviceLanguages(), language)) once.accept("busy");
                    else if (has(support.getSupportedOnDeviceLanguages(), language)) once.accept("download");
                    else once.accept("no");
                }

                @Override
                public void onError(int error) {
                    once.accept("no");
                }
            }
        );
        main.postDelayed(() -> once.accept("no"), 3_000); // some phones never answer
    }

    private static boolean has(List<String> tags, String language) {
        for (String tag : tags) if (tag.replace('_', '-').equalsIgnoreCase(language)) return true;
        return false;
    }

    private static Intent request(String language, List<String> choices) {
        boolean auto = "auto".equals(language);
        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE, auto && !choices.isEmpty() ? choices.get(0) : language)
            .putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, PAUSE_MS);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            // Punctuation and capitals.
            intent.putExtra(RecognizerIntent.EXTRA_ENABLE_FORMATTING, RecognizerIntent.FORMATTING_OPTIMIZE_QUALITY);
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

    private class Session implements RecognitionListener {

        private final String language;
        private final List<String> choices;
        private SpeechRecognizer recogniser;
        private boolean onDevice;
        private boolean stopping;
        private boolean ended;
        private int retries;
        private long lastWords = SystemClock.elapsedRealtime();

        Session(String language, List<String> choices) {
            this.language = language;
            this.choices = choices;
        }

        void open(boolean useOnDevice) {
            if (ended) return;
            if (!useOnDevice && !SpeechRecognizer.isRecognitionAvailable(getContext())) {
                fail("LANGUAGE");
                return;
            }
            onDevice = useOnDevice;
            listen();
            notifyListeners("state", new JSObject().put("listening", true).put("online", !onDevice));
        }

        /** A new recogniser each time: using one again fails on some phones. */
        private void listen() {
            if (recogniser != null) recogniser.destroy();
            recogniser = onDevice && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
                ? SpeechRecognizer.createOnDeviceSpeechRecognizer(getContext())
                : SpeechRecognizer.createSpeechRecognizer(getContext());
            recogniser.setRecognitionListener(this);
            recogniser.startListening(request(language, choices));
        }

        private void again() {
            if (ended) return;
            if (stopping || SystemClock.elapsedRealtime() - lastWords > SILENCE_MS) end(true);
            else listen();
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
            if (recogniser != null) recogniser.destroy();
            if (session == this) session = null;
            if (tell) notifyListeners("state", new JSObject().put("listening", false).put("online", false));
        }

        private void fail(String code) {
            problem(code);
            end(true);
        }

        private void words(Bundle results, boolean last) {
            if (ended || results == null) return;
            ArrayList<String> found = results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
            String text = found == null || found.isEmpty() ? "" : found.get(0);
            if (text.isEmpty()) return;
            lastWords = SystemClock.elapsedRealtime();
            retries = 0;
            notifyListeners("words", new JSObject().put("text", text).put("final", last));
        }

        @Override
        public void onPartialResults(Bundle results) {
            words(results, false);
        }

        @Override
        public void onResults(Bundle results) {
            words(results, true);
            again();
        }

        @Override
        public void onError(int error) {
            if (ended) return;
            // What was heard so far stays; the page keeps it when it gets a last, empty phrase.
            notifyListeners("words", new JSObject().put("text", "").put("final", true));
            if (stopping) {
                end(true);
                return;
            }
            switch (error) {
                case SpeechRecognizer.ERROR_NO_MATCH, SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> again();
                case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> fail("PERMISSION");
                case SpeechRecognizer.ERROR_NETWORK, SpeechRecognizer.ERROR_NETWORK_TIMEOUT -> fail("OFFLINE");
                case SpeechRecognizer.ERROR_AUDIO -> fail("BUSY");
                case SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED, SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE -> {
                    if (onDevice) open(false); // Google may know it
                    else fail("LANGUAGE");
                }
                default -> {
                    // Busy, disconnected and the like often pass.
                    if (++retries > MOST_RETRIES) fail(error == SpeechRecognizer.ERROR_RECOGNIZER_BUSY ? "BUSY" : "FAILED");
                    else main.postDelayed(this::again, 300L * retries);
                }
            }
        }

        @Override
        public void onReadyForSpeech(Bundle params) {}

        @Override
        public void onBeginningOfSpeech() {}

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
