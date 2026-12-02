package com.rutinitas.islamic;

import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.view.View;
import android.view.WindowInsets;
import android.view.inputmethod.InputMethodManager;
import android.webkit.GeolocationPermissions;
import android.webkit.ValueCallback;
import android.webkit.WebView;
import android.widget.FrameLayout;
import android.widget.Toast;
import android.window.OnBackInvokedCallback;
import com.rutinitas.R;
import com.rutinitas.islamic.MainActivity;
import defpackage.a0;
import defpackage.d;
import defpackage.f0;
import defpackage.i;
import defpackage.n0;
import defpackage.o0;
import defpackage.v;
import defpackage.w;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;

/* JADX INFO: compiled from: r8-map-id-5c458ee2a56990e4d9e55d0fb0827a3bd74b6ca0376d690a22b39c4bf5556454 */
/* JADX INFO: loaded from: classes.dex */
public final class MainActivity extends Activity {
    public static final /* synthetic */ int r = 0;
    public WebView a;
    public FrameLayout b;
    public OnBackInvokedCallback c;
    public boolean d;
    public ValueCallback e;
    public GeolocationPermissions.Callback f;
    public String g;
    public String h;
    public String i;
    public String j;
    public String k;
    public int l;
    public boolean m;
    public boolean n;
    public boolean o;
    public String p = "";
    public boolean q;

    public static String a(String str, String str2, int i) {
        String strReplaceAll = str == null ? "" : str.trim().replaceAll("\\s+", " ");
        if (!strReplaceAll.isEmpty()) {
            str2 = strReplaceAll;
        }
        if (str2.length() <= i) {
            return str2;
        }
        return str2.substring(0, i - 1).trim() + "…";
    }

    public static boolean e(Uri uri) {
        if (uri != null && "https".equalsIgnoreCase(uri.getScheme()) && "appassets.androidplatform.net".equalsIgnoreCase(uri.getHost())) {
            return (uri.getPort() == -1 || uri.getPort() == 443) && uri.getUserInfo() == null;
        }
        return false;
    }

