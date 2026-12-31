package com.rutinitas.hafiz;

import android.annotation.SuppressLint;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.drawable.ColorDrawable;
import android.media.AudioManager;
import android.media.SoundPool;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.SoundEffectConstants;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import androidx.activity.ComponentActivity;
import com.rutinitas.hafiz.ui.compose.ComposeHost;
import com.rutinitas.hafiz.web.RutinitasAssetLoader;
import com.rutinitas.hafiz.web.RutinitasWebViewClient;
import java.io.File;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

/**
 * On-demand lightweight WebView Activity for the existing Qur'an Mushaf reader.
 * - Suppresses web app onboarding (native onboarding is authoritative).
 * - Hides the duplicate web bottom navbar and mounts the EXACT native Compose FloatingBottomNav
 *   so icons NEVER morph native -> web.
 * - Returns EXTRA_NEXT_TAB when the user taps another tab (e.g. Schedule -> Reader -> Hifz).
 * - Destroys WebView cleanly on finish() so Home / Launcher uses ZERO WebView RAM.
 */
public final class QuranReaderActivity extends ComponentActivity {
    public static final String EXTRA_TARGET_JSON = "extra_quran_target_json";
    public static final String EXTRA_NEXT_TAB = "extra_next_tab";
    private static final String PREFS_QURAN = "rutinitas_quran_prefs";
    private static final String KEY_PREFS_JSON = "quran_prefs_json";
    private static final String QURAN_PREFS_STORAGE_KEY = "rutin_quran_prefs_v1";
    private static final String APP_STATE_STORAGE_KEY = "rutin_hifz_state_v10";

    private WebView webView;
    private RutinitasAssetLoader assetLoader;
    private String initialTargetJson = "{}";
    private String themePref = "system";
    private String lang = "id";
    private String tapFeedbackMode = "haptic";
    private boolean isDarkTheme = false;
    private int bottomNavHeightPx = 0;
    private int statusBarTopPx = 0;
    private int navBarBottomPx = 0;
    private View nativeBottomNav;
    private SoundPool tapSoundPool;
    private int tapSoundIdPrimary = 0;
    private int tapSoundIdSecondary = 0;
    private boolean tapSoundLoadedPrimary = false;
    private boolean tapSoundLoadedSecondary = false;
    private long lastTapSoundMs = 0L;
    private long lastTapHapticMs = 0L;
    private boolean hifzDockOpen = false;
    private boolean readerRevealed = false;
    private final Object tapSoundLock = new Object();
    private ExecutorService tapAudioExecutor;

    private void initReaderTapSoundPool() {
        final ExecutorService exec = Executors.newSingleThreadExecutor(r -> new Thread(r, "rutinitas-reader-tap"));
        this.tapAudioExecutor = exec;
        final SoundPool pool = new SoundPool.Builder()
                .setMaxStreams(3)
                .setAudioAttributes(MainActivity.buildTapAudioAttributes())
                .build();
        pool.setOnLoadCompleteListener((soundPool, sampleId, status) -> {
            if (status == 0) {
                synchronized (this.tapSoundLock) {
                    if (this.tapSoundPool == soundPool) {
                        if (sampleId == this.tapSoundIdPrimary) this.tapSoundLoadedPrimary = true;
                        else if (sampleId == this.tapSoundIdSecondary) this.tapSoundLoadedSecondary = true;
                    }
                }
            }
        });
        synchronized (this.tapSoundLock) {
            this.tapSoundPool = pool;
        }
        exec.execute(() -> {
            try {
                int sampleRate = MainActivity.resolvePreferredTapSampleRate(this);
                File pWav = MainActivity.writeWavFileAtomic(
                        this,
                        "rutinitas_tap_primary_v4_" + sampleRate + ".wav",
                        MainActivity.synthesizeTapClickPcm(sampleRate, 0.98),
                        sampleRate
                );
                File sWav = MainActivity.writeWavFileAtomic(
                        this,
                        "rutinitas_tap_secondary_v4_" + sampleRate + ".wav",
                        MainActivity.synthesizeTapClickPcm(sampleRate, 1.05),
                        sampleRate
                );
                synchronized (this.tapSoundLock) {
                    if (this.tapSoundPool == pool && !isFinishing() && !isDestroyed()) {
                        this.tapSoundIdPrimary = pool.load(pWav.getAbsolutePath(), 1);
                        this.tapSoundIdSecondary = pool.load(sWav.getAbsolutePath(), 1);
                    }
                }
            } catch (Exception ignored) {
            }
        });
    }

