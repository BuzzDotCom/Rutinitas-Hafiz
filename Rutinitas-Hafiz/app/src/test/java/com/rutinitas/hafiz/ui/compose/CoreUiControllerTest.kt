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
