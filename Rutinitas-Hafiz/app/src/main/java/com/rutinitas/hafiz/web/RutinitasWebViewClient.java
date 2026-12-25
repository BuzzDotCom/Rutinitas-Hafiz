package com.rutinitas.hafiz.web;

import android.app.ActivityManager;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.util.Log;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import com.rutinitas.hafiz.MainActivity;

import java.util.Collections;
import java.util.Locale;
import java.util.Set;

public final class RutinitasWebViewClient extends WebViewClient {
    // [SECURITY-EXTERNAL-ALLOWLIST] Keep in sync with external attribution links in src/index.html.
    // Replaces legacy tanzil.net so tapping QUL attribution (https://qul.tarteel.ai/) opens in browser.
    private static final Set<String> ALLOWED_EXTERNAL_HOSTS = Collections.singleton("qul.tarteel.ai");

    private final RutinitasAssetLoader assetLoader;
    private final MainActivity c;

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

    public RutinitasWebViewClient(MainActivity mainActivity, RutinitasAssetLoader assetLoader) {
        this.assetLoader = assetLoader;
        this.c = mainActivity;
    }

    @Override // android.webkit.WebViewClient
    public final void onPageFinished(WebView webView, String str) {
        super.onPageFinished(webView, str);
        if (MainActivity.isAppAssetUri(Uri.parse(str))) {
            MainActivity mainActivity = this.c;
            ActivityManager activityManager = (ActivityManager) mainActivity.getSystemService(ActivityManager.class);
            int memoryClass = activityManager != null ? activityManager.getMemoryClass() : 0;
            int largeMemoryClass = activityManager != null ? activityManager.getLargeMemoryClass() : 0;
            boolean isLowRam = activityManager == null || activityManager.isLowRamDevice();
            float refreshRateHz = 60.0f;
            try {
                if (Build.VERSION.SDK_INT >= 30 && mainActivity.getDisplay() != null) {
                    refreshRateHz = mainActivity.getDisplay().getRefreshRate();
                } else {
                    WindowManager wm = (WindowManager) mainActivity.getSystemService(Context.WINDOW_SERVICE);
                    if (wm != null && wm.getDefaultDisplay() != null) {
                        refreshRateHz = wm.getDefaultDisplay().getRefreshRate();
                    }
                }
            } catch (Exception ignored) {
            }
            String js = "window.__ANDROID_DEVICE_METRICS__={memoryClass:" + memoryClass
                    + ",largeMemoryClass:" + largeMemoryClass
                    + ",isLowRam:" + isLowRam
                    + ",refreshRateHz:" + Math.round(refreshRateHz)
                    + "};if(window.__applyDevicePerformanceClass)window.__applyDevicePerformanceClass();";
            webView.evaluateJavascript(js, null);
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
            webView2.setBackgroundColor(mainActivity.isDarkTheme ? MainActivity.COLOR_BG_DARK : MainActivity.COLOR_BG_LIGHT);
            mainActivity.webView.setOverScrollMode(2);
            mainActivity.webView.setScrollBarStyle(0);
            mainActivity.rootContainer.addView(mainActivity.webView, new FrameLayout.LayoutParams(-1, -1));
            mainActivity.rootContainer.requestApplyInsets();
            mainActivity.setupWebView();
            mainActivity.webView.loadUrl("https://appassets.androidplatform.net/assets/Rutinitas.html");
        }
        return true;
    }

    @Override
    public final WebResourceResponse shouldInterceptRequest(WebView webView, WebResourceRequest webResourceRequest) {
        return this.assetLoader.shouldInterceptRequest(webResourceRequest.getUrl());
    }

    @Override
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
            Toast.makeText(
                    mainActivity,
                    MainActivity.pickText(mainActivity, "Browser tidak tersedia", "No browser available"),
                    Toast.LENGTH_SHORT
            ).show();
            return true;
        }
    }

    @Override
    public final WebResourceResponse shouldInterceptRequest(WebView webView, String str) {
        return this.assetLoader.shouldInterceptRequest(Uri.parse(str));
    }
}
