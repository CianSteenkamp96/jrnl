package io.github.ciansteenkamp96.jrnl;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;

/** Only for tests: another app, in a window of its own, that shares a note the way ColorNote does. */
public class OtherApp extends Activity {

    @Override
    @SuppressWarnings("deprecation")
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (savedInstanceState != null) return;
        Intent note = new Intent(Intent.ACTION_SEND).setType("text/plain").setPackage(getPackageName()).putExtras(getIntent());
        startActivityForResult(note, 1);
    }
}
