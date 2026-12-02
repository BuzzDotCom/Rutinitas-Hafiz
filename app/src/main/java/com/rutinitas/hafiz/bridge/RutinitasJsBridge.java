package com.rutinitas.hafiz.bridge;

import android.app.NotificationManager;
import android.appwidget.AppWidgetManager;
import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.widget.FrameLayout;
import android.widget.Toast;
import com.rutinitas.hafiz.MainActivity;
import com.rutinitas.hafiz.RoutineWidgetProvider;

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
    public boolean isLockScreenSurfaceEnabled() {
        int i = MainActivity.r;
        return this.a.getSurfacePrefs().getBoolean("lockscreen_enabled", true);
    }

    @JavascriptInterface
    public boolean isNotificationSurfaceEnabled() {
        int i = MainActivity.r;
        return this.a.getSurfacePrefs().getBoolean("notification_enabled", true);
    }

    @JavascriptInterface
    public void openOverlaySettings() {
        MainActivity mainActivity = this.a;
        mainActivity.runOnUiThread(() -> {
            try {
                mainActivity.startActivity(new Intent("android.settings.action.MANAGE_OVERLAY_PERMISSION",
                        Uri.parse("package:" + mainActivity.getPackageName())));
            } catch (ActivityNotFoundException unused) {
                mainActivity.startActivity(new Intent("android.settings.APPLICATION_DETAILS_SETTINGS",
                        Uri.fromParts("package", mainActivity.getPackageName(), null)));
            }
        });
    }

    @JavascriptInterface
    public void setLockScreenSurfaceEnabled(boolean z) {
        this.a.runOnUiThread(() -> {
            MainActivity mainActivity = this.a;
            mainActivity.getSurfacePrefs().edit().putBoolean("lockscreen_enabled", z).apply();
            mainActivity.applyLockScreenSetting(z, z);
        });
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
        mainActivity.runOnUiThread(() -> {
            try {
                mainActivity.startActivity(new Intent("android.settings.DATE_SETTINGS"));
            } catch (ActivityNotFoundException unused) {
                try {
                    mainActivity.startActivity(new Intent("android.settings.SETTINGS"));
                } catch (ActivityNotFoundException unused2) {
                    Toast.makeText(mainActivity, "Setelan tanggal dan waktu tidak tersedia.", Toast.LENGTH_LONG).show();
                }
            }
        });
    }

    @JavascriptInterface
    public void openNotificationSettings() {
        MainActivity mainActivity = this.a;
        mainActivity.runOnUiThread(() -> {
            try {
                mainActivity.startActivity(Build.VERSION.SDK_INT >= 26
                        ? new Intent("android.settings.CHANNEL_NOTIFICATION_SETTINGS")
                            .putExtra("android.provider.extra.APP_PACKAGE", mainActivity.getPackageName())
                            .putExtra("android.provider.extra.CHANNEL_ID", "active_routine_v2")
                        : new Intent("android.settings.APPLICATION_DETAILS_SETTINGS",
                            Uri.fromParts("package", mainActivity.getPackageName(), null)));
            } catch (ActivityNotFoundException unused) {
                mainActivity.startActivity(new Intent("android.settings.APPLICATION_DETAILS_SETTINGS",
                        Uri.fromParts("package", mainActivity.getPackageName(), null)));
            }
        });
    }

    @JavascriptInterface
    public void requestAddHomeWidget() {
        MainActivity mainActivity = this.a;
        mainActivity.runOnUiThread(() -> {
            if (Build.VERSION.SDK_INT >= 26) {
                AppWidgetManager appWidgetManager = (AppWidgetManager) mainActivity.getSystemService(AppWidgetManager.class);
                ComponentName componentName = new ComponentName(mainActivity, RoutineWidgetProvider.class);
                if (appWidgetManager != null && appWidgetManager.isRequestPinAppWidgetSupported()) {
                    Toast.makeText(mainActivity,
                            appWidgetManager.requestPinAppWidget(componentName, null, null)
                                    ? "Konfirmasi penambahan widget dari layar Android."
                                    : "Tekan lama area kosong di layar utama, lalu pilih Widget → Rutinitas Hafiz.",
                            Toast.LENGTH_LONG).show();
                } else {
                    Toast.makeText(mainActivity, "Tekan lama area kosong di layar utama, lalu pilih Widget → Rutinitas Hafiz.", Toast.LENGTH_LONG).show();
                }
            } else {
                Toast.makeText(mainActivity, "Tekan lama area kosong di layar utama, lalu pilih Widget → Rutinitas Hafiz.", Toast.LENGTH_LONG).show();
            }
        });
    }

    @JavascriptInterface
    public void saveJson(String str, String str2) {
        this.a.runOnUiThread(() -> {
            MainActivity mainActivity = this.a;
            String fileName = (str == null || str.isEmpty()) ? "rutin-schedule.json" : str;
            String jsonPayload = (str2 == null) ? "{}" : str2;
            mainActivity.pendingBackupFileName = fileName.replaceAll("[^A-Za-z0-9._-]", "_");
            mainActivity.pendingBackupJson = jsonPayload;
            Intent intent = new Intent("android.intent.action.CREATE_DOCUMENT");
            intent.addCategory("android.intent.category.OPENABLE");
            intent.setType("application/json");
            String title = mainActivity.pendingBackupFileName.endsWith(".json")
                    ? mainActivity.pendingBackupFileName
                    : mainActivity.pendingBackupFileName + ".json";
            intent.putExtra("android.intent.extra.TITLE", title);
            try {
                mainActivity.startActivityForResult(intent, 4104);
            } catch (ActivityNotFoundException unused) {
                mainActivity.pendingBackupFileName = null;
                mainActivity.pendingBackupJson = null;
                Toast.makeText(mainActivity, "Tidak ada penyimpanan berkas yang tersedia.", Toast.LENGTH_SHORT).show();
            }
        });
    }

    @JavascriptInterface
    public void setNotificationSurfaceEnabled(boolean z) {
        this.a.runOnUiThread(() -> {
            MainActivity mainActivity = this.a;
            mainActivity.getSurfacePrefs().edit().putBoolean("notification_enabled", z).apply();
            if (!z) {
                NotificationManager notificationManager = (NotificationManager) mainActivity.getSystemService(NotificationManager.class);
                if (notificationManager != null) {
                    notificationManager.cancel(2401);
                }
                mainActivity.lastNotificationSignature = "";
            } else if (mainActivity.isLockScreenActive && mainActivity.lockScreenTitle != null) {
                if (Build.VERSION.SDK_INT < 33 || mainActivity.checkSelfPermission("android.permission.POST_NOTIFICATIONS") == PackageManager.PERMISSION_GRANTED) {
                    mainActivity.updateOngoingNotification();
                } else if (!mainActivity.hasRequestedNotificationPerm) {
                    mainActivity.hasRequestedNotificationPerm = true;
                    mainActivity.requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 4102);
                }
            }
        });
    }

    @JavascriptInterface
    public void setSystemTheme(boolean z) {
        this.a.runOnUiThread(() -> {
            MainActivity mainActivity = this.a;
            mainActivity.isDarkTheme = z;
            int color = z ? -15788526 : -657421;
            mainActivity.getWindow().setStatusBarColor(color);
            mainActivity.getWindow().setNavigationBarColor(color);
            FrameLayout frameLayout = mainActivity.rootContainer;
            if (frameLayout != null) {
                frameLayout.setBackgroundColor(color);
            }
            WebView webView = mainActivity.webView;
            if (webView != null) {
                webView.setBackgroundColor(color);
            }
            View decorView = mainActivity.getWindow().getDecorView();
            int systemUiVisibility = decorView.getSystemUiVisibility();
            int flags;
            if (z) {
                flags = systemUiVisibility & (-8193);
                if (Build.VERSION.SDK_INT >= 26) {
                    flags = systemUiVisibility & (-8209);
                }
            } else {
                flags = systemUiVisibility | 8192;
                if (Build.VERSION.SDK_INT >= 26) {
                    flags = systemUiVisibility | 8208;
                }
            }
            decorView.setSystemUiVisibility(flags);
        });
    }

    @JavascriptInterface
    public void setWidgetSurfaceEnabled(boolean z) {
        this.a.runOnUiThread(() -> {
            MainActivity mainActivity = this.a;
            mainActivity.getSurfacePrefs().edit().putBoolean("widget_enabled", z).apply();
            RoutineWidgetProvider.a(mainActivity);
        });
    }

    @JavascriptInterface
    public void updateHomeWidget(String str, String str2) {
        this.a.runOnUiThread(() -> {
            MainActivity mainActivity = this.a;
            mainActivity.getSurfacePrefs().edit()
                    .putString("widget_title", MainActivity.truncateText(str, "Rutinitas Hafiz", 64))
                    .putString("widget_text", MainActivity.truncateText(str2, "Buka untuk melihat rutinitas hari ini.", 140))
                    .apply();
            RoutineWidgetProvider.a(mainActivity);
        });
    }

    @JavascriptInterface
    public void updateLockScreen(final String str, final String str2, final int i, final boolean z, final boolean z2) {
        this.a.runOnUiThread(new Runnable() { // from class: y
            @Override // java.lang.Runnable
            public final void run() {
                MainActivity mainActivity = RutinitasJsBridge.this.a;
                String str3 = str;
                String strTrim = (str3 == null || str3.trim().isEmpty()) ? "Rutinitas Hafiz" : str3.trim();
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
