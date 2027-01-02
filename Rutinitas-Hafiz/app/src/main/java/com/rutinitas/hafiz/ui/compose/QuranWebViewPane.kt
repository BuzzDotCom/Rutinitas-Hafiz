package com.rutinitas.hafiz.ui.compose

import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import com.rutinitas.hafiz.MainActivity
import com.rutinitas.hafiz.web.RutinitasAssetLoader
import com.rutinitas.hafiz.web.RutinitasWebViewClient
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject
import kotlin.math.ceil

private const val PREFS_QURAN = "rutinitas_quran_prefs"
private const val KEY_PREFS_JSON = "quran_prefs_json"
private const val QURAN_PREFS_STORAGE_KEY = "rutinitas_quran_reader_v1"
private const val APP_STATE_STORAGE_KEY = "rutin_hifz_state_v10"

class QuranWebViewHolder(
    private val activity: MainActivity,
    private val onHifzDockChanged: (Boolean) -> Unit,
    private val onRendererGone: () -> Unit,
    private val onCloseRequested: () -> Unit
) {
    private val mainHandler = Handler(Looper.getMainLooper())
    private val assetLoader = RutinitasAssetLoader(activity)

    private var webView: WebView? = null
    private var pageLoaded = false
    private var revealed = false
    private var blockTouches = false
    private var bottomNavHeightPx = 0
    private var lastAppliedInsetsHeightPx = -1

    private var currentTargetJson = ""
    private var hasRealTarget = false
    private var pendingOpenRequest = false
    private var pendingJumpOverrideJson: String? = null
    private var currentThemePref = "system"
    private var currentLang = "id"
    private var currentTapMode = "haptic"

    @SuppressLint("SetJavaScriptEnabled", "AddJavascriptInterface", "ClickableViewAccessibility")
    fun getOrCreateWebView(context: Context): WebView {
        webView?.let { return it }

        val dark = isDarkNow(currentThemePref)
        val bgColor = if (dark) MainActivity.COLOR_BG_DARK else MainActivity.COLOR_BG_LIGHT
        val wv = WebView(context).apply {
            setBackgroundColor(bgColor)
            overScrollMode = View.OVER_SCROLL_NEVER
            alpha = 0f
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.databaseEnabled = true
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            settings.setSupportZoom(false)
            settings.builtInZoomControls = false
            settings.textZoom = 100
            if (Build.VERSION.SDK_INT >= 26) {
                setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false)
            }
            setOnTouchListener { _, ev ->
                blockTouches && ev.actionMasked != MotionEvent.ACTION_CANCEL
            }
            addJavascriptInterface(HostBridge(), "RutinitasQuranHost")
            addJavascriptInterface(AndroidShim(), "RutinitasAndroid")
            webChromeClient = WebChromeClient()
            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(
                    view: WebView,
                    request: WebResourceRequest
                ): WebResourceResponse? = assetLoader.shouldInterceptRequest(request.url)

                @Deprecated("Deprecated in Java")
                override fun shouldInterceptRequest(
                    view: WebView,
                    url: String
                ): WebResourceResponse? = assetLoader.shouldInterceptRequest(Uri.parse(url))

                override fun shouldOverrideUrlLoading(
                    view: WebView,
                    request: WebResourceRequest
                ): Boolean {
                    val url = request.url
                    if (MainActivity.isAppAssetUri(url)) return false
                    if (RutinitasWebViewClient.isAllowedExternalUri(url)) {
                        try {
                            activity.startActivity(Intent(Intent.ACTION_VIEW, url))
                        } catch (_: ActivityNotFoundException) {
                            activity.showUiToast(
                                if (currentLang == "en") "No browser available" else "Browser tidak tersedia",
                                false
                            )
                        }
                    }
                    return true
                }

                override fun onPageFinished(view: WebView, url: String) {
                    super.onPageFinished(view, url)
                    if (!MainActivity.isAppAssetUri(Uri.parse(url))) return
                    pageLoaded = true
                    lastAppliedInsetsHeightPx = -1
                    injectInitialAndOpen(view)
                }

                override fun onRenderProcessGone(
                    view: WebView,
                    detail: RenderProcessGoneDetail
                ): Boolean {
                    mainHandler.post {
                        destroy()
                        onRendererGone()
                    }
                    return true
                }
            }
            loadUrl("https://appassets.androidplatform.net/assets/Rutinitas.html?quranOnly=1")
        }
        webView = wv
        mainHandler.postDelayed({ revealContent() }, 450L)
        return wv
    }

    private fun isDarkNow(pref: String): Boolean = when (pref) {
        "dark" -> true
        "light" -> false
        else -> (activity.resources.configuration.uiMode and 48) == 32
    }

    fun openWithPayload(payloadJson: String, jumpOverrideJson: String? = null) {
        currentTargetJson = payloadJson
        hasRealTarget = payloadJson.isNotBlank() && payloadJson != "{}"
        pendingJumpOverrideJson = jumpOverrideJson
        pendingOpenRequest = true
        try {
            val obj = JSONObject(payloadJson)
            currentThemePref = obj.optString("themePreference", currentThemePref)
            currentLang = if (obj.optString("lang", currentLang) == "en") "en" else "id"
            currentTapMode = obj.optString("tapFeedbackMode", currentTapMode)
        } catch (_: Exception) {
        }
        val wv = webView ?: return
        val bgColor = if (isDarkNow(currentThemePref)) MainActivity.COLOR_BG_DARK else MainActivity.COLOR_BG_LIGHT
        wv.setBackgroundColor(bgColor)
        if (pageLoaded) {
            syncDynamicState(wv)
            dispatchNativeOpen(wv)
        }
    }

    fun syncThemeAndLang(themePref: String, lang: String, tapMode: String = currentTapMode) {
        currentThemePref = themePref
        currentLang = if (lang == "en") "en" else "id"
        currentTapMode = if (tapMode.isNotBlank()) tapMode else "haptic"
        val wv = webView ?: return
        val bgColor = if (isDarkNow(currentThemePref)) MainActivity.COLOR_BG_DARK else MainActivity.COLOR_BG_LIGHT
        wv.setBackgroundColor(bgColor)
        if (pageLoaded) {
            syncDynamicState(wv)
        }
    }

    fun updateBottomNavHeightPx(heightPx: Int) {
        if (heightPx <= 0 || heightPx == bottomNavHeightPx) return
        bottomNavHeightPx = heightPx
        if (pageLoaded) {
            applyInsetsCss()
        }
    }

    fun onEnter() {
        blockTouches = false
        webView?.let { wv ->
            wv.visibility = View.VISIBLE
            wv.onResume()
            if (pageLoaded) {
                if (lastAppliedInsetsHeightPx != bottomNavHeightPx) {
                    applyInsetsCss()
                }
                if (pendingOpenRequest && hasRealTarget) {
                    syncDynamicState(wv)
                    dispatchNativeOpen(wv)
                }
            }
        }
    }

    fun onLeaveStart() {
        blockTouches = true
        pendingOpenRequest = false
        pendingJumpOverrideJson = null
        persistPrefs()
    }

    fun onLeaveComplete() {
        webView?.let { wv ->
            if (pageLoaded) {
                wv.evaluateJavascript(
                    "if(window.__nativeCloseQuranReader){window.__nativeCloseQuranReader();}",
                    null
                )
            }
            wv.onPause()
            wv.visibility = View.GONE
        }
    }

    fun onHostPause() {
        persistPrefs()
        webView?.onPause()
    }

    fun onHostResume(isQuranTabActive: Boolean) {
        if (isQuranTabActive) {
            webView?.onResume()
        }
    }

    fun handleBack(onFinishToNative: () -> Unit) {
        val wv = webView
        if (wv == null || !pageLoaded) {
            onFinishToNative()
            return
        }
        val js = "(function(){" +
                "var res = window.__onAndroidBack ? window.__onAndroidBack() : 'exit';" +
                "var qr = document.getElementById('quranReader');" +
                "var readerOpen = !!(qr && !qr.classList.contains('hidden'));" +
                "return (res === 'exit' || !readerOpen) ? 'finish' : 'keep';" +
                "})()"
        wv.evaluateJavascript(js) { res ->
            if (res == null || "\"finish\"" == res) {
                persistPrefs()
                onFinishToNative()
            }
        }
    }

    fun persistPrefs() {
        val wv = webView ?: return
        val js = "(function(){try{return localStorage.getItem(${JSONObject.quote(QURAN_PREFS_STORAGE_KEY)})||'';}catch(e){return '';}})()"
        wv.evaluateJavascript(js) { value ->
            if (value == null || value == "null") return@evaluateJavascript
            try {
                val unquoted = JSONObject("{\"v\":$value}").optString("v", "")
                if (unquoted.isNotEmpty()) {
                    activity.getSharedPreferences(PREFS_QURAN, Context.MODE_PRIVATE)
                        .edit()
                        .putString(KEY_PREFS_JSON, unquoted)
                        .apply()
                }
            } catch (_: Exception) {
            }
        }
    }

    private fun applyInsetsCss() {
        val wv = webView ?: return
        lastAppliedInsetsHeightPx = bottomNavHeightPx
        val density = activity.resources.displayMetrics.density.coerceAtLeast(1f)
        // Subtract the 24.dp transparent fade header above FloatingBottomNav so the reader stays full height
        val pillClearanceDp = maxOf(68, ceil(bottomNavHeightPx / density).toInt() - 24)
        val dockBottomCss = 10
        val shellPadBottom = pillClearanceDp + 10
        // Parent Compose Box already applies WindowInsets.safeDrawing, so top is 0px!
        val css = "#languageOnboardingOverlay{display:none!important;visibility:hidden!important;pointer-events:none!important;}" +
                "#appBottomNav,.bottom-nav-dock{display:none!important;visibility:hidden!important;pointer-events:none!important;}" +
                ".quran-reader{top:0px!important;}" +
                ".quran-hifz-dock{bottom:${dockBottomCss}px!important;z-index:80!important;}" +
                ".quran-reader-shell{padding-bottom:${shellPadBottom}px!important;}" +
                "#quranSearchOverlay{position:fixed!important;inset:0!important;align-items:flex-start!important;justify-content:center!important;padding:24px 12px 12px!important;overflow-y:auto!important;}" +
                ".quran-search-modal{width:100%!important;max-width:24rem!important;height:auto!important;max-height:calc(100% - 36px)!important;overflow-y:auto!important;flex:0 1 auto!important;margin:0 auto!important;}" +
                "[data-i18n=\"quran.backHome\"]{display:none!important;}"
        val js = "(function(){" +
                "var st=document.getElementById('nativeReaderShellStyle');" +
                "if(!st){st=document.createElement('style');st.id='nativeReaderShellStyle';document.head.appendChild(st);}" +
                "st.textContent=${JSONObject.quote(css)};" +
                "var syncDock=function(){" +
                "var d=document.getElementById('quranHifzDock');" +
                "var s=document.getElementById('quranSearchOverlay');" +
                "var isOpen=!!(d&&!d.classList.contains('hidden'))||!!(s&&!s.classList.contains('hidden'));" +
                "document.documentElement.classList.toggle('native-hifz-dock-open',isOpen);" +
                "if(window.RutinitasQuranHost&&typeof window.RutinitasQuranHost.setHifzDockOpen==='function'){" +
                "window.RutinitasQuranHost.setHifzDockOpen(isOpen);}};" +
                "syncDock();" +
                "if(!window.__nativeDockObserverBound&&window.MutationObserver){" +
                "window.__nativeDockObserverBound=true;" +
                "var obs=new MutationObserver(syncDock);" +
                "var dock=document.getElementById('quranHifzDock');" +
                "var search=document.getElementById('quranSearchOverlay');" +
                "if(dock){obs.observe(dock,{attributes:true,attributeFilter:['class','aria-hidden']});}" +
                "if(search){obs.observe(search,{attributes:true,attributeFilter:['class','aria-hidden']});}" +
                "}" +
                "})();"
        wv.evaluateJavascript(js, null)
    }

    private fun revealContent() {
        if (revealed) return
        val wv = webView ?: return
        revealed = true
        wv.animate().alpha(1f).setDuration(120L).start()
    }

    private fun injectInitialAndOpen(wv: WebView) {
        val prefs = activity.getSharedPreferences(PREFS_QURAN, Context.MODE_PRIVATE)
        val savedQuranPrefs = prefs.getString(KEY_PREFS_JSON, "") ?: ""
        val js = "(function(){" +
                "try{" +
                "var st=document.getElementById('nativeReaderShellStyle');" +
                "if(!st){st=document.createElement('style');st.id='nativeReaderShellStyle';" +
                "st.textContent='#languageOnboardingOverlay{display:none!important;visibility:hidden!important;pointer-events:none!important;}#appBottomNav,.bottom-nav-dock{display:none!important;visibility:hidden!important;pointer-events:none!important;}';" +
                "document.head.appendChild(st);}" +
                "var curRaw=localStorage.getItem(${JSONObject.quote(APP_STATE_STORAGE_KEY)});" +
                "var stObj=curRaw?JSON.parse(curRaw):{};" +
                "stObj.languageSelected=true;" +
                "stObj.language=${JSONObject.quote(currentLang)};" +
                "stObj.themePreference=${JSONObject.quote(currentThemePref)};" +
                "stObj.tapFeedbackMode=${JSONObject.quote(currentTapMode)};" +
                "localStorage.setItem(${JSONObject.quote(APP_STATE_STORAGE_KEY)},JSON.stringify(stObj));" +
                "var saved=${JSONObject.quote(savedQuranPrefs)};" +
                "if(saved){localStorage.setItem(${JSONObject.quote(QURAN_PREFS_STORAGE_KEY)},saved);}" +
                "var ob=document.getElementById('languageOnboardingOverlay');" +
                "if(ob){ob.classList.add('hidden');ob.setAttribute('aria-hidden','true');}" +
                "}catch(e){}" +
                "})();"
        wv.evaluateJavascript(js) {
            applyInsetsCss()
            if (hasRealTarget && pendingOpenRequest) {
                syncDynamicState(wv)
                dispatchNativeOpen(wv)
            }
        }
    }

    private fun dispatchNativeOpen(wv: WebView) {
        if (!hasRealTarget) return
        val targetJson = currentTargetJson
        val jumpJson = pendingJumpOverrideJson ?: ""
        pendingOpenRequest = false
        pendingJumpOverrideJson = null
        val js = "(function(){" +
                "var targetRaw=${JSONObject.quote(targetJson)};" +
                "var jumpRaw=${JSONObject.quote(jumpJson)};" +
                "var runOpen=function(tries){" +
                "if(typeof window.__nativeOpenQuranReader==='function'){" +
                "try{" +
                "var tgt=targetRaw?JSON.parse(targetRaw):null;" +
                "var jmp=jumpRaw?JSON.parse(jumpRaw):null;" +
                "var opts={};" +
                "if(jmp&&jmp.page){opts.jumpOverride=jmp;}" +
                "if(tgt&&tgt.homeSpanMeta){opts.homeSpanMeta=tgt.homeSpanMeta;}" +
                "Promise.resolve(window.__nativeOpenQuranReader(tgt,opts)).finally(function(){" +
                "window.__QURAN_READER_READY__=true;" +
                "if(window.RutinitasQuranHost&&window.RutinitasQuranHost.onReaderReady){window.RutinitasQuranHost.onReaderReady();}" +
                "});" +
                "}catch(e){}" +
                "}else if(tries<25){setTimeout(function(){runOpen(tries+1);},80);}" +
                "};" +
                "runOpen(0);" +
                "})();"
        wv.evaluateJavascript(js, null)
    }

    private fun syncDynamicState(wv: WebView) {
        val js = "(function(){" +
                "try{" +
                "var tp=${JSONObject.quote(currentThemePref)};" +
                "var lg=${JSONObject.quote(currentLang)};" +
                "var tm=${JSONObject.quote(currentTapMode)};" +
                "if(tp==='dark'||tp==='light'){document.documentElement.setAttribute('data-theme',tp);}" +
                "else if(window.matchMedia){document.documentElement.setAttribute('data-theme',window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');}" +
                "var curSt=(window.__ROUTINE_ENGINE__&&window.__ROUTINE_ENGINE__.getState)?window.__ROUTINE_ENGINE__.getState():null;" +
                "if(curSt&&curSt.themePreference!==tp){window.__ROUTINE_ENGINE__.dispatch({type:'SET_THEME',themePreference:tp});}" +
                "if(curSt&&curSt.language!==lg){window.__ROUTINE_ENGINE__.dispatch({type:'SET_LANGUAGE',language:lg});}" +
                "if(curSt&&curSt.tapFeedbackMode!==tm){window.__ROUTINE_ENGINE__.dispatch({type:'SET_TAP_FEEDBACK',tapFeedbackMode:tm});}" +
                "}catch(e){}" +
                "})();"
        wv.evaluateJavascript(js, null)
    }

    fun destroy() {
        val wv = webView ?: return
        webView = null
        pageLoaded = false
        revealed = false
        blockTouches = false
        lastAppliedInsetsHeightPx = -1
        pendingOpenRequest = false
        pendingJumpOverrideJson = null
        try {
            (wv.parent as? ViewGroup)?.removeView(wv)
            wv.removeJavascriptInterface("RutinitasQuranHost")
            wv.removeJavascriptInterface("RutinitasAndroid")
            wv.stopLoading()
            wv.destroy()
        } catch (_: Exception) {
        }
    }

    private inner class AndroidShim {
        @JavascriptInterface
        fun triggerTapFeedback(mode: String?, isPrimary: Boolean) {
            // Native CoreUiController is the single source of truth for tapFeedbackMode
            activity.triggerNativeTapFeedback(currentTapMode, isPrimary)
        }
    }

    private inner class HostBridge {
        @JavascriptInterface
        fun saveQuranPrefs(json: String?) {
            if (json.isNullOrBlank()) return
            activity.getSharedPreferences(PREFS_QURAN, Context.MODE_PRIVATE)
                .edit()
                .putString(KEY_PREFS_JSON, json)
                .apply()
        }

        @JavascriptInterface
        fun setHifzDockOpen(open: Boolean) {
            mainHandler.post { onHifzDockChanged(open) }
        }

        @JavascriptInterface
        fun onReaderReady() {
            mainHandler.post { revealContent() }
        }

        @JavascriptInterface
        fun closeReader() {
            mainHandler.post {
                persistPrefs()
                onCloseRequested()
            }
        }
    }
}

