package com.rutinitas.hafiz.ui.compose

import android.content.Context
import android.os.Looper
import androidx.test.core.app.ApplicationProvider
import com.rutinitas.hafiz.core.CoreEngineClient
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.util.Calendar
import java.util.TimeZone
import java.util.concurrent.TimeUnit

/**
 * Layer 3: JVM unit tests for [CoreUiController], live timer/progress math,
 * ViewModel key contracts, backup extra-store callbacks, and Quran launch payload.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class CoreUiControllerTest {

    private class FakeCoreEngine(context: Context) : CoreEngineClient(context, null, "1.4.0") {
        var nextStateJson: String = JSONObject().put("completedDate", "2026-11-16").toString()
        var nextRolledOver: Boolean = false
        var nextDispatchChanged: Boolean = true
        var nextDirtyPanels: Array<String> = arrayOf("schedule")
        var bootRolloverCalls: Int = 0
        var homeVmCalls: Int = 0
        var scheduleVmCalls: Int = 0
        var hifzVmCalls: Int = 0
        var ibadahTodayCalls: Int = 0
        var ibadahStatsCalls: Int = 0
        var systemVmCalls: Int = 0
        var lastDispatchedAction: JSONObject? = null
        var lastExportExtraStores: String? = null
        var lastImportedRaw: String? = null

        var homeVmPayload: JSONObject = defaultHomeVm()
        var scheduleVmPayload: JSONObject = JSONObject()
            .put("cards", JSONArray())
            .put("topLane", JSONArray())
            .put("midLane", JSONArray())
            .put("bottomLane", JSONArray())
            .put("sleepZones", JSONArray())
            .put("filters", JSONArray())
            .put("profile", JSONObject())
            .put("hasThreeLanes", true)
        var hifzVmPayload: JSONObject = JSONObject()
            .put("hifzEnabled", true)
            .put("phase", "low")
            .put("sabaqTitle", "Sabaq")
            .put("sabaqSummary", "")
            .put("manzilSummary", "")
            .put("frontier", JSONObject())
            .put("controls", JSONObject())
            .put("corpus", JSONObject())
            .put("manzil", JSONObject())
        var ibadahTodayPayload: JSONObject = JSONObject()
            .put("anyEnabled", true)
            .put("presets", JSONArray())
            .put("prayers", JSONArray())
            .put("sunnah", JSONArray())
        var ibadahStatsPayload: JSONObject = JSONObject().put("range", "30d")
        var systemVmPayload: JSONObject = JSONObject()
            .put("lang", "id")
            .put("timeFormat", "12h")
            .put("themePreference", "dark")
            .put("tapFeedbackMode", "haptic")
            .put("advanced", JSONObject())
            .put("prayer", JSONObject())
            .put("headings", JSONObject())
            .put("timerAlarmEnabled", true)
        var quranHighlightPayload: JSONObject = JSONObject()
            .put("page", 592)
            .put("surah", 87)
            .put("ayah", 1)
        var importResponseJson: String = JSONObject()
            .put("ok", true)
            .put("message", "Restored")
            .put("stores", JSONObject().put("nativePrefs", JSONObject().put("favoriteItems", JSONArray())))
            .toString()

        override fun bootRollover(callback: Callback<RolloverResult>?) {
            bootRolloverCalls += 1
            callback?.onResult(RolloverResult(nextStateJson, nextRolledOver))
        }

        override fun getStateJson(callback: Callback<String>?) {
            callback?.onResult(nextStateJson)
        }

        override fun dispatch(actionJson: String?, callback: Callback<DispatchResult>?) {
            lastDispatchedAction = actionJson?.let { JSONObject(it) }
            callback?.onResult(DispatchResult(nextStateJson, nextDispatchChanged, nextDirtyPanels))
        }

        override fun getHomeViewModel(uiCtxJson: String?, callback: Callback<String>?) {
            homeVmCalls += 1
            callback?.onResult(homeVmPayload.toString())
        }

        override fun getScheduleViewModel(dayOfWeek: Int, filter: String?, callback: Callback<String>?) {
            scheduleVmCalls += 1
            callback?.onResult(scheduleVmPayload.toString())
        }

        override fun getHifzViewModel(activeListTab: String?, callback: Callback<String>?) {
            hifzVmCalls += 1
            callback?.onResult(hifzVmPayload.toString())
        }

        override fun getIbadahTodayViewModel(callback: Callback<String>?) {
            ibadahTodayCalls += 1
            callback?.onResult(ibadahTodayPayload.toString())
        }

        override fun getIbadahStatsViewModel(range: String?, callback: Callback<String>?) {
            ibadahStatsCalls += 1
            callback?.onResult(ibadahStatsPayload.toString())
        }

        override fun getSystemViewModel(callback: Callback<String>?) {
            systemVmCalls += 1
            callback?.onResult(systemVmPayload.toString())
        }

        override fun getHelpBooks(lang: String?, callback: Callback<String>?) {
            callback?.onResult(JSONArray().put(JSONObject().put("title", "Guide")).toString())
        }

        override fun getQuranTargetHighlight(uiCtxJson: String?, callback: Callback<String>?) {
            callback?.onResult(quranHighlightPayload.toString())
        }

        override fun exportBackup(extraStoresJson: String?, callback: Callback<String>?) {
            lastExportExtraStores = extraStoresJson
            callback?.onResult("{\"version\":1,\"extra\":$extraStoresJson}")
        }

        override fun importBackup(rawEnvelopeJson: String?, lang: String?, callback: Callback<String>?) {
            lastImportedRaw = rawEnvelopeJson
            callback?.onResult(importResponseJson)
        }
    }

    private fun newController(
        fake: FakeCoreEngine,
        onTheme: (Boolean) -> Unit = {},
        onReadExtra: () -> String = { "{\"nativePrefs\":{\"favoriteItems\":[\"a\"]}}" },
        onRestoreExtra: (JSONObject) -> Unit = {}
    ): CoreUiController {
        val ctx = ApplicationProvider.getApplicationContext<Context>()
        return CoreUiController(
            core = fake,
            onSurfaceRead = { NativeSurfaceSnapshot(lockScreen = true, notification = true) },
            onThemeApply = onTheme,
            systemDarkProvider = { false },
            hasAndroidBridge = true,
            appContext = ctx,
            onReadBackupExtraStores = onReadExtra,
            onRestoreBackupExtraStores = onRestoreExtra
        )
    }

    @Test
    fun optStringOrEmpty_handlesJsonNullMissingAndStrings() {
        val obj = JSONObject("""{"present":"hello","nilVal":null}""")
        assertEquals("hello", obj.optStringOrEmpty("present"))
        assertEquals("", obj.optStringOrEmpty("nilVal"))
        assertEquals("", obj.optStringOrEmpty("missing"))
    }

    @Test
    fun boot_hydratesAllViewModelsAndAppliesTheme() {
        val ctx = ApplicationProvider.getApplicationContext<Context>()
        val fake = FakeCoreEngine(ctx)
        var appliedDark: Boolean? = null
        val controller = newController(fake, onTheme = { appliedDark = it })

        controller.boot()

        assertEquals(1, fake.bootRolloverCalls)
        assertNotNull(controller.homeVm)
        assertNotNull(controller.scheduleVm)
        assertNotNull(controller.hifzVm)
        assertNotNull(controller.ibadahTodayVm)
        assertNotNull(controller.ibadahStatsVm)
        assertNotNull(controller.systemVm)
        assertNotNull(controller.helpBooks)
        assertEquals(true, appliedDark)
        assertEquals("dark", controller.themePreference)
    }

    @Test
    fun selectTab_dirtyPanelTriggersImmediateRefreshAndHandleBackUnwindsModals() {
        val ctx = ApplicationProvider.getApplicationContext<Context>()
        val fake = FakeCoreEngine(ctx)
        val controller = newController(fake)
        controller.boot()

        val initialHifzCalls = fake.hifzVmCalls
        fake.nextDirtyPanels = arrayOf("hifz")
        controller.dispatchType("UPDATE_SABAQ")
        // Not on HIFZ tab, so refresh is deferred until tab selection
        assertEquals(initialHifzCalls, fake.hifzVmCalls)

        controller.selectTab(NavTab.HIFZ)
        assertEquals(NavTab.HIFZ, controller.activeTab)
        assertEquals(initialHifzCalls + 1, fake.hifzVmCalls)

        // Modal unwind order: addActivity -> help -> worship -> tab HOME
        controller.showAddActivityModal = true
        controller.showHelpModal = true
        controller.showWorshipModal = true
        assertTrue(controller.handleBack())
        assertFalse(controller.showAddActivityModal)
        assertTrue(controller.handleBack())
        assertFalse(controller.showHelpModal)
        assertTrue(controller.handleBack())
        assertFalse(controller.showWorshipModal)
        assertTrue(controller.handleBack())
        assertEquals(NavTab.HOME, controller.activeTab)
        assertFalse(controller.handleBack())
    }

    @Test
    fun onNativeSecondTick_triggersRolloverOnDateChange() {
        val ctx = ApplicationProvider.getApplicationContext<Context>()
        val fake = FakeCoreEngine(ctx)
        val controller = newController(fake)
        controller.boot()

        val prevTz = TimeZone.getDefault()
        try {
            TimeZone.setDefault(TimeZone.getTimeZone("Asia/Jakarta"))
            val cal = Calendar.getInstance().apply {
                set(2026, Calendar.NOVEMBER, 17, 0, 1, 0)
                set(Calendar.MILLISECOND, 0)
            }
            val beforeRollovers = fake.bootRolloverCalls
            // homeVm.dateStr is "2026-11-16", local date is "2026-11-17"
            controller.onNativeSecondTick(cal.timeInMillis)
            shadowOf(Looper.getMainLooper()).idle()
            assertEquals(beforeRollovers + 1, fake.bootRolloverCalls)
        } finally {
            TimeZone.setDefault(prevTz)
        }
    }

    @Test
    fun computeLiveTimerState_readyFlexRunningAndOverrunParity() {
        val ctx = ApplicationProvider.getApplicationContext<Context>()
        val fake = FakeCoreEngine(ctx)
        val controller = newController(fake)
        val baseNow = 1_794_780_000_000L

        // 1. Primary Hifz Ready-Flex (frozen window timer)
        fake.homeVmPayload = defaultHomeVm(
            isReadyFlex = true,
            isRunningFlex = false,
            timerObj = JSONObject()
                .put("label", "")
                .put("labelVisible", false)
                .put("displayText", "1:30:00")
                .put("isExpired", false)
                .put("targetSecs", 5400)
                .put("overrunSecs", 0)
                .put("isPrimaryHifzActive", true)
                .put("isWindowRunning", false)
                .put("windowMins", 90)
                .put("milestoneStartRemSecs", 5400)
        )
        controller.boot()
        val ready = controller.computeLiveTimerState(baseNow)
        assertEquals("1:30:00", ready.displayText)
        assertEquals("RENTANG 90 MENIT", ready.labelText)
        assertTrue(ready.labelVisible)
        assertFalse(ready.isExpired)

        // 2. Primary Hifz Running countdown (milestoneEnd + remaining step seconds)
        fake.homeVmPayload = defaultHomeVm(
            isReadyFlex = false,
            isRunningFlex = true,
            timerStartedAtMs = baseNow,
            timerEndsAtMs = baseNow + 600_000L,
            timerDurSecs = 600L,
            timerObj = JSONObject()
                .put("label", "")
                .put("labelVisible", true)
                .put("displayText", "1:30:00")
                .put("isExpired", false)
                .put("targetSecs", 600)
                .put("overrunSecs", 0)
                .put("isPrimaryHifzActive", true)
                .put("windowMins", 90)
                .put("milestoneEndSecs", 3600)
                .put("milestoneStepIdx", 0)
        )
        controller.refreshHome()
        val running = controller.computeLiveTimerState(baseNow + 150_000L)
        assertEquals("1:07:30", running.displayText)
        assertEquals("SISA RENTANG 90 MENIT", running.labelText)
        assertFalse(running.isExpired)

        // 3. Primary Hifz Overrun math
        val overrun = controller.computeLiveTimerState(baseNow + 665_000L)
        assertEquals("1:00:00", overrun.displayText)
        assertEquals("BATAS MANZIL HABIS · +01:05", overrun.labelText)
        assertTrue(overrun.isExpired)
    }

    @Test
    fun computeLiveContinuousProgress_waitAndTimerModes() {
        val ctx = ApplicationProvider.getApplicationContext<Context>()
        val fake = FakeCoreEngine(ctx)
        val controller = newController(fake)
        val now = 1_794_780_000_000L

        // Wait mode: 25% remaining => 75% elapsed
        fake.homeVmPayload = defaultHomeVm(
            windowEndsAtMs = now + 25_000L,
            stepTotalSecs = 100L,
            continuousProgress = JSONObject().put("mode", "wait").put("totalSecs", 100L)
        )
        controller.boot()
        assertEquals(0.75f, controller.computeLiveContinuousProgress(now), 0.01f)

        // Timer mode: 40s remaining of 100s => 0.40f
        fake.homeVmPayload = defaultHomeVm(
            timerEndsAtMs = now + 40_000L,
            timerDurSecs = 100L,
            continuousProgress = JSONObject().put("mode", "timer").put("totalSecs", 100L)
        )
        controller.refreshHome()
        assertEquals(0.40f, controller.computeLiveContinuousProgress(now), 0.01f)

        // Ready-flex always returns 1f
        fake.homeVmPayload = defaultHomeVm(isReadyFlex = true)
        controller.refreshHome()
        assertEquals(1f, controller.computeLiveContinuousProgress(now), 0.001f)
    }

    @Test
    fun exportAndImportBackup_roundTripsExtraStoresAndRefreshes() {
        val ctx = ApplicationProvider.getApplicationContext<Context>()
        val fake = FakeCoreEngine(ctx)
        var restoredStores: JSONObject? = null
        val controller = newController(
            fake = fake,
            onReadExtra = { """{"nativePrefs":{"favoriteItems":["x"]}}""" },
            onRestoreExtra = { restoredStores = it }
        )
        controller.boot()

        var exportedName: String? = null
        var exportedJson: String? = null
        controller.exportBackup { name, payload ->
            exportedName = name
            exportedJson = payload
        }
        assertEquals("rutinitas-hafiz-backup-2026-11-16.json", exportedName)
        assertNotNull(exportedJson)
        assertTrue(fake.lastExportExtraStores!!.contains("favoriteItems"))

        var okResult: Boolean? = null
        controller.importBackupRaw("{\"mock\":true}") { ok, _ -> okResult = ok }
        assertEquals(true, okResult)
        assertNotNull(restoredStores)
        assertTrue(restoredStores!!.has("nativePrefs"))
    }

    @Test
    fun openQuranWithCurrentTarget_enrichesPayloadWithLangThemeAndTapMode() {
        val ctx = ApplicationProvider.getApplicationContext<Context>()
        val fake = FakeCoreEngine(ctx)
        fake.homeVmPayload = defaultHomeVm(lang = "en", isHifzActive = true)
        fake.systemVmPayload.put("lang", "en").put("themePreference", "light").put("tapFeedbackMode", "both")
        val controller = newController(fake)
        controller.boot()

        var outPayload: JSONObject? = null
        var outJump: JSONObject? = null
        val jump = JSONObject().put("page", 592).put("ref", JSONObject().put("surah", 87).put("ayah", 1))
        controller.openQuranWithCurrentTarget(jumpOverride = jump) { payload, jumpJson ->
            outPayload = JSONObject(payload)
            outJump = jumpJson?.let { JSONObject(it) }
        }
        assertEquals("en", outPayload!!.getString("lang"))
        assertEquals("light", outPayload!!.getString("themePreference"))
        assertEquals("both", outPayload!!.getString("tapFeedbackMode"))
        assertEquals(true, outPayload!!.getBoolean("hifzEnabled"))
        assertEquals(592, outPayload!!.getInt("page"))
        assertEquals(592, outJump!!.getInt("page"))
        assertEquals(87, outJump!!.getJSONObject("ref").getInt("surah"))
        assertEquals(1, outJump!!.getJSONObject("ref").getInt("ayah"))
    }

    @Test
    fun buildUiCtxJson_includesExpectedKeysAndNullableBlockId() {
        val ctx = ApplicationProvider.getApplicationContext<Context>()
        val fake = FakeCoreEngine(ctx)
        val controller = newController(fake)
        controller.lastRenderedBlockId = null
        val ctxNoBlock = JSONObject(controller.buildUiCtxJson())
        assertFalse(ctxNoBlock.has("lastRenderedBlockId"))
        assertTrue(ctxNoBlock.has("lockScreenSurfaceEnabled"))
        assertTrue(ctxNoBlock.has("notificationSurfaceEnabled"))
        assertTrue(ctxNoBlock.has("activeSpanIndex"))

        controller.lastRenderedBlockId = "primary_hifz"
        val ctxWithBlock = JSONObject(controller.buildUiCtxJson())
        assertEquals("primary_hifz", ctxWithBlock.getString("lastRenderedBlockId"))
        assertNull(controller.homeVm)
    }

    @Test
    fun evaluateForegroundAlarms_firesExpiredOnceAndIgnoresWindowAndDisabled() {
        val ctx = ApplicationProvider.getApplicationContext<Context>()
        val fake = FakeCoreEngine(ctx)
        val controller = newController(fake)
        val startedAt = 1_794_780_000_000L

        // Active expired timer + ignored primary_hifz_window
        fake.nextStateJson = JSONObject()
            .put("timerAlarmEnabled", true)
            .put(
                "blockTimers",
                JSONObject()
                    .put("primary_hifz_window", JSONObject().put("startedAtMs", startedAt).put("durSecs", 10L))
                    .put("primary_hifz_step_0", JSONObject().put("startedAtMs", startedAt).put("durSecs", 60L))
            )
            .toString()
        controller.boot()

        // Not yet expired (50s < 60s)
        controller.onNativeSecondTick(startedAt + 50_000L)
        assertNull(fake.lastDispatchedAction)

        // Expired (61s >= 60s) -> dispatches MARK_ALARMS_FIRED for step_0 only
        controller.onNativeSecondTick(startedAt + 61_000L)
        assertEquals("MARK_ALARMS_FIRED", fake.lastDispatchedAction?.optString("type"))
        val keys = fake.lastDispatchedAction?.optJSONArray("keys")
        assertNotNull(keys)
        assertEquals(1, keys!!.length())
        assertEquals("primary_hifz_step_0", keys.getString(0))

        // Second tick is deduplicated -> does not re-dispatch
        fake.lastDispatchedAction = null
        controller.onNativeSecondTick(startedAt + 65_000L)
        assertNull(fake.lastDispatchedAction)

        // RESET_TODAY clears dedupe so the same timer can fire again
        controller.dispatchType("RESET_TODAY")
        fake.lastDispatchedAction = null
        controller.onNativeSecondTick(startedAt + 70_000L)
        assertEquals("MARK_ALARMS_FIRED", fake.lastDispatchedAction?.optString("type"))

        // When timerAlarmEnabled is false, alarms never fire
        fake.nextStateJson = JSONObject()
            .put("timerAlarmEnabled", false)
            .put(
                "blockTimers",
                JSONObject().put("custom_blk", JSONObject().put("startedAtMs", startedAt).put("durSecs", 10L))
            )
            .toString()
        controller.refreshAll()
        fake.lastDispatchedAction = null
        controller.onNativeSecondTick(startedAt + 120_000L)
        assertNull(fake.lastDispatchedAction)
    }

    @Test
    fun onNativeSecondTick_handlesTransitionExpiryAndSkipsLiveNowOnQuranTab() {
        val ctx = ApplicationProvider.getApplicationContext<Context>()
        val fake = FakeCoreEngine(ctx)
        val controller = newController(fake)
        val baseNow = 1_794_780_000_000L
        fake.homeVmPayload = defaultHomeVm(
            timerStartedAtMs = baseNow,
            timerEndsAtMs = baseNow + 30_000L,
            timerDurSecs = 30L
        ).put("nextTransitionMs", baseNow + 10_000L)
        controller.boot()
        val beforeHome = fake.homeVmCalls
        val beforeRollover = fake.bootRolloverCalls

        val prevTz = TimeZone.getDefault()
        try {
            TimeZone.setDefault(TimeZone.getTimeZone("Asia/Jakarta"))
            // Crosses nextTransitionMs without changing dateStr
            controller.onNativeSecondTick(baseNow + 10_000L)
            assertEquals(beforeRollover, fake.bootRolloverCalls)
            assertTrue(fake.homeVmCalls > beforeHome)

            // Crosses timerEndsAtMs expiry -> refreshes once
            val beforeExpiry = fake.homeVmCalls
            controller.onNativeSecondTick(baseNow + 31_000L)
            assertTrue(fake.homeVmCalls > beforeExpiry)

            // When on QURAN tab, liveNowMs must NOT update
            controller.activeTab = NavTab.QURAN
            val frozenNow = controller.liveNowMs
            controller.onNativeSecondTick(baseNow + 45_000L)
            assertEquals(frozenNow, controller.liveNowMs)
        } finally {
            TimeZone.setDefault(prevTz)
        }
    }

    @Test
    fun onResume_marksDirtyTabsOnlyWhenRolledOver() {
        val ctx = ApplicationProvider.getApplicationContext<Context>()
        val fake = FakeCoreEngine(ctx)
        val controller = newController(fake)
        controller.boot()

        // No rollover -> switching to cached SCHEDULE keeps deferred refresh
        fake.nextRolledOver = false
        controller.onResume()
        val schedBefore = fake.scheduleVmCalls
        controller.selectTab(NavTab.SCHEDULE)
        assertEquals(schedBefore, fake.scheduleVmCalls)

        // Rollover -> marks SCHEDULE/HIFZ/WORSHIP dirty so switching refreshes immediately
        controller.selectTab(NavTab.HOME)
        fake.nextRolledOver = true
        controller.onResume()
        val hifzBefore = fake.hifzVmCalls
        controller.selectTab(NavTab.HIFZ)
        assertEquals(hifzBefore + 1, fake.hifzVmCalls)
    }

    @Test
    fun dispatch_unchangedSkipsRefreshAndToastButCallsCallbacks() {
        val ctx = ApplicationProvider.getApplicationContext<Context>()
        val fake = FakeCoreEngine(ctx)
        val controller = newController(fake)
        controller.boot()

        val epochBefore = controller.stateMutationEpoch
        val homeBefore = fake.homeVmCalls
        fake.nextDispatchChanged = false
        var unchangedCalled = false
        var afterCalled = false
        controller.dispatch(
            action = JSONObject().put("type", "NO_OP"),
            toastMessage = "Should not show",
            onUnchanged = { unchangedCalled = true },
            after = { afterCalled = true }
        )

        assertTrue(unchangedCalled)
        assertTrue(afterCalled)
        assertEquals(epochBefore, controller.stateMutationEpoch)
        assertEquals(homeBefore, fake.homeVmCalls)
        assertNull(controller.showToastText)

        // Changed = true with prayer dirty panel updates worship/system when active
        fake.nextDispatchChanged = true
        fake.nextDirtyPanels = arrayOf("prayer")
        controller.selectTab(NavTab.WORSHIP)
        val worshipBefore = fake.ibadahTodayCalls
        val sysBefore = fake.systemVmCalls
        controller.dispatch(JSONObject().put("type", "TOGGLE_IBADAH_PRESET"), toastMessage = "Saved")
        assertEquals(epochBefore + 1, controller.stateMutationEpoch)
        assertEquals("Saved", controller.showToastText)
        assertEquals(1, controller.toastSeq)
        assertEquals(worshipBefore + 1, fake.ibadahTodayCalls)
        assertEquals(sysBefore + 1, fake.systemVmCalls)
    }

    @Test
    fun selectTab_defersCleanRefreshCancelsStaleAndConsumesInstantFlag() {
        val ctx = ApplicationProvider.getApplicationContext<Context>()
        val fake = FakeCoreEngine(ctx)
        val controller = newController(fake)
        controller.boot()

        // Deferred refresh after 340ms on clean cached tab
        val schedBefore = fake.scheduleVmCalls
        controller.selectTab(NavTab.SCHEDULE)
        assertEquals(schedBefore, fake.scheduleVmCalls)
        shadowOf(Looper.getMainLooper()).idleFor(350L, TimeUnit.MILLISECONDS)
        assertEquals(schedBefore + 1, fake.scheduleVmCalls)

        // Rapid tab switch cancels stale deferred HIFZ refresh
        val hifzBefore = fake.hifzVmCalls
        controller.selectTab(NavTab.HIFZ)
        controller.selectTab(NavTab.HOME)
        shadowOf(Looper.getMainLooper()).idleFor(400L, TimeUnit.MILLISECONDS)
        assertEquals(hifzBefore, fake.hifzVmCalls)

        // Instant switch refreshes immediately and flag is consumed once
        val sysBefore = fake.systemVmCalls
        controller.selectTab(NavTab.SYSTEM, instant = true)
        assertEquals(sysBefore + 1, fake.systemVmCalls)
        assertTrue(controller.consumeInstantTabSwitch())
        assertFalse(controller.consumeInstantTabSwitch())

        // QURAN tab triggers onOpenQuran when quranWebViewHolder == null
        var openQuranCalled = false
        controller.selectTab(NavTab.QURAN) { openQuranCalled = true }
        assertTrue(openQuranCalled)
    }

    @Test
    fun handleHomeIntent_respectsOnboardingAndClearsModals() {
        val ctx = ApplicationProvider.getApplicationContext<Context>()
        val fake = FakeCoreEngine(ctx)
        fake.homeVmPayload = defaultHomeVm().put("onboardingRequired", true)
        val controller = newController(fake)
        controller.boot()
        controller.showHelpModal = true
        controller.activeTab = NavTab.SYSTEM

        controller.handleHomeIntent()
        // Blocked while onboardingRequired == true
        assertTrue(controller.showHelpModal)
        assertEquals(NavTab.SYSTEM, controller.activeTab)

        fake.homeVmPayload = defaultHomeVm().put("onboardingRequired", false)
        controller.refreshHome()
        controller.showAddActivityModal = true
        controller.editingRoutineId = "r1"
        controller.showWorshipModal = true
        controller.quranHifzDockOpen = true

        controller.handleHomeIntent()
        assertFalse(controller.showAddActivityModal)
        assertNull(controller.editingRoutineId)
        assertFalse(controller.showHelpModal)
        assertFalse(controller.showWorshipModal)
        assertFalse(controller.quranHifzDockOpen)
        assertEquals(NavTab.HOME, controller.activeTab)
    }

    @Test
    fun handleNavSpanStep_andStepPreviewSubStep_navigateSpansStepsAndParts() {
        val ctx = ApplicationProvider.getApplicationContext<Context>()
        val fake = FakeCoreEngine(ctx)
        val controller = newController(fake)

        // previewStepNav wrapping across steps
        fake.homeVmPayload = defaultHomeVm()
            .put("navMeta", JSONObject().put("previewStepNav", JSONObject().put("totalSteps", 3).put("curStepIdx", 0)))
            .put(
                "stepperCard",
                JSONObject()
                    .put("visible", true)
                    .put("activeSpanIdx", 1)
                    .put("spans", JSONArray().put("s0").put("s1"))
            )
        controller.boot()
        controller.handleNavSpanStep(1)
        assertEquals(1, controller.previewSubStep)
        assertEquals(0, controller.activeSpanIndex)
        assertFalse(controller.pendingNavToLastSpan)

        // Modular wrap-around on stepPreviewSubStep(-1) from step 0 -> step 2
        controller.stepPreviewSubStep(-1)
        assertEquals(2, controller.previewSubStep)
        assertTrue(controller.pendingNavToLastSpan)

        // customHifzNav forward/backward across parts
        fake.homeVmPayload = defaultHomeVm()
            .put("navMeta", JSONObject().put("customHifzNav", JSONObject().put("totalParts", 2).put("curPartIdx", 0)))
            .put(
                "prescriptionCard",
                JSONObject()
                    .put("visible", true)
                    .put("activeSpanIdx", 0)
                    .put("spans", JSONArray().put("p0"))
            )
        controller.refreshHome()
        controller.handleNavSpanStep(1)
        assertEquals(1, controller.customHifzPartIndex)
        assertEquals(0, controller.activeSpanIndex)
    }

    @Test
    fun refreshHome_appliesUiPatchAndHandlesNullLastRenderedBlockId() {
        val ctx = ApplicationProvider.getApplicationContext<Context>()
        val fake = FakeCoreEngine(ctx)
        fake.homeVmPayload = defaultHomeVm(lang = "en").put(
            "uiPatch",
            JSONObject()
                .put("previewSubStep", 2)
                .put("activeSpanIndex", 3)
                .put("lastSpanContextKey", "ctxA")
                .put("customHifzPartIndex", 1)
                .put("lastCustomHifzContextKey", "ctxB")
                .put("pendingNavToLastSpan", true)
                .put("lastRenderedBlockId", JSONObject.NULL)
        )
        val controller = newController(fake)
        controller.lastRenderedBlockId = "prev_block"
        controller.boot()

        assertEquals(2, controller.previewSubStep)
        assertEquals(3, controller.activeSpanIndex)
        assertEquals("ctxA", controller.lastSpanContextKey)
        assertEquals(1, controller.customHifzPartIndex)
        assertEquals("ctxB", controller.lastCustomHifzContextKey)
        assertTrue(controller.pendingNavToLastSpan)
        assertNull(controller.lastRenderedBlockId)
        assertEquals("en", controller.lang)
        assertTrue(controller.isEn)
    }

    @Test
    fun refreshSystem_resolvesDarkLightAndSystemThemePreferences() {
        val ctx = ApplicationProvider.getApplicationContext<Context>()
        val fake = FakeCoreEngine(ctx)
        var sysDark = true
        var lastDark: Boolean? = null
        val controller = CoreUiController(
            core = fake,
            onSurfaceRead = { NativeSurfaceSnapshot() },
            onThemeApply = { lastDark = it },
            systemDarkProvider = { sysDark },
            appContext = ctx
        )

        fake.systemVmPayload.put("themePreference", "light")
        controller.refreshSystem()
        assertEquals(false, lastDark)

        fake.systemVmPayload.put("themePreference", "dark")
        controller.refreshSystem()
        assertEquals(true, lastDark)

        fake.systemVmPayload.put("themePreference", "system")
        sysDark = false
        controller.refreshSystem()
        assertEquals(false, lastDark)
        sysDark = true
        controller.refreshSystem()
        assertEquals(true, lastDark)
    }

    @Test
    fun formatNativeClock_andFormatHMS_cover12h24hAndBoundaries() {
        val ctx = ApplicationProvider.getApplicationContext<Context>()
        val fake = FakeCoreEngine(ctx)
        val controller = newController(fake)

        assertEquals("00:00", controller.formatHMS(-5L))
        assertEquals("00:59", controller.formatHMS(59L))
        assertEquals("01:05", controller.formatHMS(65L))
        assertEquals("1:01:01", controller.formatHMS(3661L))

        val cal = Calendar.getInstance().apply {
            set(2026, Calendar.NOVEMBER, 16, 0, 5, 9)
            set(Calendar.MILLISECOND, 0)
        }
        // 12h midnight
        fake.homeVmPayload = defaultHomeVm().put("timeFormat", "12h")
        controller.boot()
        assertEquals("12:05:09 AM", controller.formatNativeClock(cal.timeInMillis))
        // 12h noon & afternoon
        cal.set(Calendar.HOUR_OF_DAY, 12)
        assertEquals("12:05:09 PM", controller.formatNativeClock(cal.timeInMillis))
        cal.set(Calendar.HOUR_OF_DAY, 13)
        assertEquals("1:05:09 PM", controller.formatNativeClock(cal.timeInMillis))
        // 24h
        fake.homeVmPayload = defaultHomeVm().put("timeFormat", "24h")
        controller.refreshHome()
        assertEquals("13:05:09", controller.formatNativeClock(cal.timeInMillis))
        cal.set(Calendar.HOUR_OF_DAY, 0)
        assertEquals("00:05:09", controller.formatNativeClock(cal.timeInMillis))
    }

    @Test
    fun computeLiveTimerState_coversEnglishRunningWindowSabqiAuditSabaqAndNonHifz() {
        val ctx = ApplicationProvider.getApplicationContext<Context>()
        val fake = FakeCoreEngine(ctx)
        val controller = newController(fake)
        val base = 1_794_780_000_000L

        // EN primary Hifz ready-flex with running window
        fake.homeVmPayload = defaultHomeVm(
            lang = "en",
            isReadyFlex = true,
            timerObj = JSONObject()
                .put("isPrimaryHifzActive", true)
                .put("isWindowRunning", true)
                .put("windowMins", 60)
                .put("milestoneStartRemSecs", 1800)
        )
        controller.boot()
        val winRun = controller.computeLiveTimerState(base)
        assertEquals("30:00", winRun.displayText)
        assertEquals("60-MIN WINDOW LEFT", winRun.labelText)

        // Sabqi / Audit / Sabaq overruns
        for ((stepIdx, isAudit, expectedPrefix) in listOf(
            Triple(1, false, "SABQI TIME UP · +00:05"),
            Triple(2, true, "AUDIT TIME UP · +00:05"),
            Triple(2, false, "SABAQ TIME UP · +00:05")
        )) {
            fake.homeVmPayload = defaultHomeVm(
                lang = "en",
                isRunningFlex = true,
                timerStartedAtMs = base,
                timerEndsAtMs = base + 10_000L,
                timerDurSecs = 10L,
                timerObj = JSONObject()
                    .put("isPrimaryHifzActive", true)
                    .put("windowMins", 90)
                    .put("milestoneEndSecs", 600)
                    .put("milestoneStepIdx", stepIdx)
                    .put("isSundayAuditStep", isAudit)
            )
            controller.refreshHome()
            val ov = controller.computeLiveTimerState(base + 15_000L)
            assertEquals("10:00", ov.displayText)
            assertEquals(expectedPrefix, ov.labelText)
            assertTrue(ov.isExpired)
        }

        // Non-Hifz windowEndsAtMs countdown and expiry
        fake.homeVmPayload = defaultHomeVm(windowEndsAtMs = base + 20_000L)
        controller.refreshHome()
        assertEquals(Pair("00:20", false), controller.computeLiveTimerDisplay(base))
        assertEquals(Pair("00:00", true), controller.computeLiveTimerDisplay(base + 25_000L))
    }

    @Test
    fun applyGpsLocation_andImportBackupFailure_behaveSafely() {
        val ctx = ApplicationProvider.getApplicationContext<Context>()
        val fake = FakeCoreEngine(ctx)
        val controller = newController(fake)
        controller.boot()

        controller.applyGpsLocation(-6.2, 106.8, "Jakarta", 7.0)
        val act = fake.lastDispatchedAction!!
        assertEquals("UPDATE_PRAYER", act.getString("type"))
        assertEquals("gps", act.getString("prayerSource"))
        assertTrue(act.getJSONObject("gpsLocation").getBoolean("hasFix"))
        assertEquals("Lokasi GPS diperbarui", controller.showToastText)

        // Malformed import JSON fails gracefully without crashing
        fake.importResponseJson = "{invalid"
        var okOut: Boolean? = null
        var msgOut = ""
        controller.importBackupRaw("bad") { ok, msg ->
            okOut = ok
            msgOut = msg
        }
        assertEquals(false, okOut)
        assertTrue(msgOut.isNotBlank())
    }

    @Test
    fun openWorshipModal_andOpenHelpModal_manageStateAndAvoidRedundantRefresh() {
        val ctx = ApplicationProvider.getApplicationContext<Context>()
        val fake = FakeCoreEngine(ctx)
        val controller = newController(fake)
        controller.boot()

        val todayBefore = fake.ibadahTodayCalls
        controller.openWorshipModal("stats")
        assertTrue(controller.showWorshipModal)
        assertEquals("stats", controller.worshipTabMode)
        assertEquals(todayBefore, fake.ibadahTodayCalls)

        controller.openHelpModal(2)
        assertTrue(controller.showHelpModal)
        assertEquals(2, controller.helpInitialBookIdx)
    }

    companion object {
        private fun defaultHomeVm(
            lang: String = "id",
            dateStr: String = "2026-11-16",
            isHifzActive: Boolean = false,
            isReadyFlex: Boolean = false,
            isRunningFlex: Boolean = false,
            timerStartedAtMs: Long? = null,
            timerEndsAtMs: Long? = null,
            windowEndsAtMs: Long? = null,
            timerDurSecs: Long = 0L,
            stepTotalSecs: Long = 0L,
            continuousProgress: JSONObject? = null,
            timerObj: JSONObject = JSONObject()
                .put("label", "")
                .put("labelVisible", false)
                .put("displayText", "00:00")
                .put("isExpired", false)
                .put("targetSecs", 0)
                .put("overrunSecs", 0)
                .put("isPrimaryHifzActive", false)
        ): JSONObject = JSONObject()
            .put("lang", lang)
            .put("timeFormat", "12h")
            .put("dateStr", dateStr)
            .put("isHifzActive", isHifzActive)
            .put("onboardingRequired", false)
            .put("isReadyFlex", isReadyFlex)
            .put("isRunningFlex", isRunningFlex)
            .put("timerStartedAtMs", timerStartedAtMs ?: JSONObject.NULL)
            .put("timerEndsAtMs", timerEndsAtMs ?: JSONObject.NULL)
            .put("windowEndsAtMs", windowEndsAtMs ?: JSONObject.NULL)
            .put("timerDurSecs", timerDurSecs)
            .put("stepTotalSecs", stepTotalSecs)
            .put("nextTransitionMs", 0L)
            .put("timer", timerObj)
            .put("stepperBars", JSONObject().put("mode", "timer"))
            .apply {
                if (continuousProgress != null) {
                    put("continuousProgress", continuousProgress)
                }
            }
    }
}
