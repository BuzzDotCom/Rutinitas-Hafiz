package com.rutinitas.hafiz.ui.compose

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import org.json.JSONObject

interface SystemHostCallbacks {
    fun onExportBackup()
    fun onImportBackup()
    fun onToggleLockScreen(enabled: Boolean)
    fun onOpenOverlaySettings()
    fun onToggleNotification(enabled: Boolean)
    fun onOpenNotificationSettings()
    fun onToggleLauncherMode(enabled: Boolean)
    fun onOpenHomeSettings()
    fun onOpenDateTimeSettings()
    fun onOpenExactAlarmSettings()
    fun onTestAlarmSound()
    fun onOpenUrl(url: String)
    fun onSelectNavBarStyle(style: String)
}

@Composable
fun SystemScreen(
    controller: CoreUiController,
    host: SystemHostCallbacks,
    modifier: Modifier = Modifier
) {
    val palette = Rutinitas.colors
    val fonts = Rutinitas.fonts
    val isEn = controller.isEn
    val vm = controller.systemVm
    val surf = controller.surfaceState
    val advanced = vm?.optJSONObject("advanced")
    val headings = vm?.optJSONObject("headings")
    var advancedExpanded by remember { mutableStateOf(false) }
    var confirmReset by remember { mutableStateOf(false) }

    Box(
        modifier = modifier
            .fillMaxSize()
            .padding(horizontal = 16.dp),
        contentAlignment = Alignment.TopCenter
    ) {
        LazyColumn(
            modifier = Modifier
                .widthIn(max = 480.dp)
                .fillMaxSize(),
            contentPadding = PaddingValues(top = 12.dp, bottom = 96.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            item {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = if (isEn) "System" else "Sistem",
                        color = palette.textPrimary,
                        fontFamily = fonts.sans,
                        fontWeight = FontWeight.Bold,
                        fontSize = 20.sp
                    )
                    TactileLabelButton(
                        text = "?",
                        onClick = { controller.openHelpModal(0) },
                        isPrimary = false,
                        fontSize = 14.sp,
                        minHeight = 36.dp,
                        lipHeight = 2.dp,
                        cornerRadius = 999.dp,
                        modifier = Modifier.width(38.dp)
                    )
                }
            }

            // 1. DATA & BACKUP
            item {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    SectionKicker(text = headings?.optString("data", if (isEn) "DATA & BACKUP" else "DATA & CADANGAN") ?: "DATA")
                    SurfaceCard {
                        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            Text(
                                text = if (isEn) "Backup & Data Recovery" else "Cadangan & Pemulihan Data",
                                color = palette.textSecondary,
                                fontFamily = fonts.sans,
                                fontWeight = FontWeight.SemiBold,
                                fontSize = 12.sp
                            )
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                TactileLabelButton(
                                    text = if (isEn) "Download Backup" else "Download Jadwal",
                                    onClick = host::onExportBackup,
                                    isPrimary = false,
                                    fontSize = 11.sp,
                                    minHeight = 40.dp,
                                    modifier = Modifier.weight(1f)
                                )
                                TactileLabelButton(
                                    text = if (isEn) "Upload Backup" else "Upload Jadwal",
                                    onClick = host::onImportBackup,
                                    isPrimary = false,
                                    fontSize = 11.sp,
                                    minHeight = 40.dp,
                                    modifier = Modifier.weight(1f)
                                )
                            }
                            Box(Modifier.fillMaxWidth().height(1.dp).background(palette.borderHairline))
                            Text(
                                text = if (isEn) "Daily Reset" else "Pengaturan Ulang Harian",
                                color = palette.textSecondary,
                                fontFamily = fonts.sans,
                                fontWeight = FontWeight.SemiBold,
                                fontSize = 12.sp
                            )
                            TactileLabelButton(
                                text = if (isEn) "Reset Today's Activity" else "Reset Aktivitas Hari Ini",
                                onClick = { confirmReset = true },
                                isPrimary = false,
                                fontSize = 11.sp,
                                minHeight = 40.dp,
                                contentColor = palette.dangerText,
                                modifier = Modifier.fillMaxWidth()
                            )
                            Text(
                                text = vm?.optString("storageStatusText", "") ?: "",
                                color = palette.textMuted,
                                fontFamily = fonts.sans,
                                fontSize = 11.sp
                            )
                        }
                    }
                }
            }

            // 2. DISPLAY & DEVICE (restored exact dropdowns + BUKA SETELAN WAKTU HP!)
            item {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    SectionKicker(text = headings?.optString("display", if (isEn) "DISPLAY & DEVICE" else "TAMPILAN & PERANGKAT") ?: "DISPLAY")
                    SurfaceCard {
                        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            DisplayControlsFields(controller = controller)
                            val navStyleOptions = listOf(
                                "enamel" to (if (isEn) "Machined Enamel" else "Enamel (Kilap Halus)"),
                                "glass" to (if (isEn) "Faux Glass" else "Kaca Transparan"),
                                "classic" to (if (isEn) "Solid Classic" else "Solid Klasik"),
                                "tonal" to (if (isEn) "Tonal Soft" else "Tonal Lembut")
                            )
                            val curNavStyle = surf.navBarStyle
                            Text(
                                text = if (isEn) "Navigation Bar Style" else "Gaya Bilah Navigasi",
                                color = palette.textSecondary,
                                fontFamily = fonts.sans,
                                fontSize = 12.sp
                            )
                            TactileDropdownPicker(
                                selectedLabel = navStyleOptions.firstOrNull { it.first == curNavStyle }?.second
                                    ?: navStyleOptions[0].second,
                                options = navStyleOptions,
                                title = if (isEn) "Navigation Bar Style" else "Gaya Bilah Navigasi",
                                onSelect = host::onSelectNavBarStyle,
                                modifier = Modifier.fillMaxWidth()
                            )
                            Box(Modifier.fillMaxWidth().height(1.dp).background(palette.borderHairline))
                            Text(
                                text = if (isEn) "Device Time" else "Waktu perangkat",
                                color = palette.textSecondary,
                                fontFamily = fonts.sans,
                                fontWeight = FontWeight.SemiBold,
                                fontSize = 12.sp
                            )
                            TactileLabelButton(
                                text = if (isEn) "OPEN DEVICE DATE & TIME SETTINGS" else "BUKA SETELAN WAKTU HP",
                                onClick = host::onOpenDateTimeSettings,
                                isPrimary = false,
                                fontSize = 11.sp,
                                minHeight = 38.dp,
                                modifier = Modifier.fillMaxWidth()
                            )
                        }
                    }
                }
            }

            // 3. LOCK SCREEN, NOTIFICATIONS & ALARM (exact TactileToggleButton + all settings shortcuts!)
            item {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    SectionKicker(text = headings?.optString("alerts", if (isEn) "LOCK SCREEN, NOTIFICATIONS & ALARM" else "LAYAR KUNCI, NOTIFIKASI & ALARM") ?: "ALERTS")

                    // Lock screen card
                    SurfaceCard(contentPadding = PaddingValues(12.dp)) {
                        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            TactileToggleButton(
                                text = if (isEn) {
                                    if (surf.lockScreen) "LOCK SCREEN: ON" else "LOCK SCREEN: OFF"
                                } else {
                                    if (surf.lockScreen) "LAYAR KUNCI: AKTIF" else "LAYAR KUNCI: NONAKTIF"
                                },
                                checked = surf.lockScreen,
                                onClick = { host.onToggleLockScreen(!surf.lockScreen) },
                                modifier = Modifier.fillMaxWidth()
                            )
                            Text(
                                text = if (isEn) {
                                    "Shows directly when lock screen wakes. Requires Display over other apps permission."
                                } else {
                                    "Aktif: tampil langsung saat layar kunci menyala. Butuh izin Tampilkan di atas aplikasi lain di Android."
                                },
                                color = palette.textMuted,
                                fontFamily = fonts.sans,
                                fontSize = 11.sp,
                                lineHeight = 15.sp
                            )
                            TactileLabelButton(
                                text = if (isEn) "OPEN OVERLAY PERMISSION" else "BUKA IZIN TAMPIL DI ATAS LAYAR",
                                onClick = host::onOpenOverlaySettings,
                                isPrimary = false,
                                fontSize = 10.sp,
                                minHeight = 36.dp,
                                modifier = Modifier.fillMaxWidth()
                            )
                        }
                    }

                    // Notification card
                    SurfaceCard(contentPadding = PaddingValues(12.dp)) {
                        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            TactileToggleButton(
                                text = if (isEn) {
                                    if (surf.notification) "NOTIFICATION: ON" else "NOTIFICATION: OFF"
                                } else {
                                    if (surf.notification) "NOTIFIKASI: AKTIF" else "NOTIFIKASI: NONAKTIF"
                                },
                                checked = surf.notification,
                                onClick = { host.onToggleNotification(!surf.notification) },
                                modifier = Modifier.fillMaxWidth()
                            )
                            Text(
                                text = if (isEn) {
                                    "Tracks the active schedule on the notification bar & lock screen."
                                } else {
                                    "Mengikuti jadwal berjalan (malam hari menampilkan target bacaan/hafalan Subuh)."
                                },
                                color = palette.textMuted,
                                fontFamily = fonts.sans,
                                fontSize = 11.sp,
                                lineHeight = 15.sp
                            )
                            TactileLabelButton(
                                text = if (isEn) "OPEN NOTIFICATION SETTINGS" else "BUKA SETELAN NOTIFIKASI ANDROID",
                                onClick = host::onOpenNotificationSettings,
                                isPrimary = false,
                                fontSize = 10.sp,
                                minHeight = 36.dp,
                                modifier = Modifier.fillMaxWidth()
                            )
                        }
                    }

                    // Launcher Mode card
                    SurfaceCard(contentPadding = PaddingValues(12.dp)) {
                        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            TactileToggleButton(
                                text = if (isEn) {
                                    if (surf.launcherEnabled) "LAUNCHER MODE: ON" else "LAUNCHER MODE: OFF"
                                } else {
                                    if (surf.launcherEnabled) "MODE LAUNCHER: AKTIF" else "MODE LAUNCHER: NONAKTIF"
                                },
                                checked = surf.launcherEnabled,
                                onClick = { host.onToggleLauncherMode(!surf.launcherEnabled) },
                                modifier = Modifier.fillMaxWidth()
                            )
                            Text(
                                text = if (surf.isDefaultHome) {
                                    if (isEn) "Active as your default Home screen app." else "Aktif sebagai launcher layar utama perangkat."
                                } else {
                                    if (isEn) "Set Rutinitas as your default Home launcher." else "Jadikan Rutinitas sebagai aplikasi layar utama."
                                },
                                color = palette.textMuted,
                                fontFamily = fonts.sans,
                                fontSize = 11.sp
                            )
                            TactileLabelButton(
                                text = if (isEn) "OPEN HOME SCREEN SETTINGS" else "BUKA SETELAN LAYAR UTAMA",
                                onClick = host::onOpenHomeSettings,
                                isPrimary = false,
                                fontSize = 10.sp,
                                minHeight = 36.dp,
                                modifier = Modifier.fillMaxWidth()
                            )
                        }
                    }

                    // Timer Alarm card (exact 2-column compact toggle + Test Alarm Sound button!)
                    SurfaceCard(contentPadding = PaddingValues(12.dp)) {
                        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            SectionKicker(text = if (isEn) "TIMER END ALARM" else "ALARM SELESAI TIMER")
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                TactileToggleButton(
                                    text = vm?.optString("timerAlarmLabel", "ALARM: AKTIF") ?: "ALARM",
                                    checked = vm?.optBoolean("timerAlarmEnabled", true) == true,
                                    compact = true,
                                    onClick = {
                                        val nextOn = !(vm?.optBoolean("timerAlarmEnabled", true) == true)
                                        controller.dispatchType(
                                            "TOGGLE_TIMER_ALARM",
                                            toastMessage = if (isEn) {
                                                if (nextOn) "ALARM ENABLED" else "ALARM DISABLED"
                                            } else {
                                                if (nextOn) "ALARM AKTIF" else "ALARM NONAKTIF"
                                            }
                                        )
                                    },
                                    modifier = Modifier.weight(1f)
                                )
                                TactileLabelButton(
                                    text = if (isEn) "TEST SOUND" else "TES SUARA",
                                    onClick = host::onTestAlarmSound,
                                    isPrimary = false,
                                    fontSize = 10.sp,
                                    minHeight = 42.dp,
                                    modifier = Modifier.weight(0.75f)
                                )
                            }
                            Text(
                                text = vm?.optString("timerAlarmDesc", "") ?: "",
                                color = palette.textMuted,
                                fontFamily = fonts.sans,
                                fontSize = 11.sp
                            )
                            if (!surf.canExact) {
                                TactileLabelButton(
                                    text = if (isEn) "ALLOW EXACT ALARMS" else "IZINKAN ALARM TEPAT WAKTU",
                                    onClick = host::onOpenExactAlarmSettings,
                                    isPrimary = false,
                                    fontSize = 10.sp,
                                    minHeight = 36.dp,
                                    modifier = Modifier.fillMaxWidth()
                                )
                            }
                            if (surf.audioWarning.isNotBlank()) {
                                Text(
                                    text = "⚠ ${surf.audioWarning}",
                                    color = palette.warnText,
                                    fontFamily = fonts.sans,
                                    fontSize = 11.sp
                                )
                            }
                        }
                    }
                }
            }

            // 4. ADVANCED SETTINGS ACCORDION (all inputs & steppers restored!)
            if (advanced != null) {
                item {
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        SectionKicker(text = headings?.optString("advanced", if (isEn) "ADVANCED" else "LANJUTAN") ?: "ADVANCED")
                        SurfaceCard(cornerRadius = 14.dp, contentPadding = PaddingValues(0.dp)) {
                            Column {
                                    TactileSurfaceTap(
                                        onClick = { advancedExpanded = !advancedExpanded },
                                        pressedScale = 0.985f,
                                        pressedShiftY = 1.dp,
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .padding(14.dp)
                                    ) {
                                        Row(
                                            modifier = Modifier.fillMaxWidth(),
                                            verticalAlignment = Alignment.CenterVertically,
                                            horizontalArrangement = Arrangement.SpaceBetween
                                        ) {
                                            Column(modifier = Modifier.weight(1f)) {
                                                Text(
                                                    text = if (isEn) "Advanced Settings" else "Pengaturan Lanjutan",
                                                    color = if (advancedExpanded) palette.accentText else palette.textPrimary,
                                                    fontFamily = fonts.sans,
                                                    fontWeight = FontWeight.Bold,
                                                    fontSize = 14.sp
                                                )
                                                Text(
                                                    text = advanced.optString("summary", ""),
                                                    color = palette.textMuted,
                                                    fontFamily = fonts.mono,
                                                    fontSize = 11.sp
                                                )
                                            }
                                            NavIcon(
                                                kind = if (advancedExpanded) "chevron_up" else "chevron_down",
                                                tint = if (advancedExpanded) palette.accentText else palette.textMuted,
                                                modifier = Modifier.size(18.dp)
                                            )
                                        }
                                    }
                                AnimatedVisibility(visible = advancedExpanded) {
                                    fun patchAdv(key: String, value: Any, toast: String? = null) {
                                        controller.dispatch(
                                            JSONObject()
                                                .put("type", "UPDATE_ADVANCED_SETTINGS")
                                                .put("patch", JSONObject().put(key, value)),
                                            toastMessage = toast ?: (if (isEn) "ADVANCED SETTINGS SAVED" else "PENGATURAN LANJUTAN DISIMPAN"),
                                            onUnchanged = {
                                                controller.showToast(
                                                    if (isEn) "STEP DURATION EXCEEDS WINDOW" else "DURASI LANGKAH MELEBIHI RENTANG"
                                                )
                                            }
                                        )
                                    }
                                    val autoSub = advanced.optBoolean("autoSubstepDurations", true)
                                    val winAuto = advanced.optBoolean("hifzWindowAuto", true)

                                    Column(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .border(BorderStroke(0.5.dp, palette.borderHairline))
                                            .padding(14.dp),
                                        verticalArrangement = Arrangement.spacedBy(10.dp)
                                    ) {
                                        TimeCompactRow(
                                            label = if (isEn) "Evaluation Start (Hifz)" else "Mulai Evaluasi (Hafalan)",
                                            value = advanced.optString("evalStartTime", "21:15"),
                                            onCommit = { patchAdv("evalStartTime", it) }
                                        )
                                        TimeCompactRow(
                                            label = if (isEn) "Bedtime Start" else "Mulai Waktu Tidur",
                                            value = advanced.optString("sleepStartTime", "22:00"),
                                            onCommit = { patchAdv("sleepStartTime", it) }
                                        )
                                        Box(Modifier.fillMaxWidth().height(1.dp).background(palette.borderHairline))

                                        TactileToggleButton(
                                            text = advanced.optString("autoSubstepsLabel", ""),
                                            checked = autoSub,
                                            onClick = { patchAdv("autoSubstepDurations", !autoSub) },
                                            modifier = Modifier.fillMaxWidth()
                                        )
                                        NumericRowInput(
                                            label = if (isEn) "Fajr Manzil (min)" else "Manzil Subuh (Menit)",
                                            value = advanced.optInt("manzilMins", 30),
                                            min = 1,
                                            max = 240,
                                            enabled = !autoSub,
                                            onCommit = { patchAdv("manzilMins", it) }
                                        )
                                        NumericRowInput(
                                            label = if (isEn) "Fajr Sabqi (min)" else "Sabqi Subuh (Menit)",
                                            value = advanced.optInt("sabqiMins", 30),
                                            min = 1,
                                            max = 240,
                                            enabled = !autoSub,
                                            onCommit = { patchAdv("sabqiMins", it) }
                                        )
                                        NumericRowInput(
                                            label = if (isEn) "Fajr Sabaq (min)" else "Sabaq Subuh (Menit)",
                                            value = advanced.optInt("sabaqMins", 30),
                                            min = 1,
                                            max = 240,
                                            enabled = !autoSub,
                                            onCommit = { patchAdv("sabaqMins", it) }
                                        )
                                        Box(Modifier.fillMaxWidth().height(1.dp).background(palette.borderHairline))

                                        TactileToggleButton(
                                            text = advanced.optString("hifzWindowAutoLabel", ""),
                                            checked = winAuto,
                                            onClick = { patchAdv("hifzWindowAuto", !winAuto) },
                                            modifier = Modifier.fillMaxWidth()
                                        )
                                        NumericRowInput(
                                            label = if (isEn) "Total Hifz Window (min)" else "Rentang Hafalan Subuh (Menit)",
                                            value = advanced.optInt("hifzWindowMins", 90),
                                            min = 5,
                                            max = 480,
                                            enabled = !winAuto,
                                            onCommit = { patchAdv("hifzWindowMins", it) }
                                        )
                                        NumericRowInput(
                                            label = if (isEn) "Fajr Reading (min)" else "Durasi Bacaan Subuh (Menit)",
                                            value = advanced.optInt("readingDurationMins", 30),
                                            min = 5,
                                            max = 480,
                                            enabled = true,
                                            onCommit = { patchAdv("readingDurationMins", it) }
                                        )
                                        TactileLabelButton(
                                            text = if (isEn) "Restore Defaults" else "Kembalikan ke Bawaan",
                                            onClick = {
                                                controller.dispatchType(
                                                    "RESET_ADVANCED_SETTINGS",
                                                    toastMessage = if (isEn) "ADVANCED DEFAULTS RESTORED" else "PENGATURAN LANJUTAN DIRESET"
                                                )
                                            },
                                            isPrimary = false,
                                            fontSize = 11.sp,
                                            minHeight = 36.dp,
                                            modifier = Modifier.fillMaxWidth()
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }

            // QUL Attribution link
            item {
                Column(
                    modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp),
                    horizontalAlignment = Alignment.CenterHorizontally
                ) {
                    Text(
                        text = if (isEn) "Qur'an Source: QUL · KFGQPC V2 ↗" else "Sumber Al-Quran: QUL · KFGQPC V2 ↗",
                        color = palette.accentText,
                        fontFamily = fonts.mono,
                        fontWeight = FontWeight.SemiBold,
                        fontSize = 11.sp,
                        modifier = Modifier.clickable { host.onOpenUrl("https://qul.tarteel.ai/") }
                    )
                    Text(
                        text = if (isEn) {
                            "Translations: Kemenag RI & Saheeh International (QuranEnc) · WBW: QUL (permission required) · Mutashabihat ul Quran: QUL (CC BY 4.0)"
                        } else {
                            "Terjemahan: Kemenag RI & Saheeh International (QuranEnc) · Kata-per-kata: QUL (izin khusus) · Mutasyabihat ul Quran: QUL (CC BY 4.0)"
                        },
                        color = palette.textMuted,
                        fontFamily = fonts.sans,
                        fontSize = 10.sp,
                        lineHeight = 14.sp,
                        textAlign = TextAlign.Center,
                        modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp)
                    )
                }
            }
        }
    }

    if (confirmReset) {
        Dialog(
            onDismissRequest = { confirmReset = false },
            properties = DialogProperties(usePlatformDefaultWidth = false)
        ) {
            ModalTransitionContainer(
                scrimColor = palette.scrim,
                contentAlignment = Alignment.Center,
                onScrimClick = { confirmReset = false }
            ) {
                SurfaceCard(
                    modifier = Modifier
                        .padding(20.dp)
                        .widthIn(max = 380.dp)
                        .selectiveShadow(elevation = 16.dp, shape = RoundedCornerShape(16.dp), palette = palette)
                ) {
                    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text(
                        text = if (isEn) "Reset Today's Activity?" else "Reset Aktivitas Hari Ini?",
                        color = palette.textPrimary,
                        fontFamily = fonts.sans,
                        fontWeight = FontWeight.Bold,
                        fontSize = 16.sp
                    )
                    Text(
                        text = if (isEn) "Today's timers and completed steps will be reset. Your memorization history stays safe." else "Timer dan status selesai hari ini akan direset. Riwayat hafalan tetap aman.",
                        color = palette.textSecondary,
                        fontFamily = fonts.sans,
                        fontSize = 13.sp
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        TactileLabelButton(
                            text = if (isEn) "CANCEL" else "BATAL",
                            onClick = { confirmReset = false },
                            isPrimary = false,
                            modifier = Modifier.weight(1f)
                        )
                        TactileLabelButton(
                            text = if (isEn) "RESET" else "RESET",
                            onClick = {
                                controller.dispatchType(
                                    "RESET_TODAY",
                                    toastMessage = if (isEn) "TODAY'S PROGRESS & TIMERS RESET" else "PROGRES & TIMER HARI INI DIRESET"
                                )
                                confirmReset = false
                            },
                            isPrimary = true,
                            backgroundColor = palette.dangerText,
                            lipColor = Color(0xFF7A1710),
                            modifier = Modifier.weight(1f)
                        )
                    }
                }
            }
        }
        }
    }
}

