package com.rutinitas.islamic.bridge;

import android.app.NotificationManager;
import android.content.pm.PackageManager;
import android.os.Build;
import android.webkit.JavascriptInterface;
import com.rutinitas.islamic.MainActivity;

import defpackage.u;
import defpackage.x;
import defpackage.z;

/* JADX INFO: compiled from: r8-map-id-5c458ee2a56990e4d9e55d0fb0827a3bd74b6ca0376d690a22b39c4bf5556454 */
/* JADX INFO: loaded from: classes.dex */
public final class RutinitasJsBridge {
    public final /* synthetic */ MainActivity a;

    public RutinitasJsBridge(MainActivity mainActivity) {
        this.a = mainActivity;
    }

    @JavascriptInterface
    public boolean hasLocationPermission() {
        int i = MainActivity.r;
        return this.a.checkSelfPermission("android.permission.ACCESS_FINE_LOCATION") == PackageManager.PERMISSION_GRANTED;
    }

    @JavascriptInterface
    public boolean isNotificationSurfaceEnabled() {
        int i = MainActivity.r;
        return this.a.getSurfacePrefs().getBoolean("notification_enabled", true);
    }

    @JavascriptInterface
    public boolean isSystemDarkMode() {
        return (this.a.getResources().getConfiguration().uiMode & 48) == 32;
    }

    @JavascriptInterface
    public boolean isWidgetSurfaceEnabled() {
        int i = MainActivity.r;
        return this.a.getSurfacePrefs().getBoolean("widget_enabled", false);
    }

    @JavascriptInterface
    public void openDeviceDateTimeSettings() {
        MainActivity mainActivity = this.a;
        mainActivity.runOnUiThread(new u(mainActivity, (byte) 2));
    }

    @JavascriptInterface
    public void openNotificationSettings() {
        MainActivity mainActivity = this.a;
        mainActivity.runOnUiThread(new u(mainActivity, (byte) 1));
    }

    @JavascriptInterface
    public void requestAddHomeWidget() {
        MainActivity mainActivity = this.a;
        mainActivity.runOnUiThread(new u(mainActivity, (byte) 3));
    }

    @JavascriptInterface
    public void saveJson(String str, String str2) {
        this.a.runOnUiThread(new z(this, str, str2, (byte) 0));
    }

    @JavascriptInterface
    public void setNotificationSurfaceEnabled(boolean z) {
        this.a.runOnUiThread(new x(this, z, (byte) 0));
    }

    @JavascriptInterface
    public void setSystemTheme(boolean z) {
        this.a.runOnUiThread(new x(this, z, (byte) 2));
    }

    @JavascriptInterface
    public void setWidgetSurfaceEnabled(boolean z) {
        this.a.runOnUiThread(new x(this, z, (byte) 1));
    }

    @JavascriptInterface
    public void updateHomeWidget(String str, String str2) {
        this.a.runOnUiThread(new z(this, str, str2, (byte) 1));
    }

    @JavascriptInterface
    public void updateLockScreen(final String str, final String str2, final int i, final boolean z, final boolean z2) {
        this.a.runOnUiThread(new Runnable() { // from class: y
            @Override // java.lang.Runnable
            public final void run() {
                MainActivity mainActivity = RutinitasJsBridge.this.a;
                String str3 = str;
                String strTrim = (str3 == null || str3.trim().isEmpty()) ? "Rutinitas" : str3.trim();
                String str4 = str2;
                String strTrim2 = str4 == null ? "" : str4.trim();
                int i2 = MainActivity.r;
                boolean z3 = z;
                mainActivity.isLockScreenActive = z3;
                if (z3) {
                    mainActivity.lockScreenTitle = strTrim;
                    mainActivity.lockScreenText = strTrim2;
                    mainActivity.remainingSeconds = Math.max(0, i);
                    mainActivity.hasCountdown = z2;
                    if (mainActivity.getSurfacePrefs().getBoolean("notification_enabled", true)) {
                        if (Build.VERSION.SDK_INT < 33 || mainActivity.checkSelfPermission("android.permission.POST_NOTIFICATIONS") == PackageManager.PERMISSION_GRANTED) {
                            mainActivity.updateOngoingNotification();
                            return;
                        } else {
                            if (mainActivity.hasRequestedNotificationPerm) {
                                return;
                            }
                            mainActivity.hasRequestedNotificationPerm = true;
                            mainActivity.requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 4102);
                            return;
                        }
                    }
                }
                NotificationManager notificationManager = (NotificationManager) mainActivity.getSystemService(NotificationManager.class);
                if (notificationManager != null) {
                    notificationManager.cancel(2401);
                }
                mainActivity.lastNotificationSignature = "";
            }
        });
    }
}
