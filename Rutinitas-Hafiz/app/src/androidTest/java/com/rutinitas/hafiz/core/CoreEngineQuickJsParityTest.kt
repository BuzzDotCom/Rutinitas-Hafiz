package com.rutinitas.hafiz.core

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

/**
 * Layer 4: On-device / emulator smoke test running real Android QuickJS (assets/core.js)
 * through [CoreEngineClient].
 */
@RunWith(AndroidJUnit4::class)
class CoreEngineQuickJsParityTest {

    private lateinit var context: Context
    private lateinit var engine: CoreEngineClient

    @Before
    fun setUp() {
        context = ApplicationProvider.getApplicationContext()
        File(context.filesDir, "rutinitas_core_state_v10.json").delete()
        File(context.filesDir, "rutinitas_core_state_v10.json.tmp").delete()
        engine = CoreEngineClient(context, null, "1.4.0")
    }

    @After
    fun tearDown() {
        engine.close()
    }

    private fun <T> awaitResult(block: (CoreEngineClient.Callback<T>) -> Unit): T {
        val latch = CountDownLatch(1)
        val ref = AtomicReference<T>()
        block(CoreEngineClient.Callback { res ->
            ref.set(res)
            latch.countDown()
        })
        assertTrue("QuickJS callback timed out", latch.await(15, TimeUnit.SECONDS))
        return ref.get()
    }

    @Test
    fun dispatchPersistHydrateAndViewModelContracts() {
        val rolled = awaitResult<CoreEngineClient.RolloverResult> { engine.bootRollover(it) }
        assertTrue(rolled.stateJson.isNotBlank())

        val toggle = awaitResult<CoreEngineClient.DispatchResult> {
            engine.dispatch(JSONObject().put("type", "TOGGLE_HIFZ_MODE").toString(), it)
        }
        assertTrue(toggle.changed)
        assertTrue(JSONObject(toggle.stateJson).getBoolean("hifzEnabled"))

        val prior = awaitResult<CoreEngineClient.DispatchResult> {
            engine.dispatch(
                JSONObject().put("type", "UPDATE_PRIOR_JUZ").put("priorJuzList", JSONArray().put(30)).toString(),
                it
            )
        }
        assertTrue(prior.changed)

        val homeJson = awaitResult<String> { engine.getHomeViewModel("{}", it) }
        val home = JSONObject(homeJson)
        assertTrue(home.getBoolean("isHifzActive"))
        assertTrue(home.has("footer"))
        assertTrue(home.has("timer"))

        val sched = JSONObject(awaitResult<String> { engine.getScheduleViewModel(1, "all", it) })
        assertTrue(sched.has("cards"))
        assertTrue(sched.has("hasThreeLanes"))

        val hifz = JSONObject(awaitResult<String> { engine.getHifzViewModel("sabqi", it) })
        assertTrue(hifz.has("frontier"))
        assertTrue(hifz.has("manzil"))

        // Re-create engine to verify atomic local state persistence + hydration
        engine.close()
        engine = CoreEngineClient(context, null, "1.4.0")
        val rehydrated = JSONObject(awaitResult<String> { engine.getStateJson(it) })
        assertTrue(rehydrated.getBoolean("hifzEnabled"))
        assertEquals(30, rehydrated.getJSONArray("priorJuzList").getInt(0))
    }

    @Test
    fun gateDecisionValuesMatchReducerContract() {
        awaitResult<CoreEngineClient.DispatchResult> {
            engine.dispatch(JSONObject().put("type", "TOGGLE_HIFZ_MODE").toString(), it)
        }
        awaitResult<CoreEngineClient.DispatchResult> {
            engine.dispatch(
                JSONObject().put("type", "UPDATE_PRIOR_JUZ").put("priorJuzList", JSONArray().put(30)).toString(),
                it
            )
        }
        awaitResult<CoreEngineClient.DispatchResult> {
            engine.dispatch(JSONObject().put("type", "START_TIMER").toString(), it)
        }
        awaitResult<CoreEngineClient.DispatchResult> {
            engine.dispatch(JSONObject().put("type", "DAWN_STEP_PASS").toString(), it)
        }

        val repeat = awaitResult<CoreEngineClient.DispatchResult> {
            engine.dispatch(
                JSONObject().put("type", "GATE_DECISION").put("decisionType", "sabaq_repeat").toString(),
                it
            )
        }
        assertTrue(repeat.changed)
        assertEquals("failed", JSONObject(repeat.stateJson).getString("gateResultToday"))

        awaitResult<CoreEngineClient.DispatchResult> {
            engine.dispatch(JSONObject().put("type", "UNDO").toString(), it)
        }

        val stopped = awaitResult<CoreEngineClient.DispatchResult> {
            engine.dispatch(
                JSONObject().put("type", "GATE_DECISION").put("decisionType", "stopped_done").toString(),
                it
            )
        }
        assertTrue(stopped.changed)
        assertTrue(JSONObject(stopped.stateJson).has("gateResultToday"))
    }

    @Test
    fun backupExportImportSha256AndTamperRejection() {
        awaitResult<CoreEngineClient.DispatchResult> {
            engine.dispatch(JSONObject().put("type", "SET_LANGUAGE").put("language", "en").toString(), it)
        }
        awaitResult<CoreEngineClient.DispatchResult> {
            engine.dispatch(JSONObject().put("type", "SET_TIME_FORMAT").put("timeFormat", "24h").toString(), it)
        }

        val exported = awaitResult<String> { engine.exportBackup("{}", it) }
        val verified = JSONObject(awaitResult<String> { engine.importBackup(exported, "en", it) })
        assertTrue(verified.getBoolean("ok"))
        assertEquals("en", verified.getJSONObject("stores").getJSONObject("appState").getString("language"))
        assertEquals("24h", verified.getJSONObject("stores").getJSONObject("appState").getString("timeFormat"))

        val tampered = exported.replace("\"24h\"", "\"12h\"")
        val rejected = JSONObject(awaitResult<String> { engine.importBackup(tampered, "en", it) })
        assertFalse(rejected.getBoolean("ok"))
    }

    @Test
    fun markAlarmsFiredAndPrayerTimesContract() {
        val prayer = JSONObject(awaitResult<String> { engine.computePrayerTimes(it) })
        assertTrue(prayer.has("subuh"))
        assertTrue(prayer.has("dzuhur"))
        assertTrue(prayer.has("ashar"))
        assertTrue(prayer.has("maghrib"))
        assertTrue(prayer.has("isya"))

        val mark = awaitResult<CoreEngineClient.DispatchResult> {
            engine.dispatch(
                JSONObject().put("type", "MARK_ALARMS_FIRED").put("keys", JSONArray().put("primary_hifz")).toString(),
                it
            )
        }
        // Safe no-op when no active blockTimer exists for primary_hifz
        assertFalse(mark.changed)
    }
}
