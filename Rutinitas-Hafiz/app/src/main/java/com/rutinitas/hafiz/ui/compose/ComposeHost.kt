package com.rutinitas.hafiz.ui.compose

import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.view.View
import org.json.JSONArray
import org.json.JSONObject
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.border
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.ContentTransform
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.SizeTransform
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.slideOutVertically
import androidx.compose.animation.togetherWith
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.zIndex
import kotlinx.coroutines.launch
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.displayCutout
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.systemBars
import androidx.compose.foundation.layout.union
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.ViewCompositionStrategy
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.rutinitas.hafiz.MainActivity
import com.rutinitas.hafiz.core.CoreEngineClient
import kotlinx.coroutines.delay

/**
 * Entry point called from MainActivity.java when USE_NATIVE_UI is enabled.
 * Keeps MainActivity WebView completely unallocated on Home / Launcher cold boot.
 */
object ComposeHost {
    @JvmStatic
    fun createRootView(activity: MainActivity, core: CoreEngineClient): Pair<View, CoreUiController> {
        val controller = CoreUiController(
            core = core,
            onSurfaceRead = { readSurfaceSnapshot(activity) },
            onThemeApply = { isDark -> activity.applyNativeTheme(isDark) },
            systemDarkProvider = {
                (activity.resources.configuration.uiMode and 48) == 32
            },
            hasAndroidBridge = true,
            appContext = activity.applicationContext,
            onReadBackupExtraStores = {
                val out = JSONObject()
                val favArr = try {
                    JSONArray(activity.favoriteAppsJson ?: "[]")
                } catch (_: Exception) {
                    JSONArray()
                }
                val surfPrefs = activity.surfacePrefs
                out.put(
                    "nativePrefs",
                    JSONObject()
                        .put("favoriteItems", favArr)
                        .put("lockScreenSurfaceEnabled", surfPrefs.getBoolean("lockscreen_enabled", false))
                        .put("notificationSurfaceEnabled", surfPrefs.getBoolean("notification_enabled", true))
                )
                val savedQuran = activity
                    .getSharedPreferences("rutinitas_quran_prefs", Context.MODE_PRIVATE)
                    .getString("quran_prefs_json", "")
                if (!savedQuran.isNullOrBlank()) {
                    try {
                        out.put("quranPrefs", JSONObject(savedQuran))
                    } catch (_: Exception) {
                    }
                }
                out.toString()
            },
            onRestoreBackupExtraStores = { stores ->
                val nativePrefs = stores.optJSONObject("nativePrefs")
                if (nativePrefs != null) {
                    val favArr = nativePrefs.optJSONArray("favoriteItems")
                    if (favArr != null) {
                        activity.setFavoriteAppsJson(favArr.toString())
                    }
                    val editor = activity.surfacePrefs.edit()
                    var lockChanged = false
                    var nextLock = false
                    if (nativePrefs.has("lockScreenSurfaceEnabled")) {
                        nextLock = nativePrefs.optBoolean("lockScreenSurfaceEnabled", false)
                        editor.putBoolean("lockscreen_enabled", nextLock)
                        lockChanged = true
                    }
                    var notifDisabled = false
                    if (nativePrefs.has("notificationSurfaceEnabled")) {
                        val nextNotif = nativePrefs.optBoolean("notificationSurfaceEnabled", true)
                        editor.putBoolean("notification_enabled", nextNotif)
                        notifDisabled = !nextNotif
                    }
                    editor.apply()
                    if (lockChanged) {
                        activity.applyLockScreenSetting(nextLock, false)
                    }
                    if (notifDisabled) {
                        activity.getSystemService(NotificationManager::class.java)?.cancel(2401)
                        activity.lastNotificationSignature = ""
                    }
                }
                val quranPrefs = stores.optJSONObject("quranPrefs")
                if (quranPrefs != null) {
                    activity
                        .getSharedPreferences("rutinitas_quran_prefs", Context.MODE_PRIVATE)
                        .edit()
                        .putString("quran_prefs_json", quranPrefs.toString())
                        .apply()
                }
            }
        )

        val systemHost = object : SystemHostCallbacks {
            override fun onExportBackup() {
                controller.exportBackup { fileName, jsonPayload ->
                    activity.startNativeBackupExport(fileName, jsonPayload)
                }
            }

            override fun onImportBackup() {
                activity.startNativeBackupImport()
            }

            override fun onToggleLockScreen(enabled: Boolean) {
                activity.surfacePrefs.edit().putBoolean("lockscreen_enabled", enabled).apply()
                activity.applyLockScreenSetting(enabled, enabled)
                controller.surfaceState = readSurfaceSnapshot(activity)
                controller.showToast(
                    if (controller.isEn) {
                        if (enabled) "LOCK SCREEN ENABLED" else "LOCK SCREEN DISABLED"
                    } else {
                        if (enabled) "LAYAR KUNCI AKTIF" else "LAYAR KUNCI NONAKTIF"
                    }
                )
            }

            override fun onOpenOverlaySettings() {
                activity.openOverlaySettingsFromNativeUi()
            }

            override fun onToggleNotification(enabled: Boolean) {
                activity.surfacePrefs.edit().putBoolean("notification_enabled", enabled).apply()
                if (enabled) {
                    activity.requestNotificationPermissionIfNeeded()
                }
                controller.surfaceState = readSurfaceSnapshot(activity)
                controller.showToast(
                    if (controller.isEn) {
                        if (enabled) "NOTIFICATION ENABLED" else "NOTIFICATION DISABLED"
                    } else {
                        if (enabled) "NOTIFIKASI AKTIF" else "NOTIFIKASI NONAKTIF"
                    }
                )
            }

            override fun onOpenNotificationSettings() {
                activity.openNotificationSettingsFromNativeUi()
            }

            override fun onToggleLauncherMode(enabled: Boolean) {
                activity.setLauncherModeEnabled(enabled)
                if (enabled) {
                    activity.openHomeLauncherSettings()
                }
                controller.surfaceState = readSurfaceSnapshot(activity)
                controller.showToast(
                    if (controller.isEn) {
                        if (enabled) "LAUNCHER MODE ON" else "LAUNCHER MODE OFF"
                    } else {
                        if (enabled) "MODE LAUNCHER AKTIF" else "MODE LAUNCHER NONAKTIF"
                    }
                )
            }

            override fun onOpenHomeSettings() {
                activity.openHomeLauncherSettings()
            }

            override fun onOpenDateTimeSettings() {
                activity.openDateTimeSettingsFromNativeUi()
            }

            override fun onOpenExactAlarmSettings() {
                activity.openExactAlarmSettingsFromNativeUi()
            }

            override fun onTestAlarmSound() {
                val warn = activity.testTimerAlarmSoundFromNativeUi()
                controller.surfaceState = readSurfaceSnapshot(activity)
                val msg = if (warn.isNotBlank()) {
                    "${if (controller.isEn) "ALARM PLAYED" else "ALARM DIBUNYIKAN"} · ${warn.uppercase()}"
                } else {
                    if (controller.isEn) "ALARM PLAYED" else "ALARM DIBUNYIKAN"
                }
                controller.showToast(msg)
            }

            override fun onOpenUrl(url: String) {
                try {
                    activity.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
                } catch (_: Exception) {
                    controller.showToast(
                        if (controller.isEn) "No browser available" else "Browser tidak tersedia"
                    )
                }
            }

            override fun onSelectNavBarStyle(style: String) {
                val safe = if (style in listOf("classic", "glass", "enamel", "tonal")) style else "enamel"
                activity.surfacePrefs.edit().putString("nav_bar_style", safe).apply()
                controller.surfaceState = readSurfaceSnapshot(activity)
            }
        }

        controller.quranWebViewHolder = QuranWebViewHolder(
            activity = activity,
            onHifzDockChanged = { isOpen ->
                controller.quranHifzDockOpen = isOpen
            },
            onRendererGone = {
                controller.quranWebViewCreated = false
                controller.quranHifzDockOpen = false
                if (controller.activeTab == NavTab.QURAN) {
                    controller.selectTab(controller.lastNativeTab)
                }
            },
            onCloseRequested = {
                if (controller.activeTab == NavTab.QURAN) {
                    controller.selectTab(controller.lastNativeTab)
                }
            }
        )

        val composeView = ComposeView(activity).apply {
            setViewCompositionStrategy(ViewCompositionStrategy.DisposeOnViewTreeLifecycleDestroyed)
            setContent {
                RutinitasNativeApp(
                    controller = controller,
                    systemHost = systemHost,
                    onTapFeedback = { isPrimary ->
                        activity.triggerNativeTapFeedback(controller.tapFeedbackMode, isPrimary)
                    },
                    onOpenDrawer = {
                        activity.showNativeAppDrawer()
                    },
                    onDetectGps = {
                        activity.detectGpsLocationForNativeUi()
                    },
                    onOpenQuran = { startPage, startSurah, startAyah ->
                        controller.openQuranFromStartPill(startPage, startSurah, startAyah)
                    }
                )
            }
        }
        return Pair(composeView, controller)
    }

    

