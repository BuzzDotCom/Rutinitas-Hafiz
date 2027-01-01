package com.rutinitas.hafiz.ui.compose

import android.content.Context
import android.os.Handler
import android.os.Looper
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.rutinitas.hafiz.TimerAlarmReceiver
import com.rutinitas.hafiz.core.CoreEngineClient
import org.json.JSONArray
import org.json.JSONObject
import java.util.Calendar
import java.util.Locale

internal fun JSONObject.optStringOrEmpty(key: String): String =
    if (isNull(key)) "" else optString(key, "")

data class NativeSurfaceSnapshot(
    val lockScreen: Boolean = false,
    val notification: Boolean = true,
    val canPost: Boolean = true,
    val channelBlocked: Boolean = false,
    val canExact: Boolean = true,
    val launcherEnabled: Boolean = false,
    val isDefaultHome: Boolean = false,
    val audioWarning: String = "",
    val navBarStyle: String = "enamel"
)

class CoreUiController(
    private val core: CoreEngineClient,
    private val onSurfaceRead: () -> NativeSurfaceSnapshot,
    private val onThemeApply: (Boolean) -> Unit,
    private val systemDarkProvider: () -> Boolean,
    private val hasAndroidBridge: Boolean = true,
    private val appContext: Context? = null,
    private val onReadBackupExtraStores: () -> String = { "{}" },
    private val onRestoreBackupExtraStores: (JSONObject) -> Unit = {}
) {
    var activeTab by mutableStateOf(NavTab.HOME)
    var lastNativeTab by mutableStateOf(NavTab.HOME)
    var quranWebViewCreated by mutableStateOf(false)
    var quranHifzDockOpen by mutableStateOf(false)
    var quranWebViewHolder: QuranWebViewHolder? = null
    private var quranBottomNavHeightPx: Int = 0
    var showWorshipModal by mutableStateOf(false)
    var worshipModalInitialTab by mutableStateOf("today")
    var showHelpModal by mutableStateOf(false)
    var helpInitialBookIdx by mutableIntStateOf(0)
    var showAddActivityModal by mutableStateOf(false)
    var editingRoutineId by mutableStateOf<String?>(null)
    var showToastText by mutableStateOf<String?>(null)
    var toastSeq by mutableIntStateOf(0)

    private var instantTabSwitchPending = false
    private val firedAlarmKeys = mutableSetOf<String>()
    private var cachedStateObj: JSONObject? = null
    private var cachedStateRaw: String? = null
    private var hasPendingAlarmTimers: Boolean = false
    private val dirtyTabs = mutableSetOf<NavTab>()
    private var worshipModalDirty: Boolean = false
    private val reusableCalendar: Calendar = Calendar.getInstance()

    var homeVm by mutableStateOf<JSONObject?>(null)
    var scheduleVm by mutableStateOf<JSONObject?>(null)
    var hifzVm by mutableStateOf<JSONObject?>(null)
    var ibadahTodayVm by mutableStateOf<JSONObject?>(null)
    var ibadahStatsVm by mutableStateOf<JSONObject?>(null)
    var systemVm by mutableStateOf<JSONObject?>(null)
    var helpBooks by mutableStateOf<JSONArray?>(null)
    var rawStateJson by mutableStateOf<String?>(null)
    var surfaceState by mutableStateOf(NativeSurfaceSnapshot())

    var selectedScheduleDay by mutableIntStateOf(reusableCalendar.get(Calendar.DAY_OF_WEEK) - 1)
    var selectedScheduleFilter by mutableStateOf("all")
    var activeHifzListTab by mutableStateOf("sabqi")
    var ibadahStatsRange by mutableStateOf("30d")
    var worshipTabMode by mutableStateOf("today")

    // Pure UI context passed to CoreEngineClient.getHomeViewModel
    var previewSubStep by mutableIntStateOf(0)
    var activeSpanIndex by mutableIntStateOf(0)
    var lastSpanContextKey by mutableStateOf("")
    var customHifzPartIndex by mutableIntStateOf(0)
    var lastCustomHifzContextKey by mutableStateOf("")
    var pendingNavToLastSpan by mutableStateOf(false)
    var lastRenderedBlockId by mutableStateOf<String?>(null)
    var stateMutationEpoch by mutableIntStateOf(0)

    // Native 1-second tick value (NEVER triggers QuickJS every second!)
    var liveNowMs by mutableLongStateOf(System.currentTimeMillis())

    private var lastHelpLang: String = ""
    private var lastMinuteBucket: Long = -1L
    private var lastExpiredRefreshKey: String = ""
    private val mainHandler = Handler(Looper.getMainLooper())
    private var pendingTabRefreshRunnable: Runnable? = null
    private var pendingQuranMountRunnable: Runnable? = null
    private var tabSelectionEpoch: Int = 0
    private var quranOpenSeq: Int = 0

    val lang: String
        get() = homeVm?.optString("lang", "id")?.takeIf { it == "en" } ?: "id"

    val isEn: Boolean
        get() = lang == "en"

    val timeFormat: String
        get() = homeVm?.optString("timeFormat", "12h")?.takeIf { it == "24h" } ?: "12h"

    val themePreference: String
        get() = systemVm?.optString("themePreference", "system") ?: "system"

    val tapFeedbackMode: String
        get() = systemVm?.optString("tapFeedbackMode", "haptic") ?: "haptic"

    val onboardingRequired: Boolean
        get() = homeVm?.optBoolean("onboardingRequired", false) == true

    fun buildUiCtxJson(): String {
        val obj = JSONObject()
        val surf = surfaceState
        obj.put("lockScreenSurfaceEnabled", surf.lockScreen)
        obj.put("notificationSurfaceEnabled", surf.notification)
        obj.put("hasAndroidBridge", hasAndroidBridge)
        obj.put("previewSubStep", previewSubStep)
        obj.put("activeSpanIndex", activeSpanIndex)
        obj.put("lastSpanContextKey", lastSpanContextKey)
        obj.put("customHifzPartIndex", customHifzPartIndex)
        obj.put("lastCustomHifzContextKey", lastCustomHifzContextKey)
        obj.put("pendingNavToLastSpan", pendingNavToLastSpan)
        if (lastRenderedBlockId != null) {
            obj.put("lastRenderedBlockId", lastRenderedBlockId)
        }
        obj.put("stateMutationEpoch", stateMutationEpoch)
        obj.put("activeHifzListTab", activeHifzListTab)
        obj.put("selectedScheduleDay", selectedScheduleDay)
        return obj.toString()
    }

    fun refreshSurfaceState() {
        surfaceState = onSurfaceRead()
    }

    fun boot() {
        surfaceState = onSurfaceRead()
        core.bootRollover { res ->
            updateRawStateJson(res.stateJson)
            refreshAll(forceHelp = true)
        }
    }

    fun onResume() {
        surfaceState = onSurfaceRead()
        liveNowMs = System.currentTimeMillis()
        core.bootRollover { res ->
            updateRawStateJson(res.stateJson)
            if (res.rolledOver) {
                dirtyTabs.add(NavTab.SCHEDULE)
                dirtyTabs.add(NavTab.HIFZ)
                dirtyTabs.add(NavTab.WORSHIP)
                worshipModalDirty = true
            }
            refreshHome()
            refreshSystem()
            when (activeTab) {
                NavTab.SCHEDULE -> refreshSchedule()
                NavTab.HIFZ -> refreshHifz()
                NavTab.WORSHIP -> {
                    refreshIbadahToday()
                    refreshIbadahStats()
                    dirtyTabs.remove(NavTab.WORSHIP)
                }
                NavTab.QURAN -> {
                    if (res.rolledOver) {
                        val seq = ++quranOpenSeq
                        openQuranWithCurrentTarget(jumpOverride = null) { payload, jumpJson ->
                            if (seq == quranOpenSeq && activeTab == NavTab.QURAN) {
                                quranWebViewHolder?.openWithPayload(payload, jumpJson)
                            }
                        }
                    }
                }
                else -> {}
            }
            if (showWorshipModal) {
                refreshIbadahToday()
                refreshIbadahStats()
                worshipModalDirty = false
            }
        }
    }

    /**
     * Called once per second from a native Compose LaunchedEffect.
     * Updates liveNowMs locally WITHOUT touching QuickJS unless a minute/transition/midnight crosses.
     */
    fun onNativeSecondTick(nowMs: Long) {
        if (activeTab != NavTab.QURAN) {
            liveNowMs = nowMs
        }
        evaluateForegroundAlarms(nowMs)
        val vm = homeVm ?: return
        val nextTransitionMs = vm.optLong("nextTransitionMs", 0L)
        val minuteBucket = nowMs / 60_000L
        val crossedTransition = nextTransitionMs in 1L..nowMs
        val crossedMinute = lastMinuteBucket >= 0L && minuteBucket != lastMinuteBucket
        val timerEndsAtMs = if (vm.isNull("timerEndsAtMs")) 0L else vm.optLong("timerEndsAtMs", 0L)
        val timerStartedAtMs = if (vm.isNull("timerStartedAtMs")) 0L else vm.optLong("timerStartedAtMs", 0L)
        val expiredKey = if (timerEndsAtMs in 1L..nowMs) "${timerStartedAtMs}_$timerEndsAtMs" else ""
        val crossedTimerExpiry = expiredKey.isNotEmpty() && expiredKey != lastExpiredRefreshKey
        if (crossedTimerExpiry) {
            lastExpiredRefreshKey = expiredKey
        }
        lastMinuteBucket = minuteBucket

        if (crossedTransition || crossedMinute || crossedTimerExpiry) {
            val prevDate = vm.optString("dateStr", "")
            reusableCalendar.timeInMillis = nowMs
            val localDate = String.format(
                Locale.US,
                "%04d-%02d-%02d",
                reusableCalendar.get(Calendar.YEAR),
                reusableCalendar.get(Calendar.MONTH) + 1,
                reusableCalendar.get(Calendar.DAY_OF_MONTH)
            )
            if (prevDate.isNotEmpty() && localDate != prevDate) {
                core.bootRollover { res ->
                    updateRawStateJson(res.stateJson)
                    refreshAll(forceHelp = false)
                }
            } else {
                refreshHome()
                if (activeTab == NavTab.SCHEDULE) refreshSchedule()
                if (activeTab == NavTab.WORSHIP || showWorshipModal) refreshIbadahToday()
            }
        }
    }

    private fun updateRawStateJson(next: String?) {
        rawStateJson = next
        if (next == null) {
            cachedStateRaw = null
            cachedStateObj = null
            hasPendingAlarmTimers = false
            return
        }
        if (next === cachedStateRaw && cachedStateObj != null) return
        val obj = try {
            JSONObject(next)
        } catch (_: Exception) {
            null
        }
        cachedStateRaw = next
        cachedStateObj = obj
        hasPendingAlarmTimers = computeHasPendingAlarmTimers(obj)
    }

    private fun computeHasPendingAlarmTimers(stateObj: JSONObject?): Boolean {
        if (stateObj == null || !stateObj.optBoolean("timerAlarmEnabled", true)) return false
        val timers = stateObj.optJSONObject("blockTimers") ?: return false
        if (timers.length() == 0) return false
        val it = timers.keys()
        while (it.hasNext()) {
            val k = it.next()
            if (k == "primary_hifz_window") continue
            val rec = timers.optJSONObject(k) ?: continue
            if (rec.optBoolean("alarmFired", false)) continue
            val started = rec.optLong("startedAtMs", 0L)
            val dur = rec.optLong("durSecs", 0L)
            if (started > 0L && dur > 0L && !firedAlarmKeys.contains("${k}_$started")) {
                return true
            }
        }
        return false
    }

    private fun getCachedStateObj(): JSONObject? {
        val raw = rawStateJson ?: return null
        if (raw === cachedStateRaw && cachedStateObj != null) return cachedStateObj
        return try {
            val obj = JSONObject(raw)
            cachedStateRaw = raw
            cachedStateObj = obj
            hasPendingAlarmTimers = computeHasPendingAlarmTimers(obj)
            obj
        } catch (_: Exception) {
            null
        }
    }

    private fun evaluateForegroundAlarms(nowMs: Long) {
        if (!hasPendingAlarmTimers) return
        val stateObj = getCachedStateObj() ?: return
        if (!stateObj.optBoolean("timerAlarmEnabled", true)) return
        val timers = stateObj.optJSONObject("blockTimers") ?: return
        if (timers.length() == 0) return

        var dueAny = false
        val scanIt = timers.keys()
        while (scanIt.hasNext()) {
            val k = scanIt.next()
            if (k == "primary_hifz_window") continue
            val rec = timers.optJSONObject(k) ?: continue
            if (rec.optBoolean("alarmFired", false)) continue
            val started = rec.optLong("startedAtMs", 0L)
            val dur = rec.optLong("durSecs", 0L)
            if (started > 0L && dur > 0L && !firedAlarmKeys.contains("${k}_$started") && (nowMs - started) / 1000L >= dur) {
                dueAny = true
                break
            }
        }
        if (!dueAny) return

        val ctx = appContext
        if (ctx != null) {
            val rawFired = TimerAlarmReceiver.consumeFiredTimerAlarms(ctx)
            if (!rawFired.isNullOrBlank() && rawFired != "[]") {
                try {
                    val arr = JSONArray(rawFired)
                    for (i in 0 until arr.length()) {
                        val id = arr.optString(i, "").trim()
                        if (id.isNotEmpty()) firedAlarmKeys.add(id)
                    }
                } catch (_: Exception) {
                }
            }
        }

        val toMark = mutableListOf<String>()
        val it = timers.keys()
        while (it.hasNext()) {
            val tKey = it.next()
            if (tKey == "primary_hifz_window") continue
            val rec = timers.optJSONObject(tKey) ?: continue
            if (rec.optBoolean("alarmFired", false)) continue
            val started = rec.optLong("startedAtMs", 0L)
            val dur = rec.optLong("durSecs", 0L)
            if (started <= 0L || dur <= 0L) continue
            val instanceId = "${tKey}_$started"
            if (firedAlarmKeys.contains(instanceId)) {
                if ((nowMs - started) / 1000L >= dur) toMark.add(tKey)
                continue
            }
            if ((nowMs - started) / 1000L >= dur) {
                firedAlarmKeys.add(instanceId)
                toMark.add(tKey)
                if (ctx != null) {
                    TimerAlarmReceiver.playCustomChimeAsync(ctx, null, true)
                    TimerAlarmReceiver.cancelTimerAlarm(ctx, tKey)
                }
            }
        }
        if (toMark.isNotEmpty()) {
            hasPendingAlarmTimers = computeHasPendingAlarmTimers(stateObj)
            val action = JSONObject().put("type", "MARK_ALARMS_FIRED").put("keys", JSONArray(toMark))
            core.dispatch(action.toString()) { res ->
                if (res.changed) {
                    updateRawStateJson(res.stateJson)
                    refreshHome()
                }
            }
        }
    }

    private fun clearAlarmDedupeBeforeAction(action: JSONObject) {
        val type = action.optString("type", "")
        val timers = getCachedStateObj()?.optJSONObject("blockTimers") ?: return
        var clearedAny = false
        when (type) {
            "RESET_TODAY" -> {
                firedAlarmKeys.clear()
                clearedAny = true
            }
            "RESET_TIMER" -> {
                val it = timers.keys()
                while (it.hasNext()) {
                    val k = it.next()
                    val s = timers.optJSONObject(k)?.optLong("startedAtMs", 0L) ?: 0L
                    if (s > 0L && firedAlarmKeys.remove("${k}_$s")) clearedAny = true
                }
            }
            "STEP_BACK" -> {
                val step = getCachedStateObj()?.optInt("primarySubStep", 0) ?: 0
                val k = "primary_hifz_step_$step"
                val s = timers.optJSONObject(k)?.optLong("startedAtMs", 0L) ?: 0L
                if (s > 0L && firedAlarmKeys.remove("${k}_$s")) clearedAny = true
            }
            "UPDATE_ADVANCED_SETTINGS" -> {
                listOf("primary_hifz", "primary_hifz_step_0", "primary_hifz_step_1", "primary_hifz_step_2").forEach { k ->
                    val s = timers.optJSONObject(k)?.optLong("startedAtMs", 0L) ?: 0L
                    if (s > 0L && firedAlarmKeys.remove("${k}_$s")) clearedAny = true
                }
            }
        }
        if (clearedAny) {
            hasPendingAlarmTimers = computeHasPendingAlarmTimers(cachedStateObj)
        }
    }

    fun refreshAll(forceHelp: Boolean = false) {
        dirtyTabs.clear()
        worshipModalDirty = false
        refreshHome()
        refreshSystem(forceHelp)
        refreshSchedule()
        refreshHifz()
        refreshIbadahToday()
        refreshIbadahStats()
        core.getStateJson { updateRawStateJson(it) }
    }

    fun refreshHome() {
        core.getHomeViewModel(buildUiCtxJson()) { raw ->
            try {
                val obj = JSONObject(raw)
                val patch = obj.optJSONObject("uiPatch")
                if (patch != null) {
                    if (patch.has("previewSubStep")) previewSubStep = patch.optInt("previewSubStep", previewSubStep)
                    if (patch.has("activeSpanIndex")) activeSpanIndex = patch.optInt("activeSpanIndex", activeSpanIndex)
                    if (patch.has("lastSpanContextKey")) lastSpanContextKey = patch.optString("lastSpanContextKey", lastSpanContextKey)
                    if (patch.has("customHifzPartIndex")) customHifzPartIndex = patch.optInt("customHifzPartIndex", customHifzPartIndex)
                    if (patch.has("lastCustomHifzContextKey")) lastCustomHifzContextKey = patch.optString("lastCustomHifzContextKey", lastCustomHifzContextKey)
                    if (patch.has("pendingNavToLastSpan")) pendingNavToLastSpan = patch.optBoolean("pendingNavToLastSpan", false)
                    if (patch.has("lastRenderedBlockId")) {
                        lastRenderedBlockId = if (patch.isNull("lastRenderedBlockId")) null else patch.optString("lastRenderedBlockId")
                    }
                }
                homeVm = obj
                lastMinuteBucket = System.currentTimeMillis() / 60_000L
                val l = obj.optString("lang", "id")
                if (l != lastHelpLang || helpBooks == null) {
                    refreshHelpBooks(l)
                }
            } catch (_: Exception) {
            }
        }
    }

    fun refreshSchedule() {
        dirtyTabs.remove(NavTab.SCHEDULE)
        core.getScheduleViewModel(selectedScheduleDay, selectedScheduleFilter) { raw ->
            try {
                scheduleVm = JSONObject(raw)
            } catch (_: Exception) {
            }
        }
    }

    fun refreshHifz() {
        dirtyTabs.remove(NavTab.HIFZ)
        core.getHifzViewModel(activeHifzListTab) { raw ->
            try {
                hifzVm = JSONObject(raw)
            } catch (_: Exception) {
            }
        }
    }

    fun refreshIbadahToday() {
        core.getIbadahTodayViewModel { raw ->
            try {
                ibadahTodayVm = JSONObject(raw)
            } catch (_: Exception) {
            }
        }
    }

    fun refreshIbadahStats() {
        core.getIbadahStatsViewModel(ibadahStatsRange) { raw ->
            try {
                ibadahStatsVm = JSONObject(raw)
            } catch (_: Exception) {
            }
        }
    }

    fun refreshSystem(forceHelp: Boolean = false) {
        dirtyTabs.remove(NavTab.SYSTEM)
        core.getSystemViewModel { raw ->
            try {
                val obj = JSONObject(raw)
                systemVm = obj
                val pref = obj.optString("themePreference", "system")
                val dark = when (pref) {
                    "dark" -> true
                    "light" -> false
                    else -> systemDarkProvider()
                }
                onThemeApply(dark)
                val l = obj.optString("lang", "id")
                val tm = obj.optString("tapFeedbackMode", "haptic")
                quranWebViewHolder?.syncThemeAndLang(pref, l, tm)
                if (forceHelp || l != lastHelpLang || helpBooks == null) {
                    refreshHelpBooks(l)
                }
            } catch (_: Exception) {
            }
        }
    }

    fun refreshHelpBooks(targetLang: String = lang) {
        lastHelpLang = targetLang
        core.getHelpBooks(targetLang) { raw ->
            try {
                helpBooks = JSONArray(raw)
            } catch (_: Exception) {
            }
        }
    }

    fun dispatch(
        action: JSONObject,
        toastMessage: String? = null,
        onUnchanged: (() -> Unit)? = null,
        after: (() -> Unit)? = null
    ) {
        clearAlarmDedupeBeforeAction(action)
        core.dispatch(action.toString()) { res ->
            if (res.changed) {
                updateRawStateJson(res.stateJson)
                stateMutationEpoch += 1
                refreshHome()
                val panels = res.dirtyPanels.toSet()
                val touchesSchedule = panels.contains("schedule")
                val touchesHifz = panels.contains("hifz")
                val touchesWorship = panels.contains("prayer") || touchesSchedule
                val touchesSystem = panels.contains("system") || panels.contains("prayer")

                if (touchesSchedule) {
                    if (activeTab == NavTab.SCHEDULE) refreshSchedule()
                    else dirtyTabs.add(NavTab.SCHEDULE)
                }
                if (touchesHifz) {
                    if (activeTab == NavTab.HIFZ) refreshHifz()
                    else dirtyTabs.add(NavTab.HIFZ)
                }
                if (touchesWorship) {
                    if (activeTab == NavTab.WORSHIP || showWorshipModal) {
                        refreshIbadahToday()
                        refreshIbadahStats()
                        if (activeTab == NavTab.WORSHIP && !touchesSystem) {
                            dirtyTabs.remove(NavTab.WORSHIP)
                        }
                        if (showWorshipModal && !touchesSystem) {
                            worshipModalDirty = false
                        }
                    } else {
                        dirtyTabs.add(NavTab.WORSHIP)
                        worshipModalDirty = true
                    }
                }
                if (touchesSystem) {
                    if (activeTab == NavTab.SYSTEM || activeTab == NavTab.WORSHIP || showWorshipModal || onboardingRequired) {
                        refreshSystem(forceHelp = false)
                        if (activeTab == NavTab.WORSHIP) dirtyTabs.remove(NavTab.WORSHIP)
                        if (showWorshipModal) worshipModalDirty = false
                    } else {
                        dirtyTabs.add(NavTab.SYSTEM)
                        dirtyTabs.add(NavTab.WORSHIP)
                        worshipModalDirty = true
                    }
                }
                if (toastMessage != null) showToast(toastMessage)
            } else {
                onUnchanged?.invoke()
            }
            after?.invoke()
        }
    }

    fun dispatchType(type: String, toastMessage: String? = null) {
        dispatch(JSONObject().put("type", type), toastMessage)
    }

    private fun refreshTabTargets(tab: NavTab) {
        when (tab) {
            NavTab.HOME -> refreshHome()
            NavTab.SCHEDULE -> refreshSchedule()
            NavTab.HIFZ -> refreshHifz()
            NavTab.WORSHIP -> {
                dirtyTabs.remove(NavTab.WORSHIP)
                worshipModalDirty = false
                refreshIbadahToday()
                refreshIbadahStats()
                refreshSystem(false)
            }
            NavTab.SYSTEM -> {
                surfaceState = onSurfaceRead()
                refreshSystem(false)
            }
            NavTab.QURAN -> {}
        }
    }

    private fun hasCachedVmForTab(tab: NavTab): Boolean = when (tab) {
        NavTab.HOME -> homeVm != null
        NavTab.SCHEDULE -> scheduleVm != null
        NavTab.HIFZ -> hifzVm != null
        NavTab.WORSHIP -> systemVm != null && ibadahTodayVm != null && ibadahStatsVm != null
        NavTab.SYSTEM -> systemVm != null
        NavTab.QURAN -> true
    }

    fun consumeInstantTabSwitch(): Boolean {
        val flag = instantTabSwitchPending
        instantTabSwitchPending = false
        return flag
    }

    fun updateQuranBottomNavHeight(heightPx: Int) {
        if (heightPx > 0) {
            quranBottomNavHeightPx = heightPx
            quranWebViewHolder?.updateBottomNavHeightPx(heightPx)
        }
    }

    private fun cancelPendingQuranMount() {
        pendingQuranMountRunnable?.let { mainHandler.removeCallbacks(it) }
        pendingQuranMountRunnable = null
    }

    private fun mountQuranWebViewForOpen(seq: Int) {
        cancelPendingQuranMount()
        if (quranWebViewCreated) return
        val mountTask = Runnable {
            pendingQuranMountRunnable = null
            if (seq == quranOpenSeq && activeTab == NavTab.QURAN) {
                quranWebViewCreated = true
            }
        }
        pendingQuranMountRunnable = mountTask
        mainHandler.postDelayed(mountTask, 190L)
    }

    fun evictQuranWebView() {
        cancelPendingQuranMount()
        quranWebViewHolder?.persistPrefs()
        quranWebViewHolder?.destroy()
        quranWebViewCreated = false
        quranHifzDockOpen = false
    }

    fun destroyQuranWebView() {
        cancelPendingQuranMount()
        quranWebViewHolder?.destroy()
        quranWebViewHolder = null
        quranWebViewCreated = false
        quranHifzDockOpen = false
    }

    fun handleQuranBack() {
        val holder = quranWebViewHolder
        if (holder == null || !quranWebViewCreated) {
            selectTab(lastNativeTab)
            return
        }
        holder.handleBack {
            selectTab(lastNativeTab)
        }
    }

    fun selectTab(tab: NavTab, instant: Boolean = false, onOpenQuran: () -> Unit = {}) {
        if (tab == NavTab.QURAN) {
            if (quranWebViewHolder == null) {
                onOpenQuran()
                return
            }
            if (activeTab == NavTab.QURAN) return
            pendingTabRefreshRunnable?.let { mainHandler.removeCallbacks(it) }
            pendingTabRefreshRunnable = null
            tabSelectionEpoch += 1
            lastNativeTab = activeTab
            quranHifzDockOpen = false
            activeTab = NavTab.QURAN
            val seq = ++quranOpenSeq
            mountQuranWebViewForOpen(seq)
            openQuranWithCurrentTarget(jumpOverride = null) { payload, jumpJson ->
                if (seq == quranOpenSeq && activeTab == NavTab.QURAN) {
                    quranWebViewHolder?.openWithPayload(payload, jumpJson)
                    if (quranBottomNavHeightPx > 0) {
                        quranWebViewHolder?.updateBottomNavHeightPx(quranBottomNavHeightPx)
                    }
                }
            }
            return
        }
        cancelPendingQuranMount()
        pendingTabRefreshRunnable?.let { mainHandler.removeCallbacks(it) }
        pendingTabRefreshRunnable = null
        tabSelectionEpoch += 1
        val epoch = tabSelectionEpoch
        val wasTabChanged = activeTab != tab
        val comingFromQuran = activeTab == NavTab.QURAN
        if (comingFromQuran) {
            liveNowMs = System.currentTimeMillis()
            quranHifzDockOpen = false
            if (lastNativeTab != tab) {
                instantTabSwitchPending = true
            }
        } else if (instant && wasTabChanged) {
            instantTabSwitchPending = true
        }
        lastNativeTab = tab
        activeTab = tab

        val isDirty = tab in dirtyTabs
        if (!hasCachedVmForTab(tab) || !wasTabChanged || instant || isDirty) {
            refreshTabTargets(tab)
            return
        }
        // Defer QuickJS re-evaluation until after the 240ms Shared Axis X transition finishes
        // so screen slides stay locked to 60/120Hz with zero mid-animation recompositions.
        if (tab == NavTab.SYSTEM) {
            surfaceState = onSurfaceRead()
        }
        val runnable = Runnable {
            pendingTabRefreshRunnable = null
            if (tabSelectionEpoch == epoch && activeTab == tab) {
                refreshTabTargets(tab)
            }
        }
        pendingTabRefreshRunnable = runnable
        mainHandler.postDelayed(runnable, 340L)
    }

    fun openWorshipModal(initialTab: String = "today") {
        worshipModalInitialTab = initialTab
        worshipTabMode = initialTab
        showWorshipModal = true
        val needsTodayOrStats =
            ibadahTodayVm == null || ibadahStatsVm == null || worshipModalDirty || NavTab.WORSHIP in dirtyTabs
        if (needsTodayOrStats) {
            refreshIbadahToday()
            refreshIbadahStats()
            worshipModalDirty = false
            if (NavTab.SYSTEM !in dirtyTabs) {
                dirtyTabs.remove(NavTab.WORSHIP)
            }
        }
        if (systemVm == null || NavTab.SYSTEM in dirtyTabs) {
            refreshSystem(false)
            dirtyTabs.remove(NavTab.WORSHIP)
        }
    }

    fun openHelpModal(bookIdx: Int = 0) {
        helpInitialBookIdx = bookIdx
        showHelpModal = true
        if (helpBooks == null) refreshHelpBooks(lang)
    }

    fun openQuranFromStartPill(startPage: Int?, startSurah: Int?, startAyah: Int?) {
        if (quranWebViewHolder == null) return
        pendingTabRefreshRunnable?.let { mainHandler.removeCallbacks(it) }
        pendingTabRefreshRunnable = null
        tabSelectionEpoch += 1
        if (activeTab != NavTab.QURAN) {
            lastNativeTab = activeTab
        }
        quranHifzDockOpen = false
        activeTab = NavTab.QURAN

        val jumpOverride = if (startPage != null && startPage in 1..604) {
            JSONObject().put("page", startPage).apply {
                if (startSurah != null && startSurah in 1..114) {
                    put(
                        "ref",
                        JSONObject()
                            .put("surah", startSurah)
                            .put("ayah", (startAyah ?: 1).coerceAtLeast(1))
                    )
                }
            }
        } else null

        val seq = ++quranOpenSeq
        mountQuranWebViewForOpen(seq)
        openQuranWithCurrentTarget(jumpOverride = jumpOverride) { payload, jumpJson ->
            if (seq == quranOpenSeq && activeTab == NavTab.QURAN) {
                quranWebViewHolder?.openWithPayload(payload, jumpJson)
                if (quranBottomNavHeightPx > 0) {
                    quranWebViewHolder?.updateBottomNavHeightPx(quranBottomNavHeightPx)
                }
            }
        }
    }

    fun openQuranWithCurrentTarget(
        jumpOverride: JSONObject? = null,
        onLaunch: (String, String?) -> Unit
    ) {
        val jumpJson = jumpOverride?.toString()
        core.getQuranTargetHighlight(buildUiCtxJson()) { targetRaw ->
            val payload = try {
                val obj = JSONObject(targetRaw)
                obj.put("lang", lang)
                obj.put("themePreference", themePreference)
                obj.put("tapFeedbackMode", tapFeedbackMode)
                obj.put("hifzEnabled", homeVm?.optBoolean("isHifzActive", false) == true)
                obj.toString()
            } catch (_: Exception) {
                JSONObject()
                    .put("lang", lang)
                    .put("themePreference", themePreference)
                    .put("tapFeedbackMode", tapFeedbackMode)
                    .toString()
            }
            onLaunch(payload, jumpJson)
        }
    }

    fun handleBack(): Boolean {
        if (showAddActivityModal) {
            showAddActivityModal = false
            editingRoutineId = null
            return true
        }
        if (showHelpModal) {
            showHelpModal = false
            return true
        }
        if (showWorshipModal) {
            showWorshipModal = false
            return true
        }
        if (activeTab != NavTab.HOME) {
            selectTab(NavTab.HOME) {}
            return true
        }
        return false
    }
    
    fun handleHomeIntent() {
        if (onboardingRequired) return
        showAddActivityModal = false
        editingRoutineId = null
        showHelpModal = false
        showWorshipModal = false
        quranHifzDockOpen = false
        if (activeTab != NavTab.HOME) {
            selectTab(NavTab.HOME)
        }
    }

    fun handleNavSpanStep(delta: Int) {
        val vm = homeVm ?: return
        val navMeta = vm.optJSONObject("navMeta")
        val previewNav = navMeta?.optJSONObject("previewStepNav")
        val customNav = navMeta?.optJSONObject("customHifzNav")
        val stepperCard = vm.optJSONObject("stepperCard")
        val rxCard = vm.optJSONObject("prescriptionCard")
        val isStepperVis = stepperCard != null && stepperCard.optBoolean("visible", false)
        val card = if (isStepperVis) stepperCard else rxCard
        val spansArr = card?.optJSONArray("spans")
        val spanTotal = (spansArr?.length() ?: 0).coerceAtLeast(1)
        val curSpanIdx = card?.optInt("activeSpanIdx", activeSpanIndex) ?: activeSpanIndex

        if (previewNav != null) {
            val totalSteps = previewNav.optInt("totalSteps", 1).coerceAtLeast(1)
            val curStepIdx = previewNav.optInt("curStepIdx", previewSubStep)
            if (delta > 0) {
                if (curSpanIdx < spanTotal - 1) {
                    activeSpanIndex = curSpanIdx + 1
                    pendingNavToLastSpan = false
                    refreshHome()
                } else if (curStepIdx < totalSteps - 1) {
                    previewSubStep = curStepIdx + 1
                    activeSpanIndex = 0
                    pendingNavToLastSpan = false
                    refreshHome()
                }
            } else if (delta < 0) {
                if (curSpanIdx > 0) {
                    activeSpanIndex = curSpanIdx - 1
                    pendingNavToLastSpan = false
                    refreshHome()
                } else if (curStepIdx > 0) {
                    previewSubStep = curStepIdx - 1
                    pendingNavToLastSpan = true
                    refreshHome()
                }
            }
            return
        }

        if (customNav != null) {
            val totalParts = customNav.optInt("totalParts", 1).coerceAtLeast(1)
            val curPartIdx = customNav.optInt("curPartIdx", customHifzPartIndex)
            if (delta > 0) {
                if (curSpanIdx < spanTotal - 1) {
                    activeSpanIndex = curSpanIdx + 1
                    pendingNavToLastSpan = false
                    refreshHome()
                } else if (curPartIdx < totalParts - 1) {
                    customHifzPartIndex = curPartIdx + 1
                    activeSpanIndex = 0
                    pendingNavToLastSpan = false
                    refreshHome()
                }
            } else if (delta < 0) {
                if (curSpanIdx > 0) {
                    activeSpanIndex = curSpanIdx - 1
                    pendingNavToLastSpan = false
                    refreshHome()
                } else if (curPartIdx > 0) {
                    customHifzPartIndex = curPartIdx - 1
                    pendingNavToLastSpan = true
                    refreshHome()
                }
            }
            return
        }

        val nextIdx = (curSpanIdx + delta).coerceIn(0, spanTotal - 1)
        if (nextIdx != curSpanIdx) {
            activeSpanIndex = nextIdx
            pendingNavToLastSpan = false
            refreshHome()
        }
    }

    fun stepPreviewSubStep(delta: Int) {
        val previewNav = homeVm?.optJSONObject("navMeta")?.optJSONObject("previewStepNav")
        if (previewNav != null) {
            val total = previewNav.optInt("totalSteps", 1).coerceAtLeast(1)
            val cur = previewNav.optInt("curStepIdx", previewSubStep)
            val nextStep = ((cur + delta) % total + total) % total
            previewSubStep = nextStep
            activeSpanIndex = if (delta < 0) 99 else 0
            pendingNavToLastSpan = delta < 0
            refreshHome()
            return
        }
        handleNavSpanStep(delta)
    }

    fun stepActiveSpan(delta: Int) {
        handleNavSpanStep(delta)
    }

    fun showToast(message: String?) {
        if (!message.isNullOrBlank()) {
            toastSeq += 1
            showToastText = message
        }
    }

    fun applyGpsLocation(lat: Double, lon: Double, label: String, tzOffsetHours: Double) {
        val loc = JSONObject()
            .put("lat", lat)
            .put("lon", lon)
            .put("label", label)
            .put("tzOffsetHours", tzOffsetHours)
            .put("hasFix", true)
        dispatch(
            JSONObject()
                .put("type", "UPDATE_PRAYER")
                .put("prayerSource", "gps")
                .put("gpsLocation", loc),
            toastMessage = if (isEn) "GPS location updated" else "Lokasi GPS diperbarui"
        )
    }

    fun exportBackup(onReady: (String, String) -> Unit) {
        val extraStores = try {
            onReadBackupExtraStores()
        } catch (_: Exception) {
            "{}"
        }
        core.exportBackup(extraStores) { jsonPayload ->
            val dateStr = homeVm?.optString("dateStr", "backup") ?: "backup"
            val name = "rutinitas-hafiz-backup-$dateStr.json"
            onReady(name, jsonPayload)
        }
    }

    fun importBackupRaw(rawEnvelopeJson: String, onDone: (Boolean, String) -> Unit) {
        core.importBackup(rawEnvelopeJson, lang) { rawRes ->
            try {
                val res = JSONObject(rawRes)
                val ok = res.optBoolean("ok", false)
                val msg = res.optString(
                    "message",
                    if (ok) {
                        if (isEn) "Backup restored." else "Cadangan berhasil dipulihkan."
                    } else {
                        if (isEn) "Invalid backup file." else "File cadangan tidak valid."
                    }
                )
                if (ok) {
                    val stores = res.optJSONObject("stores")
                    if (stores != null) {
                        onRestoreBackupExtraStores(stores)
                        if (stores.has("quranPrefs") && activeTab != NavTab.QURAN) {
                            evictQuranWebView()
                        }
                    }
                    surfaceState = onSurfaceRead()
                    stateMutationEpoch += 1
                    refreshAll(forceHelp = true)
                }
                onDone(ok, msg)
            } catch (_: Exception) {
                onDone(false, if (isEn) "Invalid backup file." else "File cadangan tidak valid.")
            }
        }
    }

    fun formatNativeClock(nowMs: Long): String {
        reusableCalendar.timeInMillis = nowMs
        val h = reusableCalendar.get(Calendar.HOUR_OF_DAY)
        val m = reusableCalendar.get(Calendar.MINUTE)
        val s = reusableCalendar.get(Calendar.SECOND)
        return if (timeFormat == "24h") {
            String.format(Locale.US, "%02d:%02d:%02d", h, m, s)
        } else {
            val amPm = if (h >= 12) "PM" else "AM"
            val h12 = when {
                h == 0 -> 12
                h > 12 -> h - 12
                else -> h
            }
            String.format(Locale.US, "%d:%02d:%02d %s", h12, m, s, amPm)
        }
    }

    fun formatHMS(totalSeconds: Long): String {
        val safe = totalSeconds.coerceAtLeast(0L)
        val hrs = safe / 3600L
        val mins = (safe % 3600L) / 60L
        val secs = safe % 60L
        return if (hrs > 0L) {
            String.format(Locale.US, "%d:%02d:%02d", hrs, mins, secs)
        } else {
            String.format(Locale.US, "%02d:%02d", mins, secs)
        }
    }

    data class LiveTimerState(
        val displayText: String,
        val labelText: String,
        val labelVisible: Boolean,
        val isExpired: Boolean
    )

    fun computeLiveTimerState(nowMs: Long): LiveTimerState {
        val vm = homeVm ?: return LiveTimerState("00:00", "", false, false)
        val timer = vm.optJSONObject("timer") ?: return LiveTimerState("00:00", "", false, false)
        val timerEndsAtMs = if (vm.isNull("timerEndsAtMs")) 0L else vm.optLong("timerEndsAtMs", 0L)
        val timerStartedAtMs = if (vm.isNull("timerStartedAtMs")) 0L else vm.optLong("timerStartedAtMs", 0L)
        val timerDurSecs = vm.optLong("timerDurSecs", 0L)
        val windowEndsAtMs = if (vm.isNull("windowEndsAtMs")) 0L else vm.optLong("windowEndsAtMs", 0L)
        val isPrimaryHifzActive = timer.optBoolean("isPrimaryHifzActive", false)
        val isReadyFlex = vm.optBoolean("isReadyFlex", false)
        val isRunningFlex = vm.optBoolean("isRunningFlex", false)
        val baseLabel = timer.optString("label", "")
        val baseLabelVis = timer.optBoolean("labelVisible", false)

        // Exact parity with home-renderer.js lines 1506-1561:
        if (isPrimaryHifzActive) {
            val winMins = timer.optInt("windowMins", 90)
            if (isReadyFlex) {
                val isWindowRunning = timer.optBoolean("isWindowRunning", false)
                val startRemSecs = timer.optLong("milestoneStartRemSecs", 0L)
                val lbl = if (isWindowRunning) {
                    if (isEn) "$winMins-MIN WINDOW LEFT" else "SISA RENTANG $winMins MENIT"
                } else {
                    if (isEn) "$winMins-MIN WINDOW" else "RENTANG $winMins MENIT"
                }
                return LiveTimerState(formatHMS(startRemSecs), lbl, true, false)
            }
            if (isRunningFlex || timerEndsAtMs > 0L) {
                val stepDiffMs = if (timerEndsAtMs > 0L) timerEndsAtMs - nowMs else -1L
                val milestoneEndSecs = timer.optLong("milestoneEndSecs", 0L)
                val isAudit = timer.optBoolean("isSundayAuditStep", false)
                val stepIdx = timer.optInt("milestoneStepIdx", 0)
                return if (stepDiffMs > 0L) {
                    val targetSecs = (stepDiffMs + 999L) / 1000L
                    val lbl = if (isEn) "$winMins-MIN WINDOW LEFT" else "SISA RENTANG $winMins MENIT"
                    LiveTimerState(formatHMS(milestoneEndSecs + targetSecs), lbl, true, false)
                } else {
                    val curOverrun = if (timerStartedAtMs > 0L) {
                        (((nowMs - timerStartedAtMs) / 1000L) - timerDurSecs).coerceAtLeast(0L)
                    } else if (timerEndsAtMs > 0L) {
                        ((-stepDiffMs) / 1000L).coerceAtLeast(0L)
                    } else {
                        timer.optLong("overrunSecs", 0L).coerceAtLeast(0L)
                    }
                    val plusStr = "+${formatHMS(curOverrun)}"
                    val lbl = when {
                        stepIdx == 0 -> if (isEn) "MANZIL TIME UP · $plusStr" else "BATAS MANZIL HABIS · $plusStr"
                        stepIdx == 1 -> if (isEn) "SABQI TIME UP · $plusStr" else "BATAS SABQI HABIS · $plusStr"
                        isAudit -> if (isEn) "AUDIT TIME UP · $plusStr" else "BATAS AUDIT HABIS · $plusStr"
                        else -> if (isEn) "SABAQ TIME UP · $plusStr" else "BATAS SABAQ HABIS · $plusStr"
                    }
                    LiveTimerState(formatHMS(milestoneEndSecs), lbl, true, true)
                }
            }
            return LiveTimerState(
                timer.optString("displayText", "00:00"),
                baseLabel,
                baseLabelVis,
                timer.optBoolean("isExpired", false)
            )
        }

        if (isReadyFlex) {
            return LiveTimerState(
                timer.optString("displayText", "00:00"),
                baseLabel,
                baseLabelVis,
                false
            )
        }

        if (timerEndsAtMs > 0L) {
            val diffMs = timerEndsAtMs - nowMs
            val isExpired = isRunningFlex && diffMs <= 0L
            val lblVis = if (isRunningFlex) false else baseLabelVis
            val lblTxt = if (isRunningFlex) "" else baseLabel
            return if (diffMs > 0L) {
                LiveTimerState(formatHMS((diffMs + 999L) / 1000L), lblTxt, lblVis, false)
            } else {
                LiveTimerState("00:00", lblTxt, lblVis, isExpired || !isRunningFlex)
            }
        }
        if (windowEndsAtMs > 0L) {
            val diffMs = windowEndsAtMs - nowMs
            return if (diffMs > 0L) {
                LiveTimerState(formatHMS((diffMs + 999L) / 1000L), baseLabel, baseLabelVis, false)
            } else {
                LiveTimerState("00:00", baseLabel, baseLabelVis, true)
            }
        }
        return LiveTimerState(
            timer.optString("displayText", "00:00"),
            baseLabel,
            baseLabelVis,
            timer.optBoolean("isExpired", false)
        )
    }

    fun computeLiveTimerDisplay(nowMs: Long): Pair<String, Boolean> {
        val st = computeLiveTimerState(nowMs)
        return Pair(st.displayText, st.isExpired)
    }

    fun computeLiveContinuousProgress(nowMs: Long): Float {
        val vm = homeVm ?: return 0f
        if (vm.optBoolean("isReadyFlex", false)) return 1f
        val cont = vm.optJSONObject("continuousProgress")
        val barMode = cont?.optString("mode", "")?.takeIf { it.isNotBlank() }
            ?: vm.optJSONObject("stepperBars")?.optString("mode", "timer")
            ?: "timer"
        val contTotalSecs = cont?.optLong("totalSecs", 0L) ?: 0L
        val timerEndsAtMs = if (vm.isNull("timerEndsAtMs")) 0L else vm.optLong("timerEndsAtMs", 0L)
        val windowEndsAtMs = if (vm.isNull("windowEndsAtMs")) 0L else vm.optLong("windowEndsAtMs", 0L)
        val timerDurSecs = vm.optLong("timerDurSecs", 0L)
        val stepTotalSecs = vm.optLong("stepTotalSecs", 0L)
        val timerObj = vm.optJSONObject("timer")

        // Exact parity with home-renderer.js lines 1493-1504:
        return if (barMode == "wait") {
            val totalSecs = when {
                contTotalSecs > 0L -> contTotalSecs
                stepTotalSecs > 0L -> stepTotalSecs
                else -> 0L
            }
            if (totalSecs <= 1L) {
                1f
            } else {
                val targetSecs = when {
                    windowEndsAtMs > 0L -> ((windowEndsAtMs - nowMs).coerceAtLeast(0L) + 999L) / 1000L
                    timerEndsAtMs > 0L -> ((timerEndsAtMs - nowMs).coerceAtLeast(0L) + 999L) / 1000L
                    else -> timerObj?.optLong("targetSecs", 0L) ?: 0L
                }
                (1f - (targetSecs.toFloat() / totalSecs.toFloat())).coerceIn(0f, 1f)
            }
        } else {
            val totalSecs = when {
                contTotalSecs > 0L -> contTotalSecs
                timerDurSecs > 0L -> timerDurSecs
                stepTotalSecs > 0L -> stepTotalSecs
                else -> 1L
            }.coerceAtLeast(1L)
            val targetSecs = when {
                timerEndsAtMs > 0L -> ((timerEndsAtMs - nowMs).coerceAtLeast(0L) + 999L) / 1000L
                else -> timerObj?.optLong("targetSecs", 0L) ?: 0L
            }
            (targetSecs.toFloat() / totalSecs.toFloat()).coerceIn(0f, 1f)
        }
    }
}