@Composable
fun QuranWebViewLayer(
    holder: QuranWebViewHolder,
    isActive: Boolean,
    enterSlidePx: Float,
    exitSlidePx: Float,
    modifier: Modifier = Modifier
) {
    val palette = Rutinitas.colors
    val latestIsActive by rememberUpdatedState(isActive)
    val slideOffset = remember { Animatable(if (isActive) 0f else enterSlidePx) }
    val scaleAnim = remember { Animatable(if (isActive) 1f else 0.94f) }
    val alphaAnim = remember { Animatable(if (isActive) 1f else 0f) }

    LaunchedEffect(isActive) {
        if (isActive) {
            holder.onEnter()
            launch {
                slideOffset.snapTo(enterSlidePx)
                slideOffset.animateTo(0f, spring(dampingRatio = 0.80f, stiffness = 380f))
            }
            launch {
                scaleAnim.snapTo(0.94f)
                scaleAnim.animateTo(1f, tween(durationMillis = 280, easing = SharedAxisEase))
            }
            launch {
                alphaAnim.animateTo(1f, tween(durationMillis = 240, delayMillis = 35, easing = SharedAxisEase))
            }
        } else {
            holder.onLeaveStart()
            launch { slideOffset.animateTo(exitSlidePx, tween(durationMillis = 150, easing = SharedAxisEase)) }
            launch { scaleAnim.animateTo(0.96f, tween(durationMillis = 150, easing = SharedAxisEase)) }
            launch { alphaAnim.animateTo(0f, tween(durationMillis = 110, easing = SharedAxisEase)) }
            delay(155L)
            if (!latestIsActive) {
                holder.onLeaveComplete()
            }
        }
    }

    DisposableEffect(holder) {
        onDispose {
            holder.destroy()
        }
    }

    Box(
        modifier = modifier
            .fillMaxSize()
            .graphicsLayer {
                translationX = slideOffset.value
                scaleX = scaleAnim.value
                scaleY = scaleAnim.value
                alpha = alphaAnim.value
            }
            .background(palette.bgPure)
    ) {
        AndroidView(
            factory = { ctx -> holder.getOrCreateWebView(ctx) },
            modifier = Modifier.fillMaxSize()
        )
    }
}