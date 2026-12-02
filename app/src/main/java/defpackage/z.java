package defpackage;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.widget.Toast;
import com.rutinitas.islamic.MainActivity;
import com.rutinitas.islamic.RoutineWidgetProvider;
import com.rutinitas.islamic.bridge.RutinitasJsBridge;

/* JADX INFO: compiled from: r8-map-id-5c458ee2a56990e4d9e55d0fb0827a3bd74b6ca0376d690a22b39c4bf5556454 */
/* JADX INFO: loaded from: classes.dex */
public final /* synthetic */ class z implements Runnable {
    public final /* synthetic */ byte a;
    public final /* synthetic */ RutinitasJsBridge b;
    public final /* synthetic */ String c;
    public final /* synthetic */ String d;

    public /* synthetic */ z(RutinitasJsBridge rutinitasJsBridgeVar, String str, String str2, byte b) {
        this.a = b;
        this.b = rutinitasJsBridgeVar;
        this.c = str;
        this.d = str2;
    }

    @Override // java.lang.Runnable
    public final void run() {
        byte b = this.a;
        String str = this.d;
        String str2 = this.c;
        RutinitasJsBridge rutinitasJsBridgeVar = this.b;
        switch (b) {
            case 0:
                MainActivity mainActivity = rutinitasJsBridgeVar.a;
                if (str2 == null || str2.isEmpty()) {
                    str2 = "rutin-schedule.json";
                }
                if (str == null) {
                    str = "{}";
                }
                int i = MainActivity.r;
                mainActivity.pendingBackupFileName = str2.replaceAll("[^A-Za-z0-9._-]", "_");
                mainActivity.pendingBackupJson = str;
                Intent intent = new Intent("android.intent.action.CREATE_DOCUMENT");
                intent.addCategory("android.intent.category.OPENABLE");
                intent.setType("application/json");
                boolean zEndsWith = mainActivity.pendingBackupFileName.endsWith(".json");
                String str3 = mainActivity.pendingBackupFileName;
                if (!zEndsWith) {
                    str3 = str3 + ".json";
                }
                intent.putExtra("android.intent.extra.TITLE", str3);
                try {
                    mainActivity.startActivityForResult(intent, 4104);
                } catch (ActivityNotFoundException unused) {
                    mainActivity.pendingBackupFileName = null;
                    mainActivity.pendingBackupJson = null;
                    Toast.makeText(mainActivity, "Tidak ada penyimpanan berkas yang tersedia.", 0).show();
                    return;
                }
                break;
            default:
                MainActivity mainActivity2 = rutinitasJsBridgeVar.a;
                int i2 = MainActivity.r;
                mainActivity2.getSurfacePrefs().edit().putString("widget_title", MainActivity.truncateText(str2, "Rutinitas", 64)).putString("widget_text", MainActivity.truncateText(str, "Buka untuk melihat rutinitas hari ini.", 140)).apply();
                RoutineWidgetProvider.a(mainActivity2);
                break;
        }
    }
}
