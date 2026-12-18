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
}