    private void applyReaderLockScreenFlags() {
        boolean lockEnabled = getSharedPreferences("routine_surfaces", MODE_PRIVATE)
                .getBoolean("lockscreen_enabled", false);
        int legacyFlags = WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON;
        if (Build.VERSION.SDK_INT >= 27) {
            setShowWhenLocked(lockEnabled);
            setTurnScreenOn(lockEnabled);
        } else if (lockEnabled) {
            getWindow().addFlags(legacyFlags);
        } else {
            getWindow().clearFlags(legacyFlags);
        }
    }

    private void triggerReaderTapFeedback(String overrideMode, boolean isPrimary) {
        String mode = (overrideMode != null && !overrideMode.trim().isEmpty()) ? overrideMode : this.tapFeedbackMode;
        if (mode == null || "off".equals(mode)) {
            return;
        }
        boolean wantHaptic = "haptic".equals(mode) || "both".equals(mode);
        boolean wantSound = "sound".equals(mode) || "both".equals(mode);
        long nowMs = SystemClock.elapsedRealtime();

        if (wantHaptic) {
            boolean allowHaptic;
            synchronized (this.tapSoundLock) {
                allowHaptic = (nowMs - this.lastTapHapticMs) >= 24L;
                if (allowHaptic) this.lastTapHapticMs = nowMs;
            }
            if (allowHaptic) {
                int code = isPrimary
                        ? HapticFeedbackConstants.KEYBOARD_TAP
                        : (Build.VERSION.SDK_INT >= 21 ? HapticFeedbackConstants.CLOCK_TICK : HapticFeedbackConstants.KEYBOARD_TAP);
                runOnUiThread(() -> {
                    View target = this.webView != null ? this.webView : this.nativeBottomNav;
                    if (target != null) {
                        target.performHapticFeedback(code, HapticFeedbackConstants.FLAG_IGNORE_VIEW_SETTING);
                    }
                });
            }
        }
        if (wantSound) {
            boolean played = false;
            synchronized (this.tapSoundLock) {
                if ((nowMs - this.lastTapSoundMs) >= 16L) {
                    SoundPool pool = this.tapSoundPool;
                    int sampleId = isPrimary ? this.tapSoundIdPrimary : this.tapSoundIdSecondary;
                    boolean loaded = isPrimary ? this.tapSoundLoadedPrimary : this.tapSoundLoadedSecondary;
                    if (pool != null && loaded && sampleId != 0) {
                        float vol = isPrimary ? 0.72f : 0.58f;
                        int stream = pool.play(sampleId, vol, vol, 1, 0, 1.0f);
                        if (stream != 0) {
                            this.lastTapSoundMs = nowMs;
                            played = true;
                        }
                    }
                } else {
                    played = true;
                }
            }
            if (!played) {
                AudioManager am = (AudioManager) getSystemService(AUDIO_SERVICE);
                if (am != null) {
                    am.playSoundEffect(SoundEffectConstants.CLICK);
                }
            }
        }
    }

    private void triggerReaderTapFeedback(boolean isPrimary) {
        triggerReaderTapFeedback(this.tapFeedbackMode, isPrimary);
    }

    private void applyReaderInsetsCss() {
        if (this.webView == null) {
            return;
        }
        float density = getResources().getDisplayMetrics().density;
        if (density <= 0f) density = 1f;
        int navCssPx = Math.max(72, (int) Math.ceil(this.bottomNavHeightPx / density));
        int topCssPx = (int) Math.ceil(this.statusBarTopPx / density);
        int navBarBottomCssPx = (int) Math.ceil(this.navBarBottomPx / density);
        int dockBottomCss = navBarBottomCssPx + 10;
        int shellPadBottom = navCssPx + 10;
        String css = "#languageOnboardingOverlay{display:none!important;visibility:hidden!important;pointer-events:none!important;}"
                + "#appBottomNav,.bottom-nav-dock{display:none!important;visibility:hidden!important;pointer-events:none!important;}"
                + ".quran-reader{top:" + topCssPx + "px!important;}"
                + ".quran-hifz-dock{bottom:" + dockBottomCss + "px!important;z-index:80!important;}"
                + ".quran-reader-shell{padding-bottom:" + shellPadBottom + "px!important;}";
        String js = "(function(){"
                + "var st=document.getElementById('nativeReaderShellStyle');"
                + "if(!st){st=document.createElement('style');st.id='nativeReaderShellStyle';document.head.appendChild(st);}"
                + "st.textContent=" + JSONObject.quote(css) + ";"
                + "var syncDock=function(){var d=document.getElementById('quranHifzDock');"
                + "var isOpen=!!(d&&!d.classList.contains('hidden'));"
                + "document.documentElement.classList.toggle('native-hifz-dock-open',isOpen);"
                + "if(window.RutinitasQuranHost&&typeof window.RutinitasQuranHost.setHifzDockOpen==='function'){"
                + "window.RutinitasQuranHost.setHifzDockOpen(isOpen);}};"
                + "syncDock();"
                + "if(!window.__nativeDockObserverBound){var dock=document.getElementById('quranHifzDock');"
                + "if(dock&&window.MutationObserver){window.__nativeDockObserverBound=true;"
                + "new MutationObserver(syncDock).observe(dock,{attributes:true,attributeFilter:['class','aria-hidden']});}}"
                + "})();";
        this.webView.evaluateJavascript(js, null);
    }

