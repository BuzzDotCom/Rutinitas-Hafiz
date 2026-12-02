package defpackage;

import android.appwidget.AppWidgetManager;
import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.widget.Toast;
import com.rutinitas.islamic.MainActivity;
import com.rutinitas.islamic.RoutineWidgetProvider;

/* JADX INFO: compiled from: r8-map-id-5c458ee2a56990e4d9e55d0fb0827a3bd74b6ca0376d690a22b39c4bf5556454 */
/* JADX INFO: loaded from: classes.dex */
public final /* synthetic */ class u implements Runnable {
    public final /* synthetic */ byte a;
    public final /* synthetic */ MainActivity b;

    public /* synthetic */ u(MainActivity mainActivity, byte b) {
        this.a = b;
        this.b = mainActivity;
    }

    @Override // java.lang.Runnable
    public final void run() {
        byte b = this.a;
        MainActivity mainActivity = this.b;
        switch (b) {
            case 0:
                int i = MainActivity.r;
                mainActivity.registerBackCallback();
                break;
            case 1:
                int i2 = MainActivity.r;
                try {
                    mainActivity.startActivity(Build.VERSION.SDK_INT >= 26 ? new Intent("android.settings.CHANNEL_NOTIFICATION_SETTINGS").putExtra("android.provider.extra.APP_PACKAGE", mainActivity.getPackageName()).putExtra("android.provider.extra.CHANNEL_ID", "active_routine_v2") : new Intent("android.settings.APPLICATION_DETAILS_SETTINGS", Uri.fromParts("package", mainActivity.getPackageName(), null)));
                } catch (ActivityNotFoundException unused) {
                    mainActivity.startActivity(new Intent("android.settings.APPLICATION_DETAILS_SETTINGS", Uri.fromParts("package", mainActivity.getPackageName(), null)));
                    return;
                }
                break;
            case 2:
                int i3 = MainActivity.r;
                try {
                    try {
                        mainActivity.startActivity(new Intent("android.settings.DATE_SETTINGS"));
                    } catch (ActivityNotFoundException unused2) {
                        mainActivity.startActivity(new Intent("android.settings.SETTINGS"));
                        return;
                    }
                } catch (ActivityNotFoundException unused3) {
                    Toast.makeText(mainActivity, "Setelan tanggal dan waktu tidak tersedia.", 1).show();
                    return;
                }
                break;
            default:
                int i4 = MainActivity.r;
                if (Build.VERSION.SDK_INT >= 26) {
                    AppWidgetManager appWidgetManager = (AppWidgetManager) mainActivity.getSystemService(AppWidgetManager.class);
                    ComponentName componentName = new ComponentName(mainActivity, (Class<?>) RoutineWidgetProvider.class);
                    if (appWidgetManager != null && appWidgetManager.isRequestPinAppWidgetSupported()) {
                        Toast.makeText(mainActivity, appWidgetManager.requestPinAppWidget(componentName, null, null) ? "Konfirmasi penambahan widget dari layar Android." : "Tekan lama area kosong di layar utama, lalu pilih Widget → Rutinitas.", 1).show();
                    } else {
                        Toast.makeText(mainActivity, "Tekan lama area kosong di layar utama, lalu pilih Widget → Rutinitas.", 1).show();
                    }
                } else {
                    Toast.makeText(mainActivity, "Tekan lama area kosong di layar utama, lalu pilih Widget → Rutinitas.", 1).show();
                }
                break;
        }
    }
}
