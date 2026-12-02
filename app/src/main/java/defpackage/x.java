package defpackage;

import android.app.NotificationManager;
import android.os.Build;
import android.view.View;
import android.webkit.WebView;
import android.widget.FrameLayout;
import com.rutinitas.islamic.MainActivity;
import com.rutinitas.islamic.RoutineWidgetProvider;
import com.rutinitas.islamic.bridge.RutinitasJsBridge;

/* JADX INFO: compiled from: r8-map-id-5c458ee2a56990e4d9e55d0fb0827a3bd74b6ca0376d690a22b39c4bf5556454 */
/* JADX INFO: loaded from: classes.dex */
public final /* synthetic */ class x implements Runnable {
    public final /* synthetic */ byte a;
    public final /* synthetic */ RutinitasJsBridge b;
    public final /* synthetic */ boolean c;

    public /* synthetic */ x(RutinitasJsBridge rutinitasJsBridgeVar, boolean z, byte b) {
        this.a = b;
        this.b = rutinitasJsBridgeVar;
        this.c = z;
    }

    @Override // java.lang.Runnable
    public final void run() {
        int i;
        byte b = this.a;
        boolean z = this.c;
        RutinitasJsBridge rutinitasJsBridgeVar = this.b;
        switch (b) {
            case 0:
                MainActivity mainActivity = rutinitasJsBridgeVar.a;
                int i2 = MainActivity.r;
                mainActivity.getSurfacePrefs().edit().putBoolean("notification_enabled", z).apply();
                if (!z) {
                    NotificationManager notificationManager = (NotificationManager) mainActivity.getSystemService(NotificationManager.class);
                    if (notificationManager != null) {
                        notificationManager.cancel(2401);
                    }
                    mainActivity.lastNotificationSignature = "";
                    break;
                } else if (mainActivity.isLockScreenActive && mainActivity.lockScreenTitle != null) {
                    if (Build.VERSION.SDK_INT < 33 || mainActivity.checkSelfPermission("android.permission.POST_NOTIFICATIONS") == 0) {
                        mainActivity.updateOngoingNotification();
                    } else if (!mainActivity.hasRequestedNotificationPerm) {
                        mainActivity.hasRequestedNotificationPerm = true;
                        mainActivity.requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 4102);
                    }
                    break;
                }
                break;
            case 1:
                MainActivity mainActivity2 = rutinitasJsBridgeVar.a;
                int i3 = MainActivity.r;
                mainActivity2.getSurfacePrefs().edit().putBoolean("widget_enabled", z).apply();
                RoutineWidgetProvider.a(mainActivity2);
                break;
            default:
                MainActivity mainActivity3 = rutinitasJsBridgeVar.a;
                int i4 = MainActivity.r;
                mainActivity3.isDarkTheme = z;
                int i5 = z ? -15788526 : -657421;
                mainActivity3.getWindow().setStatusBarColor(i5);
                mainActivity3.getWindow().setNavigationBarColor(i5);
                FrameLayout frameLayout = mainActivity3.rootContainer;
                if (frameLayout != null) {
                    frameLayout.setBackgroundColor(i5);
                }
                WebView webView = mainActivity3.webView;
                if (webView != null) {
                    webView.setBackgroundColor(i5);
                }
                View decorView = mainActivity3.getWindow().getDecorView();
                int systemUiVisibility = decorView.getSystemUiVisibility();
                int i6 = Build.VERSION.SDK_INT;
                if (z) {
                    i = systemUiVisibility & (-8193);
                    if (i6 >= 26) {
                        i = systemUiVisibility & (-8209);
                    }
                } else {
                    i = systemUiVisibility | 8192;
                    if (i6 >= 26) {
                        i = systemUiVisibility | 8208;
                    }
                }
                decorView.setSystemUiVisibility(i);
                break;
        }
    }
}