    private void revealReaderContent() {
        if (this.readerRevealed || this.webView == null) {
            return;
        }
        this.readerRevealed = true;
        this.webView.animate().alpha(1f).setDuration(140L).start();
    }

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        if (Build.VERSION.SDK_INT >= 34) {
            overrideActivityTransition(OVERRIDE_TRANSITION_OPEN, 0, 0);
            overrideActivityTransition(OVERRIDE_TRANSITION_CLOSE, 0, 0);
        }
        super.onCreate(savedInstanceState);
        applyReaderLockScreenFlags();
        initReaderTapSoundPool();
        String extra = getIntent() != null ? getIntent().getStringExtra(EXTRA_TARGET_JSON) : null;
        if (extra != null && !extra.trim().isEmpty()) {
            this.initialTargetJson = extra;
        }
        try {
            JSONObject t = new JSONObject(this.initialTargetJson);
            this.themePref = t.optString("themePreference", "system");
            this.lang = "en".equals(t.optString("lang", "id")) ? "en" : "id";
            this.tapFeedbackMode = t.optString("tapFeedbackMode", "haptic");
        } catch (Exception ignored) {
        }
        if ("dark".equals(this.themePref)) {
            this.isDarkTheme = true;
        } else if ("light".equals(this.themePref)) {
            this.isDarkTheme = false;
        } else {
            this.isDarkTheme = (getResources().getConfiguration().uiMode & 48) == 32;
        }

