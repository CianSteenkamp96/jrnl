package io.github.ciansteenkamp96.jrnl;

import android.accounts.Account;
import android.app.Activity;
import androidx.activity.result.ActivityResult;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts.StartIntentSenderForResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.auth.api.identity.AuthorizationClient;
import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.ClearTokenRequest;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.common.api.CommonStatusCodes;
import com.google.android.gms.common.api.Scope;
import java.util.List;

/**
 * Asks Google for access to the files that JRNL makes in Drive, and to no others (scope drive.file).
 * Google knows the app by its name and signing key, so there is no secret in here. See docs/google-setup.md.
 */
@CapacitorPlugin(name = "DriveAuth")
public class DriveAuth extends Plugin {

    private static final Scope FILES_OF_THIS_APP = new Scope("https://www.googleapis.com/auth/drive.file");

    private ActivityResultLauncher<IntentSenderRequest> googleScreen;
    private PluginCall onScreen;

    @Override
    public void load() {
        googleScreen = bridge.registerForActivityResult(new StartIntentSenderForResult(), this::screenClosed);
    }

    private AuthorizationClient google() {
        return Identity.getAuthorizationClient(getActivity());
    }

    /**
     * { email, interactive } to { token }. Without an email, the person chooses an account. Rejects with TAP when
     * Google wants to show a screen and interactive is false, or when the person closed that screen.
     */
    @PluginMethod
    public void authorize(PluginCall call) {
        AuthorizationRequest.Builder request = AuthorizationRequest.builder().setRequestedScopes(List.of(FILES_OF_THIS_APP));
        String email = call.getString("email");
        if (email == null) request.setPrompt(AuthorizationRequest.Prompt.SELECT_ACCOUNT);
        else request.setAccount(new Account(email, "com.google"));
        google().authorize(request.build()).addOnSuccessListener((result) -> answered(call, result)).addOnFailureListener((e) -> failed(call, e));
    }

    private void answered(PluginCall call, AuthorizationResult result) {
        if (!result.hasResolution() || result.getPendingIntent() == null) {
            finish(call, result);
        } else if (onScreen != null || !Boolean.TRUE.equals(call.getBoolean("interactive", false))) {
            call.reject("Google wants the person to confirm", "TAP");
        } else {
            onScreen = call;
            googleScreen.launch(new IntentSenderRequest.Builder(result.getPendingIntent().getIntentSender()).build());
        }
    }

    private void screenClosed(ActivityResult result) {
        PluginCall call = onScreen;
        onScreen = null;
        if (call == null) return;
        try {
            // Google puts the reason for a failure in the data, also when the result is not OK.
            if (result.getData() != null) finish(call, google().getAuthorizationResultFromIntent(result.getData()));
            else call.reject("Sign-in was cancelled", "TAP");
        } catch (ApiException e) {
            if (result.getResultCode() != Activity.RESULT_OK && e.getStatusCode() == CommonStatusCodes.CANCELED) {
                call.reject("Sign-in was cancelled", "TAP");
            } else failed(call, e);
        }
    }

    private static void finish(PluginCall call, AuthorizationResult result) {
        if (result.getAccessToken() == null) call.reject("Google gave no access", "TAP");
        else call.resolve(new JSObject().put("token", result.getAccessToken()));
    }

    private static void failed(PluginCall call, Exception e) {
        int code = e instanceof ApiException ? ((ApiException) e).getStatusCode() : CommonStatusCodes.ERROR;
        String why = switch (code) {
            case CommonStatusCodes.DEVELOPER_ERROR -> "Google does not know this app yet. See docs/google-setup.md on GitHub.";
            case CommonStatusCodes.NETWORK_ERROR -> "Google cannot be reached. Is there a connection?";
            default -> "Google sign-in failed (" + code + ").";
        };
        call.reject(why, "FAILED", e);
    }

    /** { token }: forget a token that no longer works. */
    @PluginMethod
    public void clear(PluginCall call) {
        ClearTokenRequest request = ClearTokenRequest.builder().setToken(call.getString("token", "")).build();
        google().clearToken(request).addOnCompleteListener((task) -> call.resolve());
    }
}
