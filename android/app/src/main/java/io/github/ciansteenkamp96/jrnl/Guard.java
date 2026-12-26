package io.github.ciansteenkamp96.jrnl;

import android.app.Activity;
import android.content.Context;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyPermanentlyInvalidatedException;
import android.security.keystore.KeyProperties;
import android.view.WindowManager;
import androidx.annotation.NonNull;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricManager.Authenticators;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.security.GeneralSecurityException;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;

/**
 * The Android side of the app lock: checking a fingerprint, and keeping the journal out of the list of recent apps.
 *
 * The fingerprint is tied to a key that Android destroys as soon as a fingerprint is added to the phone. That way
 * somebody who knows the PIN of the phone cannot add their own finger and get into the journal.
 */
@CapacitorPlugin(name = "Guard")
public class Guard extends Plugin {

    private static final String STORE = "AndroidKeyStore";
    private static final String KEY = "fingerprint";
    private static final String PREFERENCES = "guard";
    private static final String HIDE = "hide";

    @PluginMethod
    public void available(PluginCall call) {
        int result = BiometricManager.from(getContext()).canAuthenticate(Authenticators.BIOMETRIC_STRONG);
        call.resolve(new JSObject().put("fingerprint", result == BiometricManager.BIOMETRIC_SUCCESS));
    }

    /** Make a new key, for the fingerprints that are on the phone now. */
    @PluginMethod
    public void trust(PluginCall call) {
        try {
            KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, STORE);
            generator.init(
                new KeyGenParameterSpec.Builder(KEY, KeyProperties.PURPOSE_ENCRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_CBC)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_PKCS7)
                    .setUserAuthenticationRequired(true)
                    .setInvalidatedByBiometricEnrollment(true)
                    .build()
            );
            generator.generateKey();
            call.resolve();
        } catch (GeneralSecurityException | RuntimeException e) {
            call.reject("This phone cannot use a fingerprint for JRNL.", "FAILED", e);
        }
    }

    /** Ask for a fingerprint. Rejects with CHANGED when there is no trusted key any more, or CANCELLED. */
    @PluginMethod
    public void check(PluginCall call) {
        Cipher cipher;
        try {
            cipher = lockedCipher();
        } catch (KeyPermanentlyInvalidatedException e) {
            call.reject("The fingerprints on this phone changed", "CHANGED", e);
            return;
        } catch (Exception e) {
            call.reject("The fingerprint key cannot be used", "CHANGED", e);
            return;
        }
        getActivity().runOnUiThread(() -> ask(call, cipher));
    }

    private static Cipher lockedCipher() throws Exception {
        KeyStore store = KeyStore.getInstance(STORE);
        store.load(null);
        SecretKey key = (SecretKey) store.getKey(KEY, null);
        if (key == null) throw new KeyPermanentlyInvalidatedException();
        Cipher cipher = Cipher.getInstance("AES/CBC/PKCS7Padding");
        cipher.init(Cipher.ENCRYPT_MODE, key);
        return cipher;
    }

    private void ask(PluginCall call, Cipher cipher) {
        BiometricPrompt prompt = new BiometricPrompt(
            getActivity(),
            ContextCompat.getMainExecutor(getContext()),
            new BiometricPrompt.AuthenticationCallback() {
                @Override
                public void onAuthenticationSucceeded(@NonNull BiometricPrompt.AuthenticationResult result) {
                    try {
                        // Only works when Android really saw a trusted finger.
                        result.getCryptoObject().getCipher().doFinal(new byte[] { 1 });
                        call.resolve();
                    } catch (GeneralSecurityException | RuntimeException e) {
                        call.reject("The fingerprint was not accepted", "CANCELLED", e);
                    }
                }

                @Override
                public void onAuthenticationError(int code, @NonNull CharSequence message) {
                    call.reject(message.toString(), "CANCELLED");
                }
            }
        );
        BiometricPrompt.PromptInfo info = new BiometricPrompt.PromptInfo.Builder()
            .setTitle("Open JRNL")
            .setNegativeButtonText("Use password")
            .setAllowedAuthenticators(Authenticators.BIOMETRIC_STRONG)
            .setConfirmationRequired(false)
            .build();
        prompt.authenticate(info, new BiometricPrompt.CryptoObject(cipher));
    }

    /** With { on }, the app is blank in the list of recent apps, and screenshots are not possible. */
    @PluginMethod
    public void hide(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        getContext().getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE).edit().putBoolean(HIDE, on).apply();
        getActivity().runOnUiThread(() -> {
            applyHiding(getActivity());
            call.resolve();
        });
    }

    static void applyHiding(Activity activity) {
        boolean on = activity.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE).getBoolean(HIDE, false);
        if (on) activity.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        else activity.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
    }
}
