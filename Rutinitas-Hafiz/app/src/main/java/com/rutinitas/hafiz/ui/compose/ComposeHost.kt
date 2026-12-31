package com.rutinitas.hafiz.ui.compose

import android.content.Intent
import android.net.Uri
import android.view.View
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.border
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.ContentTransform
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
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
import com.rutinitas.hafiz.QuranReaderActivity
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
            appContext = activity.applicationContext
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
        }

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
                    onOpenQuran = {
                        controller.openQuranWithCurrentTarget { payload ->
                            val intent = Intent(activity, QuranReaderActivity::class.java).apply {
                                putExtra(QuranReaderActivity.EXTRA_TARGET_JSON, payload)
                            }
                            activity.startActivityForResult(intent, MainActivity.REQ_QURAN_READER)
                            @Suppress("DEPRECATION")
                            activity.overridePendingTransition(0, 0)
                        }
                    }
                )
            }
        }
        return Pair(composeView, controller)
    }

    /**
     * Native bottom navbar mounted inside QuranReaderActivity so icons NEVER morph native -> web
     * and tapping any tab routes cleanly back to that exact tab in MainActivity!
     */
    @JvmStatic
    fun createReaderBottomNavView(
        activity: androidx.activity.ComponentActivity,
        themePreference: String,
        isEn: Boolean,
        onTapFeedback: (Boolean) -> Unit = {},
        onTabSelected: (String) -> Unit
    ): View {
        return ComposeView(activity).apply {
            setViewCompositionStrategy(ViewCompositionStrategy.DisposeOnViewTreeLifecycleDestroyed)
            setContent {
                RutinitasTheme(
                    themePreference = themePreference,
                    isRtl = false,
                    onTapFeedback = onTapFeedback
                ) {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .windowInsetsPadding(WindowInsets.navigationBars)
                    ) {
                        FloatingBottomNav(
                            activeTab = NavTab.QURAN,
                            isEn = isEn,
                            showFadeBackdrop = false,
                            onSelect = { tab ->
                                if (tab != NavTab.QURAN) {
                                    onTabSelected(tab.name)
                                }
                            }
                        )
                    }
                }
            }
        }
    }

    @JvmStatic
    fun selectTabByName(controller: CoreUiController, tabName: String?) {
        if (tabName.isNullOrBlank()) return
        val tab = runCatching { NavTab.valueOf(tabName) }.getOrNull() ?: return
        if (tab != NavTab.QURAN) {
            controller.selectTab(tab, instant = true) {}
        }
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
            audioWarning = activity.cachedAlarmAudioWarning ?: ""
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
    onOpenQuran: () -> Unit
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
        val slideDistancePx = with(LocalDensity.current) { 24.dp.roundToPx() }

        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(palette.bgPure)
                .windowInsetsPadding(WindowInsets.safeDrawing)
        ) {
            // Short Shared Axis X transition: asymmetric fade + 24.dp slide + subtle scale on GPU layers.
            AnimatedContent(
                targetState = controller.activeTab,
                transitionSpec = {
                    if (controller.consumeInstantTabSwitch()) {
                        ContentTransform(
                            targetContentEnter = fadeIn(animationSpec = tween(durationMillis = 120, easing = SharedAxisEase)),
                            initialContentExit = fadeOut(animationSpec = tween(durationMillis = 80, easing = SharedAxisEase))
                        )
                    } else {
                        val forward = targetState.ordinal >= initialState.ordinal
                        val dir = if (forward) 1 else -1
                        val enter = slideInHorizontally(
                            animationSpec = tween(durationMillis = 240, easing = SharedAxisEase),
                            initialOffsetX = { dir * slideDistancePx }
                        ) + fadeIn(
                            animationSpec = tween(durationMillis = 210, delayMillis = 30, easing = SharedAxisEase)
                        ) + scaleIn(
                            animationSpec = tween(durationMillis = 240, easing = SharedAxisEase),
                            initialScale = 0.98f
                        )
                        val exit = slideOutHorizontally(
                            animationSpec = tween(durationMillis = 120, easing = SharedAxisEase),
                            targetOffsetX = { -dir * slideDistancePx }
                        ) + fadeOut(
                            animationSpec = tween(durationMillis = 100, easing = SharedAxisEase)
                        ) + scaleOut(
                            animationSpec = tween(durationMillis = 120, easing = SharedAxisEase),
                            targetScale = 0.98f
                        )
                        ContentTransform(
                            targetContentEnter = enter,
                            initialContentExit = exit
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
                        onOpenSchedule = { controller.selectTab(NavTab.SCHEDULE, onOpenQuran = onOpenQuran) },
                        onOpenBackup = { controller.selectTab(NavTab.SYSTEM, onOpenQuran = onOpenQuran) }
                    )
                    NavTab.SCHEDULE -> ScheduleScreen(controller = controller)
                    NavTab.HIFZ -> HifzScreen(controller = controller)
                    NavTab.WORSHIP -> WorshipScreen(controller = controller, onDetectGps = onDetectGps)
                    NavTab.SYSTEM -> SystemScreen(controller = controller, host = systemHost)
                    NavTab.QURAN -> HomeScreen(
                        controller = controller,
                        onOpenDrawer = onOpenDrawer,
                        onOpenQuranStart = onOpenQuran,
                        onOpenSchedule = { controller.selectTab(NavTab.SCHEDULE, onOpenQuran = onOpenQuran) },
                        onOpenBackup = { controller.selectTab(NavTab.SYSTEM, onOpenQuran = onOpenQuran) }
                    )
                }
            }

            FloatingBottomNav(
                activeTab = controller.activeTab,
                isEn = controller.isEn,
                onSelect = { tab -> controller.selectTab(tab, onOpenQuran = onOpenQuran) },
                modifier = Modifier.align(Alignment.BottomCenter)
            )

            // In-app toast box matching settings.css .toast-box
            val toastMsg = controller.showToastText
            if (!toastMsg.isNullOrBlank()) {
                val toastShape = RoundedCornerShape(8.dp)
                Box(
                    modifier = Modifier
                        .align(Alignment.BottomCenter)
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