@Composable
private fun DisplayControlsFields(controller: CoreUiController) {
    val palette = Rutinitas.colors
    val fonts = Rutinitas.fonts
    val isEn = controller.isEn

    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(if (isEn) "Language" else "Bahasa", color = palette.textSecondary, fontFamily = fonts.sans, fontSize = 12.sp)
        TactileDropdownPicker(
            selectedLabel = if (controller.lang == "en") "English" else "Bahasa Indonesia",
            options = listOf("id" to "Bahasa Indonesia", "en" to "English"),
            onSelect = { code ->
                controller.dispatch(
                    JSONObject().put("type", "SET_LANGUAGE").put("language", code),
                    toastMessage = if (code == "en") "LANGUAGE: ENGLISH" else "BAHASA: INDONESIA"
                )
            },
            modifier = Modifier.fillMaxWidth()
        )

        Text(if (isEn) "Time Format" else "Format Waktu", color = palette.textSecondary, fontFamily = fonts.sans, fontSize = 12.sp)
        TactileDropdownPicker(
            selectedLabel = if (controller.timeFormat == "24h") (if (isEn) "24 Hour (19:15)" else "24 Jam (19:15)") else (if (isEn) "12 Hour (7:15 PM)" else "12 Jam (7:15 PM)"),
            options = listOf(
                "24h" to (if (isEn) "24 Hour (19:15)" else "24 Jam (19:15)"),
                "12h" to (if (isEn) "12 Hour (7:15 PM)" else "12 Jam (7:15 PM)")
            ),
            onSelect = { tf ->
                controller.dispatch(
                    JSONObject().put("type", "SET_TIME_FORMAT").put("timeFormat", tf),
                    toastMessage = if (isEn) "TIME FORMAT: ${tf.uppercase()}" else "FORMAT WAKTU: ${tf.uppercase()}"
                )
            },
            modifier = Modifier.fillMaxWidth()
        )

        Text(if (isEn) "App Theme" else "Tema aplikasi", color = palette.textSecondary, fontFamily = fonts.sans, fontSize = 12.sp)
        val themeOpts = listOf(
            "system" to (if (isEn) "Follow device" else "Ikuti perangkat"),
            "light" to (if (isEn) "Light" else "Terang"),
            "dark" to (if (isEn) "Dark" else "Gelap")
        )
        TactileDropdownPicker(
            selectedLabel = themeOpts.firstOrNull { it.first == controller.themePreference }?.second ?: themeOpts[0].second,
            options = themeOpts,
            onSelect = { pref ->
                val lbl = themeOpts.firstOrNull { it.first == pref }?.second ?: pref
                controller.dispatch(
                    JSONObject().put("type", "SET_THEME").put("themePreference", pref),
                    toastMessage = "${if (isEn) "THEME" else "TEMA"}: ${lbl.uppercase()}"
                )
            },
            modifier = Modifier.fillMaxWidth()
        )

        Text(if (isEn) "Button Tap Feedback" else "Respons Ketukan Tombol", color = palette.textSecondary, fontFamily = fonts.sans, fontSize = 12.sp)
        val tapOpts = listOf(
            "off" to (if (isEn) "Off" else "Mati"),
            "haptic" to (if (isEn) "Light Haptic" else "Getar Ringan"),
            "sound" to (if (isEn) "Click Sound" else "Suara Klik"),
            "both" to (if (isEn) "Haptic + Sound" else "Getar + Suara")
        )
        TactileDropdownPicker(
            selectedLabel = tapOpts.firstOrNull { it.first == controller.tapFeedbackMode }?.second ?: tapOpts[1].second,
            options = tapOpts,
            onSelect = { mode ->
                val lbl = tapOpts.firstOrNull { it.first == mode }?.second ?: mode
                controller.dispatch(
                    JSONObject().put("type", "SET_TAP_FEEDBACK").put("tapFeedbackMode", mode),
                    toastMessage = "${if (isEn) "TAP FEEDBACK" else "RESPONS KETUKAN"}: ${lbl.uppercase()}"
                )
            },
            modifier = Modifier.fillMaxWidth()
        )
    }
}

