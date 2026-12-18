package in.tylo.rakshak;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

/** वेब-ऐप (src/) यहीं चलता है। RakshakNative plugin यहीं जोड़ा जाता है। */
public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(RakshakNativePlugin.class);
        super.onCreate(savedInstanceState);
    }

    /** Lite: SMS ऐप से लौटने पर डायलर (देखें Emergency.kt का LiteSend) */
    @Override
    public void onResume() {
        super.onResume();
        if (getIntent() != null && getIntent().getBooleanExtra("lite_sms", false)) {
            getIntent().removeExtra("lite_sms");
            LiteSend.INSTANCE.openLast(this);
            return;
        }
        LiteSend.INSTANCE.onOurScreen(this);
    }

    @Override
    protected void onNewIntent(android.content.Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
    }

    @Override
    public void onPause() {
        LiteSend.INSTANCE.onOurScreenGone(this);
        super.onPause();
    }

    @Override
    public void onStop() {
        LiteSend.INSTANCE.onOurScreenHidden();
        super.onStop();
    }
}
