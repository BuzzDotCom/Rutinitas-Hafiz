package com.rutinitas.hafiz.web;

import android.content.ActivityNotFoundException;
import android.net.Uri;
import android.util.Log;
import android.webkit.ConsoleMessage;
import android.webkit.GeolocationPermissions;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebView;
import android.widget.Toast;
import com.rutinitas.hafiz.MainActivity;

/* JADX INFO: compiled from: r8-map-id-5c458ee2a56990e4d9e55d0fb0827a3bd74b6ca0376d690a22b39c4bf5556454 */
/* JADX INFO: loaded from: classes.dex */
public final class RutinitasWebChromeClient extends WebChromeClient {
    public final /* synthetic */ MainActivity a;

    public RutinitasWebChromeClient(MainActivity mainActivity) {
        this.a = mainActivity;
    }

    @Override // android.webkit.WebChromeClient
    public final void onGeolocationPermissionsShowPrompt(String str, GeolocationPermissions.Callback callback) {
        String str2;
        Uri uri = Uri.parse(str);
        boolean z = "https".equals(uri.getScheme()) && "appassets.androidplatform.net".equals(uri.getHost()) && (uri.getPort() == -1 || uri.getPort() == 443);
        StringBuilder sb = new StringBuilder("Geolocation request: origin=");
        sb.append(str);
        sb.append(", appPermission=");
        int i = MainActivity.r;
        MainActivity mainActivity = this.a;
        sb.append(mainActivity.checkSelfPermission("android.permission.ACCESS_FINE_LOCATION") == 0);
        Log.d("RutinitasAndroid", sb.toString());
        if (!z) {
            callback.invoke(str, false, false);
            return;
        }
        mainActivity.geoOrigin = str;
        mainActivity.geoCallback = callback;
        if (mainActivity.checkSelfPermission("android.permission.ACCESS_FINE_LOCATION") != 0) {
            mainActivity.requestPermissions(new String[]{"android.permission.ACCESS_FINE_LOCATION", "android.permission.ACCESS_COARSE_LOCATION"}, 4101);
            return;
        }
        GeolocationPermissions.Callback callback2 = mainActivity.geoCallback;
        if (callback2 != null && (str2 = mainActivity.geoOrigin) != null) {
            callback2.invoke(str2, true, false);
        }
        mainActivity.geoCallback = null;
        mainActivity.geoOrigin = null;
    }

    @Override // android.webkit.WebChromeClient
    public final boolean onShowFileChooser(WebView webView, ValueCallback valueCallback, WebChromeClient.FileChooserParams fileChooserParams) {
        MainActivity mainActivity = this.a;
        ValueCallback valueCallback2 = mainActivity.filePathCallback;
        if (valueCallback2 != null) {
            valueCallback2.onReceiveValue(null);
        }
        mainActivity.filePathCallback = valueCallback;
        try {
            mainActivity.startActivityForResult(fileChooserParams.createIntent(), 4103);
            return true;
        } catch (ActivityNotFoundException unused) {
            mainActivity.filePathCallback = null;
            valueCallback.onReceiveValue(null);
            Toast.makeText(
                    mainActivity,
                    MainActivity.pickText(mainActivity, "Tidak ada pemilih berkas yang tersedia.", "No file picker available."),
                    Toast.LENGTH_SHORT
            ).show();
            return false;
        }
    }

    @Override // android.webkit.WebChromeClient
    public final boolean onConsoleMessage(ConsoleMessage consoleMessage) {
        if (consoleMessage != null) {
            String msg = consoleMessage.message();
            if (msg != null && msg.startsWith("[PERF]")) {
                Log.i("RutinitasPerf", msg);
                return true;
            }
        }
        return super.onConsoleMessage(consoleMessage);
    }
}
