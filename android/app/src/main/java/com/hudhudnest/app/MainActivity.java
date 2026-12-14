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
        //
        // The theme must be the no-action-bar one BEFORE that call. EdgeToEdge.enable() touches window.decorView,
        // which builds the window's decor layout from the theme that is active at that moment. Capacitor only
        // switches to AppTheme.NoActionBar later (BridgeActivity.onCreate, after super.onCreate), which is too
        // late: since 1.4.3 the decor was built with the platform action bar (decor_content_parent +
        // action_bar_container + Toolbar), a brown 56dp bar titled "HudhudNest" covering the top of the web page.
        // Same theme Capacitor applies later, so nothing else changes.
        setTheme(R.style.AppTheme_NoActionBar);
        EdgeToEdge.enable(this);
        super.onCreate(savedInstanceState);
    }
}