@Composable
private fun TimeCompactRow(
    label: String,
    value: String,
    onCommit: (String) -> Unit
) {
    val palette = Rutinitas.colors
    var text by remember(value) { mutableStateOf(value) }
    Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Text(
            text = label,
            color = palette.textPrimary,
            fontFamily = Rutinitas.fonts.sans,
            fontSize = 12.sp,
            modifier = Modifier.weight(1f).padding(end = 8.dp)
        )
        RutinitasTextInput(
            value = text,
            onValueChange = { raw ->
                text = raw.take(5)
                if (TIME_24H_REGEX.matches(text)) {
                    onCommit(text)
                }
            },
            mono = true,
            textAlign = androidx.compose.ui.text.style.TextAlign.Center,
            modifier = Modifier.width(92.dp)
        )
    }
}

@Composable
fun OnboardingDialog(
    controller: CoreUiController
) {
    val palette = Rutinitas.colors
    val fonts = Rutinitas.fonts
    val isEn = controller.isEn
    Dialog(
        onDismissRequest = {},
        properties = DialogProperties(dismissOnBackPress = false, dismissOnClickOutside = false, usePlatformDefaultWidth = false)
    ) {
        ModalTransitionContainer(
            scrimColor = palette.scrim,
            contentAlignment = Alignment.Center
        ) {
            SurfaceCard(
                modifier = Modifier
                    .padding(20.dp)
                    .widthIn(max = 420.dp)
                    .selectiveShadow(elevation = 16.dp, shape = RoundedCornerShape(16.dp), palette = palette)
            ) {
                Column(
                    modifier = Modifier.verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    Text(
                        text = if (isEn) "Initial Setup" else "Pengaturan Awal",
                        color = palette.textPrimary,
                        fontFamily = fonts.sans,
                        fontWeight = FontWeight.Bold,
                        fontSize = 19.sp
                    )
                    Text(
                        text = if (isEn) {
                            "Choose your language, time format, theme, and tap feedback before starting."
                        } else {
                            "Atur bahasa, format waktu, tema, dan respons ketukan sebelum memulai."
                        },
                        color = palette.textSecondary,
                        fontFamily = fonts.sans,
                        fontSize = 12.sp
                    )
                    DisplayControlsFields(controller = controller)
                    Spacer(Modifier.height(2.dp))
                    TactileLabelButton(
                        text = if (isEn) "Save" else "Simpan",
                        onClick = { controller.dispatchType("COMPLETE_ONBOARDING") },
                        isPrimary = true,
                        minHeight = 48.dp,
                        modifier = Modifier.fillMaxWidth()
                    )
                }
            }
        }
    }
}
