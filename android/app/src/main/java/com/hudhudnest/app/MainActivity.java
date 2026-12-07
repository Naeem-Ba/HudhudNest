package com.hudhudnest.app;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Google Play (1.4.2): apps targeting SDK 35+ are edge-to-edge on Android 15+ anyway. Turning it on
        // here makes Android 7-14 behave the same way, as Play recommends. Insets are already handled:
        // Capacitor's SystemBars plugin (insetsHandling "css") passes them to the page, and the page uses
        // viewport-fit=cover with env(safe-area-inset-*). Called before super.onCreate so that the
        // status/navigation bar icon colours that SystemBars and ThemeService set later win.
        EdgeToEdge.enable(this);
        super.onCreate(savedInstanceState);
    }
}
