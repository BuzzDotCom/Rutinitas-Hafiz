package com.rutinitas.hafiz.baselineprofile

import androidx.benchmark.macro.junit4.BaselineProfileRule
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.filters.LargeTest
import androidx.test.uiautomator.By
import androidx.test.uiautomator.Until
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

/**
 * Generates a Baseline Profile covering cold boot, first-frame Compose rendering,
 * bottom-nav tab transitions across Home/Schedule/Hifz/Worship/System, and opening
 * the Quran WebView tab.
 *
 * Run on a connected device/emulator (API 28+ or rooted API 24+):
 *   ./gradlew :app:generateBaselineProfile
 */
@RunWith(AndroidJUnit4::class)
@LargeTest
class BaselineProfileGenerator {

    @get:Rule
    val rule = BaselineProfileRule()

    @Test
    fun generate() {
        rule.collect(
            packageName = "com.rutinitas.hafiz",
            includeInStartupProfile = true
        ) {
            pressHome()
            startActivityAndWait()
            device.waitForIdle()

            // Exercise the primary native Compose tabs in both ID and EN labels
            val tabPairs = listOf(
                "Jadwal" to "Schedule",
                "Hafalan" to "Hifz",
                "Ibadah" to "Worship",
                "Sistem" to "System",
                "Qur'an" to "Qur'an",
                "Beranda" to "Home"
            )
            for ((labelId, labelEn) in tabPairs) {
                val target = device.wait(Until.findObject(By.desc(labelId)), 1_500L)
                    ?: device.findObject(By.desc(labelEn))
                if (target != null) {
                    target.click()
                    device.waitForIdle()
                    // Allow Quran WebView tab mount/initial load to enter profile
                    if (labelId == "Qur'an") {
                        Thread.sleep(600L)
                    }
                }
            }
        }
    }
}