    @JvmStatic
    fun readSurfaceSnapshot(activity: MainActivity): NativeSurfaceSnapshot {
        val prefs = activity.surfacePrefs
        return NativeSurfaceSnapshot(
            lockScreen = prefs.getBoolean("lockscreen_enabled", false),
            notification = prefs.getBoolean("notification_enabled", true),
            canPost = activity.canPostNotificationsCached(),
            channelBlocked = activity.isTimerAlarmChannelBlockedCached(),
            canExact = activity.canScheduleExactAlarmsCached(),
            launcherEnabled = activity.isLauncherModeEnabled,
            isDefaultHome = activity.isDefaultHomeApp,
            audioWarning = activity.cachedAlarmAudioWarning ?: "",
            navBarStyle = prefs.getString("nav_bar_style", "enamel") ?: "enamel"
        )
    }
}

@Composable
private fun RutinitasNativeApp(
    controller: CoreUiController,
    systemHost: SystemHostCallbacks,
    onTapFeedback: (Boolean) -> Unit,
    onOpenDrawer: () -> Unit,
    onDetectGps: () -> Unit,
    onOpenQuran: (startPage: Int?, startSurah: Int?, startAyah: Int?) -> Unit
) {
    // Boot QuickJS engine once
    LaunchedEffect(Unit) {
        controller.boot()
    }

    // Native 1-second timer tick (does NOT call QuickJS every second!)
    LaunchedEffect(Unit) {
        while (true) {
            controller.onNativeSecondTick(System.currentTimeMillis())
            val now = System.currentTimeMillis()
            val sleepMs = (1000L - (now % 1000L)).coerceIn(250L, 1000L)
            delay(sleepMs)
        }
    }

    // Auto-dismiss transient toast messages (re-triggers timer even on identical repeated message)
    LaunchedEffect(controller.toastSeq, controller.showToastText) {
        if (controller.showToastText != null) {
            delay(2600L)
            controller.showToastText = null
        }
    }

    RutinitasTheme(
        themePreference = controller.themePreference,
        isRtl = false,
        onTapFeedback = onTapFeedback
    ) {
        val palette = Rutinitas.colors
        val fonts = Rutinitas.fonts
        val enterSlidePx = with(LocalDensity.current) { 52.dp.roundToPx() }
        val exitSlidePx = with(LocalDensity.current) { 26.dp.roundToPx() }
        val isQuranActive = controller.activeTab == NavTab.QURAN
        val displayNativeTab = if (isQuranActive) controller.lastNativeTab else controller.activeTab

        // Outer native layer smoothly slides/scales away when entering/leaving the sibling lazy Qur'an WebView
        val nativeSlide = remember { Animatable(0f) }
        val nativeScale = remember { Animatable(1f) }
        val nativeAlpha = remember { Animatable(1f) }
        var hasSeenQuranTransition by remember { mutableStateOf(false) }

        LaunchedEffect(isQuranActive) {
            if (!hasSeenQuranTransition && !isQuranActive) {
                hasSeenQuranTransition = true
                return@LaunchedEffect
            }
            hasSeenQuranTransition = true
            if (isQuranActive) {
                launch { nativeSlide.animateTo(-exitSlidePx.toFloat(), tween(durationMillis = 150, easing = SharedAxisEase)) }
                launch { nativeScale.animateTo(0.96f, tween(durationMillis = 150, easing = SharedAxisEase)) }
                launch { nativeAlpha.animateTo(0f, tween(durationMillis = 110, easing = SharedAxisEase)) }
            } else {
                launch {
                    nativeSlide.snapTo(-enterSlidePx.toFloat())
                    nativeSlide.animateTo(0f, spring(dampingRatio = 0.80f, stiffness = 380f))
                }
                launch {
                    nativeScale.snapTo(0.94f)
                    nativeScale.animateTo(1f, tween(durationMillis = 280, easing = SharedAxisEase))
                }
                launch {
                    nativeAlpha.animateTo(1f, tween(durationMillis = 240, delayMillis = 35, easing = SharedAxisEase))
                }
            }
        }

        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(palette.bgPure)
                .windowInsetsPadding(WindowInsets.systemBars.union(WindowInsets.displayCutout))
        ) {
            // Layer 1: Native Compose screens (keeps ime padding so inputs + nav bar adjust cleanly)
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .windowInsetsPadding(WindowInsets.ime)
                    .zIndex(if (isQuranActive) 0f else 1f)
                    .graphicsLayer {
                        translationX = nativeSlide.value
                        scaleX = nativeScale.value
                        scaleY = nativeScale.value
                        alpha = nativeAlpha.value
                    }
            ) {
                AnimatedContent(
                    targetState = displayNativeTab,
                    transitionSpec = {
                        if (controller.consumeInstantTabSwitch()) {
                            ContentTransform(
                                targetContentEnter = EnterTransition.None,
                                initialContentExit = ExitTransition.None,
                                sizeTransform = SizeTransform(clip = false)
                            )
                        } else {
                            val forward = targetState.ordinal >= initialState.ordinal
                            val dir = if (forward) 1 else -1
                            val enter = slideInHorizontally(
                                animationSpec = spring<IntOffset>(dampingRatio = 0.80f, stiffness = 380f),
                                initialOffsetX = { dir * enterSlidePx }
                            ) + fadeIn(
                                animationSpec = tween(durationMillis = 240, delayMillis = 35, easing = SharedAxisEase)
                            ) + scaleIn(
                                animationSpec = tween(durationMillis = 280, easing = SharedAxisEase),
                                initialScale = 0.94f
                            )
                            val exit = slideOutHorizontally(
                                animationSpec = tween(durationMillis = 150, easing = SharedAxisEase),
                                targetOffsetX = { -dir * exitSlidePx }
                            ) + fadeOut(
                                animationSpec = tween(durationMillis = 110, easing = SharedAxisEase)
                            ) + scaleOut(
                                animationSpec = tween(durationMillis = 150, easing = SharedAxisEase),
                                targetScale = 0.96f
                            )
                            ContentTransform(
                                targetContentEnter = enter,
                                initialContentExit = exit,
                                sizeTransform = SizeTransform(clip = false)
                            )
                        }
                    },
                    label = "tab_shared_axis_x"
                ) { tab ->
                    when (tab) {
                        NavTab.HOME -> HomeScreen(
                            controller = controller,
                            onOpenDrawer = onOpenDrawer,
                            onOpenQuranStart = onOpenQuran,
                            onOpenSchedule = { controller.selectTab(NavTab.SCHEDULE) },
                            onOpenBackup = { controller.selectTab(NavTab.SYSTEM) }
                        )
                        NavTab.SCHEDULE -> ScheduleScreen(controller = controller)
                        NavTab.HIFZ -> HifzScreen(controller = controller)
                        NavTab.WORSHIP -> WorshipScreen(controller = controller, onDetectGps = onDetectGps)
                        NavTab.SYSTEM -> SystemScreen(controller = controller, host = systemHost)
                        NavTab.QURAN -> Unit
                    }
                }
            }

            // Layer 2: Lazy sibling Qur'an WebView (0 MB RAM before first open, warm after, auto-evicted onTrimMemory)
            val quranHolder = controller.quranWebViewHolder
            if (controller.quranWebViewCreated && quranHolder != null) {
                QuranWebViewLayer(
                    holder = quranHolder,
                    isActive = isQuranActive,
                    enterSlidePx = enterSlidePx.toFloat(),
                    exitSlidePx = exitSlidePx.toFloat(),
                    modifier = Modifier.zIndex(if (isQuranActive) 1f else 0f)
                )
            }

            // Layer 3: ONE single shared FloatingBottomNav across all 6 tabs (slides down smoothly when Hifz mask dock opens)
            val showBottomNav = !(isQuranActive && controller.quranHifzDockOpen)
            AnimatedVisibility(
                visible = showBottomNav,
                enter = slideInVertically(tween(durationMillis = 190, easing = SharedAxisEase)) { it / 2 } + fadeIn(tween(160)),
                exit = slideOutVertically(tween(durationMillis = 150, easing = SharedAxisEase)) { it / 2 } + fadeOut(tween(120)),
                modifier = Modifier
                    .align(Alignment.BottomCenter)
                    .windowInsetsPadding(WindowInsets.ime)
                    .zIndex(2f)
            ) {
                FloatingBottomNav(
                    activeTab = controller.activeTab,
                    isEn = controller.isEn,
                    navBarStyle = controller.surfaceState.navBarStyle,
                    onSelect = { tab -> controller.selectTab(tab) },
                    modifier = Modifier.onSizeChanged { sz ->
                        if (sz.height > 0) {
                            controller.updateQuranBottomNavHeight(sz.height)
                        }
                    }
                )
            }

            // In-app toast box matching settings.css .toast-box
            val toastMsg = controller.showToastText
            if (!toastMsg.isNullOrBlank()) {
                val toastShape = RoundedCornerShape(8.dp)
                Box(
                    modifier = Modifier
                        .align(Alignment.BottomCenter)
                        .windowInsetsPadding(WindowInsets.ime)
                        .zIndex(3f)
                        .padding(bottom = 90.dp, start = 20.dp, end = 20.dp)
                        .selectiveShadow(elevation = 6.dp, shape = toastShape, palette = palette)
                        .clip(toastShape)
                        .background(palette.accentSoft, toastShape)
                        .border(BorderStroke(1.dp, palette.accentBorder), toastShape)
                        .padding(horizontal = 14.dp, vertical = 8.dp)
                ) {
                    Text(
                        text = toastMsg,
                        color = palette.accentText,
                        fontFamily = fonts.sans,
                        fontWeight = FontWeight.SemiBold,
                        fontSize = 12.sp
                    )
                }
            }

            if (controller.showWorshipModal) {
                WorshipModalDialog(
                    controller = controller,
                    onDismiss = { controller.showWorshipModal = false }
                )
            }

            if (controller.showHelpModal) {
                HelpManualDialog(
                    controller = controller,
                    onDismiss = { controller.showHelpModal = false }
                )
            }

            if (controller.onboardingRequired) {
                OnboardingDialog(controller = controller)
            }
        }
    }
}
