package com.rutinitas.hafiz.web;

import android.app.ActivityManager;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.util.Log;
import android.view.ViewGroup;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.widget.FrameLayout;
import android.widget.Toast;
import androidx.webkit.WebViewClientCompat;
import com.rutinitas.hafiz.MainActivity;

import defpackage.o0;
import java.util.Collections;
import java.util.Locale;
import java.util.Set;

/* JADX INFO: compiled from: r8-map-id-5c458ee2a56990e4d9e55d0fb0827a3bd74b6ca0376d690a22b39c4bf5556454 */
/* JADX INFO: loaded from: classes.dex */
public final class RutinitasWebViewClient extends WebViewClientCompat {
    // [SECURITY-EXTERNAL-ALLOWLIST] Keep in sync with external attribution links in src/index.html.
    // Replaces legacy tanzil.net so tapping QUL attribution (https://qul.tarteel.ai/) opens in browser.
    private static final Set<String> ALLOWED_EXTERNAL_HOSTS = Collections.singleton("qul.tarteel.ai");

    public final /* synthetic */ o0 b;
    public final /* synthetic */ MainActivity c;

    public static boolean isAllowedExternalUri(Uri url) {
        if (url == null || !"https".equalsIgnoreCase(url.getScheme())) {
            return false;
        }
        String host = url.getHost();
        if (host == null || !ALLOWED_EXTERNAL_HOSTS.contains(host.toLowerCase(Locale.ROOT))) {
            return false;
        }
        return (url.getPort() == -1 || url.getPort() == 443) && url.getUserInfo() == null;
    }

    public RutinitasWebViewClient(MainActivity mainActivity, o0 o0Var) {
        this.b = o0Var;
        this.c = mainActivity;
    }

    @Override // android.webkit.WebViewClient
    public final void onPageFinished(WebView webView, String str) {
        super.onPageFinished(webView, str);
        if (MainActivity.isAppAssetUri(Uri.parse(str))) {
            MainActivity mainActivity = this.c;
            ActivityManager activityManager = (ActivityManager) mainActivity.getSystemService(ActivityManager.class);
            boolean z = true;
            boolean z2 = activityManager == null || activityManager.isLowRamDevice() || activityManager.getMemoryClass() <= 128;
            if (activityManager != null && !activityManager.isLowRamDevice() && activityManager.getMemoryClass() > 256) {
                z = false;
            }
            webView.evaluateJavascript("document.documentElement.classList.add('android-webview');document.documentElement.classList.toggle('mid-low-device', " + z + ");document.documentElement.classList.toggle('low-end-device', " + z2 + ")", null);
            if (Build.VERSION.SDK_INT >= 33) {
                webView.post(mainActivity::registerBackCallback);
            }
        }
    }

    @Override // android.webkit.WebViewClient
    public final boolean onRenderProcessGone(WebView webView, RenderProcessGoneDetail renderProcessGoneDetail) {
        Log.w("RutinitasAndroid", "WebView renderer stopped; rebuilding the local app view.");
        ViewGroup viewGroup = (ViewGroup) webView.getParent();
        if (viewGroup != null) {
            viewGroup.removeView(webView);
        }
        webView.destroy();
        MainActivity mainActivity = this.c;
        if (webView == mainActivity.webView && mainActivity.rootContainer != null && !mainActivity.isFinishing()) {
            WebView webView2 = new WebView(mainActivity);
            mainActivity.webView = webView2;
            webView2.setBackgroundColor(mainActivity.isDarkTheme ? -15788526 : -657421);
            mainActivity.webView.setOverScrollMode(2);
            mainActivity.webView.setScrollBarStyle(0);
            mainActivity.rootContainer.addView(mainActivity.webView, new FrameLayout.LayoutParams(-1, -1));
            mainActivity.rootContainer.requestApplyInsets();
            mainActivity.setupWebView();
            mainActivity.webView.loadUrl("https://appassets.androidplatform.net/assets/Rutinitas.html");
        }
        return true;
    }

    @Override // android.webkit.WebViewClient
    public final WebResourceResponse shouldInterceptRequest(WebView webView, WebResourceRequest webResourceRequest) {
        return this.b.a(webResourceRequest.getUrl());
    }

    @Override // android.webkit.WebViewClient, org.chromium.support_lib_boundary.WebViewClientBoundaryInterface
    public final boolean shouldOverrideUrlLoading(WebView webView, WebResourceRequest webResourceRequest) {
        MainActivity mainActivity = this.c;
        Uri url = webResourceRequest.getUrl();
        if (MainActivity.isAppAssetUri(url)) {
            return false;
        }
        if (!isAllowedExternalUri(url)) {
            return true;
        }
        try {
            mainActivity.startActivity(new Intent("android.intent.action.VIEW", url));
            return true;
        } catch (ActivityNotFoundException unused) {
            Toast.makeText(mainActivity, "Browser tidak tersedia", 0).show();
            return true;
        }
    }

    @Override // android.webkit.WebViewClient
    public final WebResourceResponse shouldInterceptRequest(WebView webView, String str) {
        return this.b.a(Uri.parse(str));
    }
}