    private void initLockScreenWake() {
        if (Build.VERSION.SDK_INT >= 27) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        } else {
            getWindow().addFlags(2621440);
        }
        if (!Settings.canDrawOverlays(this)) {
            startActivity(new Intent("android.settings.action.MANAGE_OVERLAY_PERMISSION", Uri.parse("package:" + getPackageName())));
        }
        Intent intent = new Intent(this, (Class<?>) ScreenWakeService.class);
        if (Build.VERSION.SDK_INT >= 26) {
            startForegroundService(intent);
        } else {
            startService(intent);
        }
    }

    public final void b() {
        WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags & 2) != 0);
        ArrayList arrayList = new ArrayList();
        arrayList.add(new f0(new i(this)));
        ArrayList arrayList2 = new ArrayList();
        int size = arrayList.size();
        int i = 0;
        while (i < size) {
            Object obj = arrayList.get(i);
            i++;
            f0 f0Var = (f0) obj;
            f0Var.getClass();
            arrayList2.add(new n0(f0Var.a));
        }
        o0 o0Var = new o0(arrayList2);
        this.a.getSettings().setJavaScriptEnabled(true);
        this.a.getSettings().setDomStorageEnabled(true);
        this.a.getSettings().setDatabaseEnabled(true);
        this.a.getSettings().setGeolocationEnabled(true);
        this.a.getSettings().setAllowFileAccess(false);
        this.a.getSettings().setAllowContentAccess(true);
        this.a.getSettings().setSupportZoom(false);
        this.a.getSettings().setBuiltInZoomControls(false);
        this.a.getSettings().setDisplayZoomControls(false);
        this.a.getSettings().setMixedContentMode(1);
        GeolocationPermissions geolocationPermissions = GeolocationPermissions.getInstance();
        geolocationPermissions.clear("https://appassets.androidplatform.net");
        geolocationPermissions.clear("https://appassets.androidplatform.net/");
        this.a.addJavascriptInterface(new a0(this), "RutinitasAndroid");
        this.a.setWebViewClient(new v(this, o0Var));
        this.a.setWebChromeClient(new w(this));
    }

    public final SharedPreferences c() {
        return getSharedPreferences("routine_surfaces", 0);
    }

    public final void d() {
        WindowInsets rootWindowInsets;
        if (this.a == null) {
            super.onBackPressed();
            return;
        }
        if (Build.VERSION.SDK_INT < 30 || (rootWindowInsets = getWindow().getDecorView().getRootWindowInsets()) == null || !rootWindowInsets.isVisible(WindowInsets.Type.ime())) {
            this.a.evaluateJavascript("(() => { const quran = document.getElementById('quranReader'); const quranClose = document.getElementById('quranCloseBtn'); if (quran && !quran.classList.contains('hidden') && quranClose) { quranClose.click(); return 'closed'; } const close = document.getElementById('closeSettingsBtn'); const overlay = document.getElementById('settingsOverlay'); if (overlay && !overlay.classList.contains('hidden') && close) { close.click(); return 'closed'; } return 'exit'; })()", new ValueCallback() { // from class: r
                @Override // android.webkit.ValueCallback
                public final void onReceiveValue(Object obj) {
                    int i = MainActivity.r;
                    if ("\"exit\"".equals((String) obj)) {
                        MainActivity.this.finish();
                    }
                }
            });
            return;
        }
        View currentFocus = getCurrentFocus();
        if (currentFocus == null) {
            currentFocus = this.a;
        }
        InputMethodManager inputMethodManager = (InputMethodManager) getSystemService("input_method");
        if (inputMethodManager != null) {
            inputMethodManager.hideSoftInputFromWindow(currentFocus.getWindowToken(), 0);
        }
    }

    public final void f() {
        Notification.Builder builder;
        Notification.Builder builder2;
        int i;
        String str = this.j + "|" + this.k + "|" + this.m + "|" + (this.m ? this.l / 60 : 0);
        if (str.equals(this.p)) {
            return;
        }
        this.p = str;
        PendingIntent activity = PendingIntent.getActivity(this, 2401, new Intent(this, (Class<?>) LockScreenPreviewActivity.class).addFlags(268468224).putExtra("com.rutinitas.islamic.extra.LOCKSCREEN_TITLE", this.j).putExtra("com.rutinitas.islamic.extra.LOCKSCREEN_TEXT", this.k), 201326592);
        long jCurrentTimeMillis = System.currentTimeMillis();
        if (Build.VERSION.SDK_INT >= 26) {
            builder = defpackage.d.a(this);
            builder2 = defpackage.d.a(this);
        } else {
            builder = new Notification.Builder(this);
            builder.setPriority(0).setSound(null).setVibrate(new long[0]);
            builder2 = new Notification.Builder(this);
        }
        builder.setSmallIcon(R.drawable.ic_notification).setContentTitle(a(this.j, "Rutinitas", 30)).setContentText(a(this.k, "Lihat target rutinitas hari ini.", 72)).setVisibility(0).setPublicVersion(builder2.setSmallIcon(R.drawable.ic_notification).setContentTitle(a(this.j, "Rutinitas", 30)).setContentText(a(this.k, "Lihat target rutinitas hari ini.", 72)).setVisibility(1).setCategory("status").build()).setCategory("status").setOngoing(true).setOnlyAlertOnce(true).setShowWhen(this.m).setContentIntent(activity);
        if (this.m && (i = this.l) > 0) {
            builder.setWhen((((long) i) * 1000) + jCurrentTimeMillis);
            builder.setUsesChronometer(true);
            builder.setChronometerCountDown(true);
        }
        ((NotificationManager) getSystemService(NotificationManager.class)).notify(2401, builder.build());
    }

    /* JADX WARN: Type inference failed for: r0v5, types: [s] */
    public final void g() {
        if (Build.VERSION.SDK_INT < 33 || this.d) {
            return;
        }
        if (this.c == null) {
            this.c = new OnBackInvokedCallback() { // from class: s
                @Override // android.window.OnBackInvokedCallback
                public final void onBackInvoked() {
                    MainActivity mainActivity = MainActivity.this;
                    int i = MainActivity.r;
                    mainActivity.d();
                }
            };
        }
        getOnBackInvokedDispatcher().registerOnBackInvokedCallback(0, this.c);
        this.d = true;
    }

    @Override // android.app.Activity
    public final void onActivityResult(int i, int i2, Intent intent) {
        super.onActivityResult(i, i2, intent);
        if (i == 4103) {
            Uri[] uriArr = (i2 != -1 || intent == null || intent.getData() == null) ? null : new Uri[]{intent.getData()};
            ValueCallback valueCallback = this.e;
            if (valueCallback != null) {
                valueCallback.onReceiveValue(uriArr);
            }
            this.e = null;
            return;
        }
        if (i == 4104) {
            if (i2 == -1 && intent != null && intent.getData() != null && this.i != null) {
                try {
                    OutputStream outputStreamOpenOutputStream = getContentResolver().openOutputStream(intent.getData());
                    try {
                        if (outputStreamOpenOutputStream == null) {
                            throw new IllegalStateException("Output stream tidak tersedia");
                        }
                        outputStreamOpenOutputStream.write(this.i.getBytes(StandardCharsets.UTF_8));
                        Toast.makeText(this, "Cadangan jadwal berhasil disimpan.", 0).show();
                        outputStreamOpenOutputStream.close();
                    } catch (Throwable th) {
                        if (outputStreamOpenOutputStream != null) {
                            try {
                                outputStreamOpenOutputStream.close();
                            } catch (Throwable th2) {
                                th.addSuppressed(th2);
                            }
                        }
                        throw th;
                    }
                } catch (Exception unused) {
                    Toast.makeText(this, "Gagal menyimpan cadangan jadwal.", 1).show();
                }
            }
            this.h = null;
            this.i = null;
        }
    }

    @Override // android.app.Activity
    public final void onBackPressed() {
        d();
    }

    @Override // android.app.Activity
    public final void onCreate(Bundle bundle) {
        super.onCreate(bundle);
        initLockScreenWake();
        getWindow().setStatusBarColor(-657421);
        int i = Build.VERSION.SDK_INT;
        int i2 = i >= 26 ? 8208 : 8192;
        getWindow().setNavigationBarColor(-657421);
        getWindow().getDecorView().setSystemUiVisibility(i2);
        FrameLayout frameLayout = new FrameLayout(this);
        this.b = frameLayout;
        frameLayout.setBackgroundColor(-657421);
        WebView webView = new WebView(this);
        this.a = webView;
        webView.setBackgroundColor(-657421);
        this.a.setOverScrollMode(2);
        this.a.setScrollBarStyle(0);
        frameLayout.addView(this.a, new FrameLayout.LayoutParams(-1, -1));
        frameLayout.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() { // from class: t
            @Override // android.view.View.OnApplyWindowInsetsListener
            public final WindowInsets onApplyWindowInsets(View view, WindowInsets windowInsets) {
                int i3 = MainActivity.r;
                MainActivity.this.a.setPadding(windowInsets.getSystemWindowInsetLeft(), windowInsets.getSystemWindowInsetTop(), windowInsets.getSystemWindowInsetRight(), windowInsets.getSystemWindowInsetBottom());
                return windowInsets;
            }
        });
        setContentView(frameLayout);
        b();
        if (i >= 26) {
            NotificationChannel notificationChannel = new NotificationChannel("active_routine_v2", getString(R.string.lockscreen_channel_name), 3);
            notificationChannel.setDescription(getString(R.string.lockscreen_channel_description));
            notificationChannel.setLockscreenVisibility(0);
            notificationChannel.setSound(null, null);
            notificationChannel.enableVibration(false);
            notificationChannel.enableLights(false);
            ((NotificationManager) getSystemService(NotificationManager.class)).createNotificationChannel(notificationChannel);
        }
        this.a.loadUrl("https://appassets.androidplatform.net/assets/Rutinitas.html");
        g();
    }

    @Override // android.app.Activity
    public final void onDestroy() {
        if (Build.VERSION.SDK_INT >= 33 && this.c != null) {
            getOnBackInvokedDispatcher().unregisterOnBackInvokedCallback(this.c);
            this.c = null;
            this.d = false;
        }
        ValueCallback valueCallback = this.e;
        if (valueCallback != null) {
            valueCallback.onReceiveValue(null);
        }
        WebView webView = this.a;
        if (webView != null) {
            webView.removeJavascriptInterface("RutinitasAndroid");
            this.a.stopLoading();
            this.a.destroy();
        }
        super.onDestroy();
    }

    @Override // android.app.Activity
    public final void onRequestPermissionsResult(int i, String[] strArr, int[] iArr) {
        String str;
        super.onRequestPermissionsResult(i, strArr, iArr);
        if (i != 4101) {
            if (i == 4102 && checkSelfPermission("android.permission.POST_NOTIFICATIONS") == 0) {
                f();
                return;
            }
            return;
        }
        boolean z = checkSelfPermission("android.permission.ACCESS_FINE_LOCATION") == 0 || checkSelfPermission("android.permission.ACCESS_COARSE_LOCATION") == 0;
        GeolocationPermissions.Callback callback = this.f;
        if (callback != null && (str = this.g) != null) {
            callback.invoke(str, z, false);
        }
        this.f = null;
        this.g = null;
    }

    @Override // android.app.Activity
    public final void onResume() {
        super.onResume();
        boolean z = Build.VERSION.SDK_INT < 33 || checkSelfPermission("android.permission.POST_NOTIFICATIONS") == 0;
        NotificationManager notificationManager = (NotificationManager) getSystemService(NotificationManager.class);
        if (this.n && this.j != null && c().getBoolean("notification_enabled", true) && z && notificationManager != null && notificationManager.areNotificationsEnabled()) {
            f();
        }
    }
}