        int bgColor = this.isDarkTheme ? MainActivity.COLOR_BG_DARK : MainActivity.COLOR_BG_LIGHT;
        getWindow().setBackgroundDrawable(new ColorDrawable(bgColor));
        getWindow().setStatusBarColor(bgColor);
        getWindow().setNavigationBarColor(bgColor);
        if (Build.VERSION.SDK_INT >= 23) {
            View decor = getWindow().getDecorView();
            int flags = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            if (Build.VERSION.SDK_INT >= 26) {
                flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            }
            int cur = decor.getSystemUiVisibility();
            decor.setSystemUiVisibility(this.isDarkTheme ? (cur & ~flags) : (cur | flags));
        }

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(bgColor);
        this.assetLoader = new RutinitasAssetLoader(this);
        this.webView = new WebView(this);
        this.webView.setBackgroundColor(bgColor);
        this.webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        this.webView.getSettings().setJavaScriptEnabled(true);
        this.webView.getSettings().setDomStorageEnabled(true);
        this.webView.getSettings().setDatabaseEnabled(true);
        this.webView.getSettings().setAllowFileAccess(false);
        this.webView.getSettings().setAllowContentAccess(false);
        this.webView.getSettings().setSupportZoom(false);
        this.webView.getSettings().setBuiltInZoomControls(false);
        this.webView.getSettings().setTextZoom(100);
        this.webView.setAlpha(0f);
        this.webView.addJavascriptInterface(new ReaderHostBridge(), "RutinitasQuranHost");
        this.webView.addJavascriptInterface(new ReaderAndroidShim(), "RutinitasAndroid");
        this.webView.setWebChromeClient(new WebChromeClient());
        this.webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return assetLoader.shouldInterceptRequest(request.getUrl());
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, String url) {
                return assetLoader.shouldInterceptRequest(Uri.parse(url));
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (MainActivity.isAppAssetUri(url)) {
                    return false;
                }
                if (RutinitasWebViewClient.isAllowedExternalUri(url)) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, url));
                    } catch (ActivityNotFoundException ignored) {
                        if (webView != null) {
                            String msg = "en".equals(lang) ? "No browser available" : "Browser tidak tersedia";
                            webView.evaluateJavascript("(function(){var el=document.getElementById('quranSearchFeedback');if(el){el.textContent=" + JSONObject.quote(msg) + ";el.classList.remove('hidden');}})();", null);
                        }
                    }
                }
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                if (!MainActivity.isAppAssetUri(Uri.parse(url))) {
                    return;
                }
                injectInitialPrefsAndOpenQuran(view);
            }
        });

        root.addView(this.webView, new FrameLayout.LayoutParams(-1, -1));

        // Mount exact native Compose FloatingBottomNav overlay so icons NEVER morph native -> web!
        this.nativeBottomNav = ComposeHost.createReaderBottomNavView(
                this,
                this.themePref,
                "en".equals(this.lang),
                isPrimary -> {
                    triggerReaderTapFeedback(isPrimary);
                    return kotlin.Unit.INSTANCE;
                },
                tabName -> {
                    persistQuranPrefsFromWebView();
                    Intent res = new Intent();
                    res.putExtra(EXTRA_NEXT_TAB, tabName);
                    setResult(RESULT_OK, res);
                    finish();
                    return kotlin.Unit.INSTANCE;
                }
        );
        this.nativeBottomNav.addOnLayoutChangeListener((v, l, t, r, b, ol, ot, or, ob) -> {
            int h = b - t;
            if (h > 0 && h != this.bottomNavHeightPx) {
                this.bottomNavHeightPx = h;
                applyReaderInsetsCss();
            }
        });
        FrameLayout.LayoutParams navLp = new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.WRAP_CONTENT
        );
        navLp.gravity = Gravity.BOTTOM;
        root.addView(this.nativeBottomNav, navLp);

        root.setOnApplyWindowInsetsListener((v, insets) -> {
            this.statusBarTopPx = insets.getSystemWindowInsetTop();
            this.navBarBottomPx = insets.getSystemWindowInsetBottom();
            applyReaderInsetsCss();
            return insets;
        });
        setContentView(root);
        this.webView.loadUrl("https://appassets.androidplatform.net/assets/Rutinitas.html?quranOnly=1");
        new Handler(Looper.getMainLooper()).postDelayed(this::revealReaderContent, 500L);
    }

    private void injectInitialPrefsAndOpenQuran(WebView view) {
        SharedPreferences prefs = getSharedPreferences(PREFS_QURAN, MODE_PRIVATE);
        String savedQuranPrefs = prefs.getString(KEY_PREFS_JSON, "");
        String js = "(function(){"
                + "try{"
                // 1. Suppress web onboarding modal & duplicate web bottom navbar inside Reader Activity!
                + "var st=document.getElementById('nativeReaderShellStyle');"
                + "if(!st){st=document.createElement('style');st.id='nativeReaderShellStyle';"
                + "st.textContent='#languageOnboardingOverlay{display:none!important;visibility:hidden!important;pointer-events:none!important;}#appBottomNav,.bottom-nav-dock{display:none!important;visibility:hidden!important;pointer-events:none!important;}';"
                + "document.head.appendChild(st);}"
                // 2. Ensure localStorage appState has languageSelected=true & matching lang/theme
                + "var curRaw=localStorage.getItem(" + JSONObject.quote(APP_STATE_STORAGE_KEY) + ");"
                + "var stObj=curRaw?JSON.parse(curRaw):{};"
                + "stObj.languageSelected=true;"
                + "stObj.language=" + JSONObject.quote(this.lang) + ";"
                + "stObj.themePreference=" + JSONObject.quote(this.themePref) + ";"
                + "localStorage.setItem(" + JSONObject.quote(APP_STATE_STORAGE_KEY) + ",JSON.stringify(stObj));"
                // 3. Restore quranPrefs & inject native target highlight
                + "var saved=" + JSONObject.quote(savedQuranPrefs) + ";"
                + "if(saved){localStorage.setItem(" + JSONObject.quote(QURAN_PREFS_STORAGE_KEY) + ",saved);}"
                + "var tgt=" + JSONObject.quote(this.initialTargetJson) + ";"
                + "window.__NATIVE_QURAN_TARGET__=tgt?JSON.parse(tgt):null;"
                + "if(window.__NATIVE_QURAN_TARGET__&&window.__NATIVE_QURAN_TARGET__.themePreference){"
                + "var tp=window.__NATIVE_QURAN_TARGET__.themePreference;"
                + "if(tp==='dark'||tp==='light'){document.documentElement.setAttribute('data-theme',tp);}"
                + "}"
                + "}catch(e){}"
                + "var tryOpen=function(tries){"
                + "var btn=document.querySelector('[data-nav-view=\"quran\"]');"
                + "var ob=document.getElementById('languageOnboardingOverlay');"
                + "if(ob){ob.classList.add('hidden');ob.setAttribute('aria-hidden','true');}"
                + "if(btn){btn.click();setTimeout(function(){window.__QURAN_READER_READY__=true;if(window.RutinitasQuranHost&&window.RutinitasQuranHost.onReaderReady){window.RutinitasQuranHost.onReaderReady();}},120);}"
                + "else if(tries<25){setTimeout(function(){tryOpen(tries+1);},80);}"
                + "};"
                + "tryOpen(0);"
                + "})();";
        view.evaluateJavascript(js, v -> applyReaderInsetsCss());
    }

    private void persistQuranPrefsFromWebView() {
        if (this.webView == null) {
            return;
        }
        String js = "(function(){try{return localStorage.getItem(" + JSONObject.quote(QURAN_PREFS_STORAGE_KEY) + ")||'';}catch(e){return '';}})()";
        this.webView.evaluateJavascript(js, value -> {
            if (value == null || "null".equals(value)) {
                return;
            }
            try {
                String unquoted = new JSONObject("{\"v\":" + value + "}").optString("v", "");
                if (!unquoted.isEmpty()) {
                    getSharedPreferences(PREFS_QURAN, MODE_PRIVATE)
                            .edit()
                            .putString(KEY_PREFS_JSON, unquoted)
                            .apply();
                }
            } catch (Exception ignored) {
            }
        });
    }

    @Override
    public void onBackPressed() {
        if (this.webView == null) {
            finish();
            return;
        }
        this.webView.evaluateJavascript("window.__onAndroidBack ? window.__onAndroidBack() : 'exit'", res -> {
            persistQuranPrefsFromWebView();
            if (res == null || "\"exit\"".equals(res) || "\"closed\"".equals(res)) {
                finish();
            }
        });
    }

    @Override
    protected void onResume() {
        super.onResume();
        applyReaderLockScreenFlags();
    }

    @Override
    protected void onPause() {
        persistQuranPrefsFromWebView();
        super.onPause();
    }

    @Override
    public void finish() {
        super.finish();
        if (Build.VERSION.SDK_INT < 34) {
            overridePendingTransition(0, 0);
        }
    }

    @Override
    protected void onDestroy() {
        if (this.webView != null) {
            try {
                this.webView.removeJavascriptInterface("RutinitasQuranHost");
                this.webView.removeJavascriptInterface("RutinitasAndroid");
                this.webView.stopLoading();
                this.webView.destroy();
            } catch (Exception ignored) {
            }
            this.webView = null;
        }
        synchronized (this.tapSoundLock) {
            if (this.tapSoundPool != null) {
                try {
                    this.tapSoundPool.release();
                } catch (Exception ignored) {
                }
                this.tapSoundPool = null;
            }
        }
        if (this.tapAudioExecutor != null) {
            this.tapAudioExecutor.shutdownNow();
            this.tapAudioExecutor = null;
        }
        super.onDestroy();
    }

    public final class ReaderAndroidShim {
        @JavascriptInterface
        public void triggerTapFeedback(String mode, boolean isPrimary) {
            triggerReaderTapFeedback(mode, isPrimary);
        }
    }

    public final class ReaderHostBridge {
        @JavascriptInterface
        public void saveQuranPrefs(String json) {
            if (json == null || json.trim().isEmpty()) {
                return;
            }
            getSharedPreferences(PREFS_QURAN, MODE_PRIVATE)
                    .edit()
                    .putString(KEY_PREFS_JSON, json)
                    .apply();
        }

        @JavascriptInterface
        public void setHifzDockOpen(boolean open) {
            runOnUiThread(() -> {
                if (hifzDockOpen == open || nativeBottomNav == null) {
                    return;
                }
                hifzDockOpen = open;
                nativeBottomNav.setVisibility(open ? View.GONE : View.VISIBLE);
            });
        }

        @JavascriptInterface
        public void onReaderReady() {
            runOnUiThread(QuranReaderActivity.this::revealReaderContent);
        }

        @JavascriptInterface
        public void closeReader() {
            runOnUiThread(() -> {
                persistQuranPrefsFromWebView();
                finish();
            });
        }
    }
}
