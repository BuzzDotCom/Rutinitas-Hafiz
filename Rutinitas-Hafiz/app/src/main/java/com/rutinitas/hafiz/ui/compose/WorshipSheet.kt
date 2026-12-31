package com.rutinitas.hafiz.ui.compose

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import org.json.JSONObject
import kotlin.math.max
import kotlin.math.roundToInt

private val IBADAH_PRESET_KEYS = listOf(
    "prayer_5" to ("SHALAT 5 WAKTU" to "5 DAILY PRAYERS"),
    "tahajjud" to ("TAHAJJUD & WITIR" to "TAHAJJUD & WITR"),
    "dzikir_pagi" to ("DZIKIR PAGI" to "MORNING ADHKAR"),
    "dhuha" to ("SHALAT DHUHA" to "DHUHA PRAYER"),
    "rawatib" to ("SHALAT RAWATIB" to "RAWATIB PRAYERS"),
    "dzikir_petang" to ("DZIKIR PETANG" to "EVENING ADHKAR"),
    "puasa_senin_kamis" to ("PUASA SENIN-KAMIS" to "MON/THU FASTING")
)

private val PRAYER_KEYS = listOf(
    "subuh" to ("SUBUH" to "FAJR"),
    "dzuhur" to ("DZUHUR" to "DHUHR"),
    "ashar" to ("ASHAR" to "ASR"),
    "maghrib" to ("MAGHRIB" to "MAGHRIB"),
    "isya" to ("ISYA" to "ISHA")
)

/**
 * Bottom-nav tab "Ibadah" / "Worship" — matches data-cat-panel="prayer" in index.html verbatim:
 * NO Statistics or Today checklist here (those live ONLY in WorshipModalDialog opened from Home's prayer chip).
 * Includes full Prayer Time Source (Manual / GPS with Detect GPS, Lat/Lon, Method, Status) + Subuh Offset + 7 Worship Presets.
 */
@Composable
fun WorshipScreen(
    controller: CoreUiController,
    onDetectGps: () -> Unit = {},
    modifier: Modifier = Modifier
) {
    val palette = Rutinitas.colors
    val fonts = Rutinitas.fonts
    val isEn = controller.isEn
    val sysVm = controller.systemVm
    val prayerVm = sysVm?.optJSONObject("prayer")
    val presets = controller.ibadahTodayVm?.optJSONObject("presets")
        ?: prayerVm?.optJSONObject("ibadahPresets")
    val subtitles = prayerVm?.optJSONObject("ibadahSubtitles")

    val source = prayerVm?.optString("source", "manual") ?: "manual"
    val activePT = prayerVm?.optJSONObject("prayerTimes")
    val manualPT = prayerVm?.optJSONObject("manualPrayerTimes")
    val gpsLoc = prayerVm?.optJSONObject("gpsLocation")
    val gpsMethod = prayerVm?.optString("gpsMethod", "kemenag") ?: "kemenag"
    val gpsStatusText = prayerVm?.optString("gpsStatusText", "") ?: ""
    val subuhOffset = prayerVm?.optInt("subuhOffsetMins", 15) ?: 15
    val timingHint = prayerVm?.optString("timingHint", "") ?: ""

    val sourceOptions = listOf(
        "manual" to (if (isEn) "Manual Input" else "Input Manual"),
        "gps" to (if (isEn) "GPS Location (Offline)" else "Lokasi GPS (Otomatis)")
    )
    val methodOptions = listOf(
        "kemenag" to (if (isEn) "KEMENAG RI (20° / 18° +2m)" else "KEMENAG RI (20° / 18° +2 MENIT IHTIYAT)"),
        "mwl" to "Muslim World League (18° / 17°)",
        "isna" to "ISNA North America (15° / 15°)",
        "makkah" to "Umm al-Qura Makkah (18.5° / 90m)",
        "egypt" to (if (isEn) "Egypt Authority (19.5° / 17.5°)" else "Otoritas Mesir (19.5° / 17.5°)")
    )
    val offsetOptions = listOf(0, 10, 15, 20, 30).map {
        it.toString() to (if (isEn) "+$it Mins" else "+$it Menit")
    }

    var latText by remember(gpsLoc?.optDouble("lat", -6.9175)) {
        mutableStateOf((gpsLoc?.optDouble("lat", -6.9175) ?: -6.9175).toString())
    }
    var lonText by remember(gpsLoc?.optDouble("lon", 107.6191)) {
        mutableStateOf((gpsLoc?.optDouble("lon", 107.6191) ?: 107.6191).toString())
    }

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
                Text(
                    text = if (isEn) "Worship" else "Ibadah",
                    color = palette.textPrimary,
                    fontFamily = fonts.sans,
                    fontWeight = FontWeight.Bold,
                    fontSize = 20.sp
                )
            }

            // 1. Prayer Time Source (Manual / GPS)
            item {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    SectionKicker(text = if (isEn) "PRAYER TIME SOURCE" else "SUMBER WAKTU SHALAT")
                    TactileDropdownPicker(
                        selectedLabel = sourceOptions.firstOrNull { it.first == source }?.second ?: sourceOptions[0].second,
                        options = sourceOptions,
                        title = if (isEn) "Prayer Time Source" else "Sumber Waktu Shalat",
                        onSelect = { nextSrc ->
                            controller.dispatch(
                                JSONObject().put("type", "UPDATE_PRAYER").put("prayerSource", nextSrc),
                                toastMessage = if (isEn) {
                                    if (nextSrc == "gps") "PRAYER SOURCE: GPS" else "PRAYER SOURCE: MANUAL"
                                } else {
                                    if (nextSrc == "gps") "SUMBER WAKTU: GPS" else "SUMBER WAKTU: MANUAL"
                                }
                            )
                        },
                        modifier = Modifier.fillMaxWidth()
                    )

                    if (source == "gps") {
                        // Read-only calculated prayer pills (grid-5)
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(5.dp)
                        ) {
                            PRAYER_KEYS.forEach { (pk, labels) ->
                                Column(
                                    modifier = Modifier
                                        .weight(1f)
                                        .clip(RoundedCornerShape(8.dp))
                                        .background(palette.bgSurface)
                                        .border(BorderStroke(1.dp, palette.borderHairline), RoundedCornerShape(8.dp))
                                        .padding(horizontal = 3.dp, vertical = 7.dp),
                                    horizontalAlignment = Alignment.CenterHorizontally
                                ) {
                                    Text(
                                        text = if (isEn) labels.second else labels.first,
                                        color = palette.textMuted,
                                        fontFamily = fonts.sans,
                                        fontWeight = FontWeight.SemiBold,
                                        fontSize = 9.sp,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                    Text(
                                        text = activePT?.optString(pk, "--:--") ?: "--:--",
                                        color = palette.textPrimary,
                                        fontFamily = fonts.mono,
                                        fontWeight = FontWeight.Bold,
                                        fontSize = 11.sp,
                                        maxLines = 1
                                    )
                                }
                            }
                        }

                        // GPS panel card
                        SurfaceCard(cornerRadius = 12.dp, contentPadding = PaddingValues(13.dp)) {
                            Column(verticalArrangement = Arrangement.spacedBy(9.dp)) {
                                TactileLabelButton(
                                    text = if (isEn) "DETECT GPS LOCATION" else "DETEKSI GPS",
                                    onClick = onDetectGps,
                                    isPrimary = true,
                                    fontSize = 11.sp,
                                    minHeight = 40.dp,
                                    modifier = Modifier.fillMaxWidth()
                                )
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                        Text(if (isEn) "LATITUDE" else "LINTANG", color = palette.textMuted, fontFamily = fonts.mono, fontSize = 10.sp)
                                        RutinitasTextInput(
                                            value = latText,
                                            onValueChange = { latText = it },
                                            mono = true,
                                            textAlign = TextAlign.Center,
                                            keyboardType = KeyboardType.Decimal,
                                            modifier = Modifier.fillMaxWidth()
                                        )
                                    }
                                    Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                        Text(if (isEn) "LONGITUDE" else "BUJUR", color = palette.textMuted, fontFamily = fonts.mono, fontSize = 10.sp)
                                        RutinitasTextInput(
                                            value = lonText,
                                            onValueChange = { lonText = it },
                                            mono = true,
                                            textAlign = TextAlign.Center,
                                            keyboardType = KeyboardType.Decimal,
                                            modifier = Modifier.fillMaxWidth()
                                        )
                                    }
                                }
                                TactileLabelButton(
                                    text = if (isEn) "APPLY MANUAL COORDINATES" else "TERAPKAN KOORDINAT MANUAL",
                                    onClick = {
                                        val lat = latText.toDoubleOrNull()?.coerceIn(-90.0, 90.0)
                                        val lon = lonText.toDoubleOrNull()?.coerceIn(-180.0, 180.0)
                                        if (lat != null && lon != null) {
                                            val tzHrs = java.util.TimeZone.getDefault().getOffset(System.currentTimeMillis()) / 3600000.0
                                            controller.applyGpsLocation(lat, lon, String.format(java.util.Locale.US, "%.4f, %.4f", lat, lon), tzHrs)
                                        } else {
                                            controller.showToast(if (isEn) "Invalid coordinates" else "Koordinat tidak valid")
                                        }
                                    },
                                    isPrimary = false,
                                    fontSize = 10.sp,
                                    minHeight = 38.dp,
                                    modifier = Modifier.fillMaxWidth()
                                )
                                TactileDropdownPicker(
                                    selectedLabel = methodOptions.firstOrNull { it.first == gpsMethod }?.second ?: methodOptions[0].second,
                                    options = methodOptions,
                                    title = if (isEn) "Calculation Method" else "Metode Hisab Waktu Shalat",
                                    onSelect = { method ->
                                        controller.dispatch(
                                            JSONObject().put("type", "UPDATE_PRAYER").put("gpsMethod", method),
                                            toastMessage = if (isEn) "CALCULATION METHOD UPDATED" else "METODE HISAB DIPERBARUI"
                                        )
                                    },
                                    modifier = Modifier.fillMaxWidth()
                                )
                                if (gpsStatusText.isNotBlank()) {
                                    Text(
                                        text = gpsStatusText,
                                        color = palette.textMuted,
                                        fontFamily = fonts.sans,
                                        fontSize = 11.sp
                                    )
                                }
                            }
                        }
                    } else {
                        // Manual 5 prayer time inputs card
                        SurfaceCard(cornerRadius = 12.dp, contentPadding = PaddingValues(13.dp)) {
                            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                PRAYER_KEYS.forEach { (pk, labels) ->
                                    val savedTime = manualPT?.optString(pk, activePT?.optString(pk, "04:30") ?: "04:30") ?: "04:30"
                                    var timeInput by remember(savedTime) { mutableStateOf(savedTime) }
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.SpaceBetween
                                    ) {
                                        Text(
                                            text = if (isEn) labels.second else labels.first,
                                            color = palette.textSecondary,
                                            fontFamily = fonts.mono,
                                            fontWeight = FontWeight.SemiBold,
                                            fontSize = 12.sp
                                        )
                                        RutinitasTextInput(
                                            value = timeInput,
                                            onValueChange = { raw ->
                                                timeInput = raw.take(5)
                                                if (Regex("^([01]\\d|2[0-3]):[0-5]\\d$").matches(timeInput)) {
                                                    val pLabel = if (isEn) labels.second else labels.first
                                                    controller.dispatch(
                                                        JSONObject()
                                                            .put("type", "UPDATE_PRAYER")
                                                            .put("manualTimeKey", pk)
                                                            .put("manualTimeVal", timeInput),
                                                        toastMessage = if (isEn) "$pLabel TIME UPDATED" else "WAKTU $pLabel DIPERBARUI"
                                                    )
                                                }
                                            },
                                            mono = true,
                                            textAlign = TextAlign.Center,
                                            modifier = Modifier.width(92.dp)
                                        )
                                    }
                                }
                            }
                        }
                    }

                    // Subuh Offset row
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Text(
                            text = if (isEn) "Start Delay After Fajr" else "Jeda Mulai Setelah Subuh",
                            color = palette.textPrimary,
                            fontFamily = fonts.sans,
                            fontWeight = FontWeight.SemiBold,
                            fontSize = 13.sp,
                            modifier = Modifier.weight(1f).padding(end = 10.dp)
                        )
                        TactileDropdownPicker(
                            selectedLabel = offsetOptions.firstOrNull { it.first == subuhOffset.toString() }?.second ?: "+$subuhOffset",
                            options = offsetOptions,
                            title = if (isEn) "Start Delay After Fajr" else "Jeda Mulai Setelah Subuh",
                            onSelect = { offStr ->
                                val off = offStr.toIntOrNull() ?: 15
                                controller.dispatch(
                                    JSONObject()
                                        .put("type", "UPDATE_PRAYER")
                                        .put("subuhOffsetMins", off),
                                    toastMessage = if (isEn) "FAJR DELAY: +$off MIN" else "JEDA SUBUH: +$off MENIT"
                                )
                            },
                            modifier = Modifier.width(136.dp)
                        )
                    }

                    if (timingHint.isNotBlank()) {
                        Text(
                            text = timingHint,
                            color = palette.textMuted,
                            fontFamily = fonts.sans,
                            fontSize = 11.sp,
                            lineHeight = 16.sp
                        )
                    }
                }
            }

            // 2. 7 Worship & Sunnah Tracking Presets (NO Statistics / Today checklist in this tab!)
            item {
                Box(Modifier.fillMaxWidth().height(1.dp).background(palette.borderHairline))
                Spacer(Modifier.height(10.dp))
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    SectionKicker(text = if (isEn) "WORSHIP & SUNNAH TRACKING" else "PELACAKAN IBADAH & SUNNAH")
                    IBADAH_PRESET_KEYS.forEach { (key, labels) ->
                        val on = presets?.optBoolean(key, false) == true
                        val sub = subtitles?.optString(key, "") ?: ""
                        TactileToggleButton(
                            text = if (isEn) labels.second else labels.first,
                            subtitle = sub.ifBlank { null },
                            checked = on,
                            onClick = {
                                val label = if (isEn) labels.second else labels.first
                                controller.dispatch(
                                    JSONObject().put("type", "TOGGLE_IBADAH_PRESET").put("presetId", key),
                                    toastMessage = if (isEn) {
                                        if (!on) "$label ON" else "$label OFF"
                                    } else {
                                        if (!on) "$label AKTIF" else "$label NONAKTIF"
                                    }
                                )
                            },
                            modifier = Modifier.fillMaxWidth()
                        )
                    }
                    Text(
                        text = if (isEn) {
                            "Enable items to log from the prayer chip modal on Home, Worship timeline lane, and 12-month statistics."
                        } else {
                            "Aktifkan ibadah yang ingin dicatat dan ditampilkan di Beranda, linimasa Ibadah, serta statistik 12 bulan tanpa menggeser jadwal hafalan maupun aktivitas harian."
                        },
                        color = palette.textMuted,
                        fontFamily = fonts.sans,
                        fontSize = 11.sp,
                        lineHeight = 16.sp
                    )
                }
            }
        }
    }
}

@Composable
fun WorshipModalDialog(
    controller: CoreUiController,
    onDismiss: () -> Unit
) {
    val palette = Rutinitas.colors
    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false)
    ) {
        ModalTransitionContainer(
            scrimColor = palette.scrim,
            contentAlignment = Alignment.BottomCenter,
            onScrimClick = onDismiss
        ) {
            SurfaceCard(
                modifier = Modifier
                    .padding(top = 32.dp)
                    .widthIn(max = 560.dp)
                    .fillMaxWidth()
                    .fillMaxHeight()
                    .selectiveShadow(elevation = 16.dp, shape = RoundedCornerShape(22.dp), palette = palette),
                cornerRadius = 22.dp,
                contentPadding = PaddingValues(0.dp)
            ) {
                Column(modifier = Modifier.fillMaxSize()) {
                    ModalHeaderBar(
                        title = controller.ibadahTodayVm?.optString(
                            "title",
                            if (controller.isEn) "Worship & Statistics" else "Ibadah & Statistik"
                        ) ?: "",
                        onClose = onDismiss
                    )
                    WorshipModalBody(
                        controller = controller,
                        modifier = Modifier.weight(1f)
                    )
                }
            }
        }
    }
}

@Composable
private fun WorshipModalBody(
    controller: CoreUiController,
    modifier: Modifier = Modifier
) {
    val palette = Rutinitas.colors
    val fonts = Rutinitas.fonts
    val isEn = controller.isEn
    val todayVm = controller.ibadahTodayVm
    val statsVm = controller.ibadahStatsVm
    val tabMode = controller.worshipTabMode
    var selectedDayStr by remember { mutableStateOf<String?>(null) }
    var selectedMonthKey by remember { mutableStateOf<String?>(null) }

    Column(modifier = modifier.fillMaxWidth()) {
        // 2-tab switcher: Today | Statistics
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 8.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            TactileLabelButton(
                text = if (isEn) "Today" else "Hari Ini",
                onClick = {
                    controller.worshipTabMode = "today"
                    controller.refreshIbadahToday()
                },
                isPrimary = tabMode == "today",
                fontSize = 12.sp,
                minHeight = 40.dp,
                modifier = Modifier.weight(1f)
            )
            TactileLabelButton(
                text = if (isEn) "Statistics" else "Statistik",
                onClick = {
                    controller.worshipTabMode = "stats"
                    controller.refreshIbadahStats()
                },
                isPrimary = tabMode == "stats",
                fontSize = 12.sp,
                minHeight = 40.dp,
                modifier = Modifier.weight(1f)
            )
        }

        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 4.dp, bottom = 36.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            if (tabMode == "today") {
                if (todayVm != null && todayVm.optBoolean("anyEnabled", false)) {
                    val todayStr = todayVm.optString("todayStr", "")
                    val activePrayer = todayVm.optJSONObject("activePrayer")
                    if (activePrayer != null) {
                        item {
                            SurfaceCard(backgroundColor = palette.bgSurface, borderColor = palette.borderMid) {
                                Column(verticalArrangement = Arrangement.spacedBy(9.dp)) {
                                    SectionKicker(text = activePrayer.optString("kicker", ""), color = palette.accentText)
                                    if (!activePrayer.isNull("key") && activePrayer.optString("key", "").isNotEmpty()) {
                                        val pk = activePrayer.optString("key")
                                        Row(
                                            modifier = Modifier.fillMaxWidth(),
                                            horizontalArrangement = Arrangement.SpaceBetween,
                                            verticalAlignment = Alignment.CenterVertically
                                        ) {
                                            Text(
                                                text = "${activePrayer.optString("name")} · ${activePrayer.optString("timeText")}",
                                                color = palette.textPrimary,
                                                fontFamily = fonts.mono,
                                                fontWeight = FontWeight.Bold,
                                                fontSize = 15.sp
                                            )
                                            Text(
                                                text = activePrayer.optString("badgeText"),
                                                color = palette.accentText,
                                                fontFamily = fonts.mono,
                                                fontWeight = FontWeight.Bold,
                                                fontSize = 11.sp
                                            )
                                        }
                                        val opts = activePrayer.optJSONArray("options")
                                        if (opts != null) {
                                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                                for (i in 0 until opts.length()) {
                                                    val o = opts.optJSONObject(i) ?: continue
                                                    val code = o.optString("code")
                                                    val sel = o.optBoolean("selected", false)
                                                    QualityPill(
                                                        label = o.optString("label"),
                                                        code = code,
                                                        selected = sel,
                                                        enabled = !o.optBoolean("disabled", false),
                                                        onClick = {
                                                            controller.dispatch(
                                                                JSONObject()
                                                                    .put("type", "SET_PRAYER_QUALITY")
                                                                    .put("dateStr", todayStr)
                                                                    .put("prayerKey", pk)
                                                                    .put("quality", if (sel) JSONObject.NULL else code)
                                                            )
                                                        },
                                                        modifier = Modifier.weight(1f)
                                                    )
                                                }
                                            }
                                        }
                                    } else {
                                        Text(
                                            text = activePrayer.optString("note", ""),
                                            color = palette.textSecondary,
                                            fontFamily = fonts.sans,
                                            fontSize = 12.sp
                                        )
                                    }
                                }
                            }
                        }
                    }

                    val prayers = todayVm.optJSONArray("prayers")
                    if (prayers != null && prayers.length() > 0) {
                        item {
                            SurfaceCard {
                                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                    SectionKicker(text = if (isEn) "TODAY'S PRAYERS" else "SHALAT HARI INI")
                                    for (i in 0 until prayers.length()) {
                                        val pr = prayers.optJSONObject(i) ?: continue
                                        val pk = pr.optString("key")
                                        Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                                            Row(
                                                modifier = Modifier.fillMaxWidth(),
                                                horizontalArrangement = Arrangement.SpaceBetween
                                            ) {
                                                Text(
                                                    text = "${pr.optString("name")} · ${pr.optString("timeText")}",
                                                    color = palette.textPrimary,
                                                    fontFamily = fonts.mono,
                                                    fontWeight = FontWeight.Bold,
                                                    fontSize = 12.sp
                                                )
                                                Text(
                                                    text = pr.optString("statusText"),
                                                    color = palette.textMuted,
                                                    fontFamily = fonts.mono,
                                                    fontSize = 10.sp
                                                )
                                            }
                                            val opts = pr.optJSONArray("options")
                                            if (opts != null) {
                                                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                                    for (j in 0 until opts.length()) {
                                                        val o = opts.optJSONObject(j) ?: continue
                                                        val code = o.optString("code")
                                                        val sel = o.optBoolean("selected", false)
                                                        QualityPill(
                                                            label = o.optString("label"),
                                                            code = code,
                                                            selected = sel,
                                                            enabled = !o.optBoolean("disabled", false),
                                                            onClick = {
                                                                controller.dispatch(
                                                                    JSONObject()
                                                                        .put("type", "SET_PRAYER_QUALITY")
                                                                        .put("dateStr", todayStr)
                                                                        .put("prayerKey", pk)
                                                                        .put("quality", if (sel) JSONObject.NULL else code)
                                                                )
                                                            },
                                                            modifier = Modifier.weight(1f)
                                                        )
                                                    }
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }

                    val sunnahArr = todayVm.optJSONArray("sunnah")
                    if (sunnahArr != null && sunnahArr.length() > 0) {
                        item {
                            Column(verticalArrangement = Arrangement.spacedBy(7.dp)) {
                                SectionKicker(text = "SUNNAH & RAWATIB")
                                for (i in 0 until sunnahArr.length()) {
                                    val it = sunnahArr.optJSONObject(i) ?: continue
                                    val id = it.optString("id")
                                    if (it.optString("kind") == "counter") {
                                        SurfaceCard(
                                            backgroundColor = if (it.optInt("count", 0) > 0) palette.accentSoft else palette.bgSurface,
                                            borderColor = if (it.optInt("count", 0) > 0) palette.accentBorder else palette.borderHairline,
                                            contentPadding = PaddingValues(horizontal = 12.dp, vertical = 10.dp)
                                        ) {
                                            StepperControlRow(
                                                label = it.optString("title"),
                                                valueText = it.optString("valueText", "0 / 8"),
                                                canMinus = it.optBoolean("canDecrement", false),
                                                canPlus = it.optBoolean("canIncrement", true),
                                                onMinus = {
                                                    controller.dispatch(
                                                        JSONObject().put("type", "STEP_RAWATIB_LOG").put("dateStr", todayStr).put("delta", -1)
                                                    )
                                                },
                                                onPlus = {
                                                    controller.dispatch(
                                                        JSONObject().put("type", "STEP_RAWATIB_LOG").put("dateStr", todayStr).put("delta", 1)
                                                    )
                                                }
                                            )
                                        }
                                    } else {
                                        val checked = it.optBoolean("checked", false)
                                        val disabled = it.optBoolean("disabled", false)
                                        TactileButton(
                                            onClick = {
                                                controller.dispatch(
                                                    JSONObject().put("type", "TOGGLE_SUNNAH_LOG").put("dateStr", todayStr).put("sunnahId", id)
                                                )
                                            },
                                            enabled = !disabled,
                                            isPrimary = checked,
                                            backgroundColor = if (checked) palette.accentSoft else palette.bgSurface,
                                            pressedBackgroundColor = if (checked) palette.accentBorder else palette.bgPress,
                                            borderColor = if (checked) palette.accentBorder else palette.borderHairline,
                                            lipColor = if (checked) palette.chipShadow3d else palette.neutralShadow3d,
                                            lipHeight = 1.5.dp,
                                            cornerRadius = 12.dp,
                                            minHeight = 46.dp,
                                            contentPadding = PaddingValues(horizontal = 12.dp, vertical = 9.dp),
                                            modifier = Modifier.fillMaxWidth()
                                        ) {
                                            Row(
                                                modifier = Modifier.fillMaxWidth(),
                                                verticalAlignment = Alignment.CenterVertically,
                                                horizontalArrangement = Arrangement.spacedBy(10.dp)
                                            ) {
                                                Box(
                                                    modifier = Modifier
                                                        .size(20.dp)
                                                        .clip(RoundedCornerShape(6.dp))
                                                        .background(if (checked) palette.accent else palette.bgSubtle)
                                                        .border(
                                                            BorderStroke(1.dp, if (checked) palette.accent else palette.borderMid),
                                                            RoundedCornerShape(6.dp)
                                                        ),
                                                    contentAlignment = Alignment.Center
                                                ) {
                                                    if (checked) {
                                                        NavIcon(kind = "check", tint = palette.accentInk, modifier = Modifier.size(13.dp))
                                                    }
                                                }
                                                Column(modifier = Modifier.weight(1f)) {
                                                    Text(
                                                        text = it.optString("title"),
                                                        color = if (disabled) palette.textMuted else palette.textPrimary,
                                                        fontFamily = fonts.sans,
                                                        fontWeight = FontWeight.Bold,
                                                        fontSize = 13.sp
                                                    )
                                                    Text(
                                                        text = it.optString("subtitle"),
                                                        color = palette.textMuted,
                                                        fontFamily = fonts.sans,
                                                        fontSize = 11.sp
                                                    )
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                } else {
                    item {
                        SurfaceCard {
                            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                Text(
                                    text = todayVm?.optString(
                                        "emptyNote",
                                        if (isEn) "Enable worship presets in the Worship tab to start tracking." else "Aktifkan preset ibadah di tab Ibadah untuk mulai mencatat."
                                    ) ?: "",
                                    color = palette.textSecondary,
                                    fontFamily = fonts.sans,
                                    fontSize = 13.sp
                                )
                                TactileLabelButton(
                                    text = if (isEn) "OPEN WORSHIP SETTINGS" else "BUKA PENGATURAN IBADAH",
                                    onClick = {
                                        controller.showWorshipModal = false
                                        controller.activeTab = NavTab.WORSHIP
                                        controller.refreshSystem(false)
                                    },
                                    isPrimary = true,
                                    fontSize = 11.sp,
                                    minHeight = 40.dp,
                                    modifier = Modifier.fillMaxWidth()
                                )
                            }
                        }
                    }
                }
            } else if (statsVm != null) {
                item {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        TactileLabelButton(
                            text = if (isEn) "30 Days" else "30 Hari",
                            onClick = {
                                controller.ibadahStatsRange = "30d"
                                controller.refreshIbadahStats()
                            },
                            isPrimary = controller.ibadahStatsRange == "30d",
                            fontSize = 12.sp,
                            minHeight = 40.dp,
                            modifier = Modifier.weight(1f)
                        )
                        TactileLabelButton(
                            text = if (isEn) "12 Months" else "12 Bulan",
                            onClick = {
                                controller.ibadahStatsRange = "12m"
                                controller.refreshIbadahStats()
                            },
                            isPrimary = controller.ibadahStatsRange == "12m",
                            fontSize = 12.sp,
                            minHeight = 40.dp,
                            modifier = Modifier.weight(1f)
                        )
                    }
                }

                // 2x2 Legend Grid
                item {
                    Column(verticalArrangement = Arrangement.spacedBy(7.dp)) {
                        Text(
                            text = statsVm.optString("summaryMetaText", ""),
                            color = palette.textSecondary,
                            fontFamily = fonts.mono,
                            fontSize = 11.sp
                        )
                        val legend = statsVm.optJSONArray("legend")
                        if (legend != null && legend.length() >= 4) {
                            for (row in 0..1) {
                                Row(horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                                    for (col in 0..1) {
                                        val l = legend.optJSONObject(row * 2 + col) ?: continue
                                        val code = l.optString("code")
                                        val swColor = when (code) {
                                            "j" -> palette.accent
                                            "a" -> palette.ibadahOnTime
                                            "l" -> palette.borderStrong
                                            else -> palette.bgSubtle
                                        }
                                        SurfaceCard(
                                            cornerRadius = 12.dp,
                                            contentPadding = PaddingValues(horizontal = 11.dp, vertical = 9.dp),
                                            modifier = Modifier.weight(1f)
                                        ) {
                                            Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                                                Row(
                                                    verticalAlignment = Alignment.CenterVertically,
                                                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                                                ) {
                                                    Box(
                                                        modifier = Modifier
                                                            .size(11.dp)
                                                            .clip(RoundedCornerShape(3.dp))
                                                            .background(swColor)
                                                            .then(
                                                                if (code == "u") {
                                                                    Modifier.border(1.dp, palette.borderMid, RoundedCornerShape(3.dp))
                                                                } else Modifier
                                                            )
                                                    )
                                                    Text(
                                                        text = l.optString("label"),
                                                        color = palette.textSecondary,
                                                        fontFamily = fonts.sans,
                                                        fontWeight = FontWeight.SemiBold,
                                                        fontSize = 11.sp,
                                                        maxLines = 1,
                                                        overflow = TextOverflow.Ellipsis
                                                    )
                                                }
                                                Text(
                                                    text = l.optString("valueText"),
                                                    color = palette.textPrimary,
                                                    fontFamily = fonts.mono,
                                                    fontWeight = FontWeight.Bold,
                                                    fontSize = 13.sp
                                                )
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }

                // TACTILE 30-day calendar heatmap OR TACTILE 12-month 3D stacked bar chart
                if (controller.ibadahStatsRange == "30d") {
                    item {
                        val days30 = statsVm.optJSONArray("days30")
                        val weekdays = statsVm.optJSONArray("weekdays")
                        if (days30 != null && days30.length() > 0) {
                            SurfaceCard(cornerRadius = 14.dp, contentPadding = PaddingValues(13.dp)) {
                                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                    SectionKicker(text = if (isEn) "30-DAY CALENDAR" else "KALENDER 30 HARI")
                                    Row(horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                                        for (w in 0..6) {
                                            val lbl = weekdays?.optString(w, "") ?: listOf("M", "T", "W", "T", "F", "S", "S")[w]
                                            Text(
                                                text = lbl,
                                                color = palette.textMuted,
                                                fontFamily = fonts.mono,
                                                fontWeight = FontWeight.SemiBold,
                                                fontSize = 10.sp,
                                                textAlign = TextAlign.Center,
                                                modifier = Modifier.weight(1f)
                                            )
                                        }
                                    }
                                    val firstDow = days30.optJSONObject(0)?.optInt("dow", 1) ?: 1
                                    val leading = (firstDow + 6) % 7
                                    val totalCells = leading + days30.length()
                                    val rows = (totalCells + 6) / 7
                                    for (r in 0 until rows) {
                                        Row(horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                                            for (c in 0 until 7) {
                                                val dayIdx = (r * 7 + c) - leading
                                                if (dayIdx in 0 until days30.length()) {
                                                    val d = days30.optJSONObject(dayIdx)!!
                                                    val ds = d.optString("dateStr")
                                                    val tier = d.optString("tier")
                                                    val isToday = d.optBoolean("isToday", false)
                                                    val hasUnrec = d.optBoolean("hasUnrecorded", false)
                                                    val sel = selectedDayStr == ds
                                                    val bg = when (tier) {
                                                        "tier-j" -> palette.accent
                                                        "tier-a" -> palette.ibadahOnTime
                                                        "tier-l" -> palette.borderStrong
                                                        "sunnah-only" -> palette.accentSoft
                                                        "empty-history" -> palette.bgPure
                                                        else -> palette.bgSubtle
                                                    }
                                                    val fg = when (tier) {
                                                        "tier-j" -> palette.accentInk
                                                        "tier-a" -> if (palette.isDark) Color(0xFF0B2619) else Color.White
                                                        "tier-l" -> if (palette.isDark) Color(0xFF0F1612) else Color.White
                                                        "sunnah-only" -> palette.accentText
                                                        else -> palette.textSecondary
                                                    }
                                                    val borderCol = when {
                                                        sel -> palette.textPrimary
                                                        hasUnrec -> palette.textPrimary
                                                        isToday -> palette.accentText
                                                        tier == "sunnah-only" -> palette.accentBorder
                                                        tier == "unrecorded" -> palette.borderMid
                                                        else -> palette.borderHairline
                                                    }
                                                    TactileSurfaceTap(
                                                        onClick = { selectedDayStr = ds },
                                                        isPrimary = tier == "tier-j",
                                                        pressedScale = 0.90f,
                                                        pressedShiftY = 1.dp,
                                                        modifier = Modifier
                                                            .weight(1f)
                                                            .height(35.dp)
                                                            .clip(RoundedCornerShape(7.dp))
                                                            .background(bg)
                                                            .border(
                                                                BorderStroke(if (sel || isToday) 1.5.dp else 1.dp, borderCol),
                                                                RoundedCornerShape(7.dp)
                                                            )
                                                    ) {
                                                        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                                                            Text(
                                                                text = d.optInt("dayNumber", dayIdx + 1).toString(),
                                                                color = fg,
                                                                fontFamily = fonts.mono,
                                                                fontWeight = FontWeight.SemiBold,
                                                                fontSize = 11.sp
                                                            )
                                                        }
                                                    }
                                                } else {
                                                    Spacer(Modifier.weight(1f).height(35.dp))
                                                }
                                            }
                                        }
                                    }

                                    val detailDay = remember(days30, selectedDayStr) {
                                        var match: JSONObject? = null
                                        for (i in 0 until days30.length()) {
                                            val d = days30.optJSONObject(i)
                                            if (d != null && d.optString("dateStr") == selectedDayStr) {
                                                match = d
                                                break
                                            }
                                        }
                                        match ?: days30.optJSONObject(days30.length() - 1)
                                    }
                                    if (detailDay != null) {
                                        Box(Modifier.fillMaxWidth().height(1.dp).background(palette.borderHairline))
                                        Row(
                                            modifier = Modifier.fillMaxWidth(),
                                            horizontalArrangement = Arrangement.SpaceBetween
                                        ) {
                                            Text(
                                                text = detailDay.optString("dateBadgeText"),
                                                color = palette.textPrimary,
                                                fontFamily = fonts.mono,
                                                fontWeight = FontWeight.Bold,
                                                fontSize = 12.sp
                                            )
                                            Text(
                                                text = "${detailDay.optInt("loggedCount", 0)}/${detailDay.optInt("elapsedCount", 0)}",
                                                color = palette.textSecondary,
                                                fontFamily = fonts.mono,
                                                fontWeight = FontWeight.SemiBold,
                                                fontSize = 11.sp
                                            )
                                        }
                                        val pArr = detailDay.optJSONArray("prayers")
                                        if (pArr != null && pArr.length() > 0) {
                                            Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                                for (i in 0 until pArr.length()) {
                                                    val p = pArr.optJSONObject(i) ?: continue
                                                    val q = if (p.isNull("quality")) "" else p.optString("quality", "")
                                                    val chipBg = when (q) {
                                                        "j" -> palette.accentSoft
                                                        "a" -> palette.ibadahOnTimeSoft
                                                        "l" -> palette.ibadahEndTimeSoft
                                                        else -> palette.bgSubtle
                                                    }
                                                    val chipBorder = when (q) {
                                                        "j" -> palette.accentBorder
                                                        "a" -> palette.ibadahOnTimeBorder
                                                        "l" -> palette.borderStrong
                                                        else -> palette.borderHairline
                                                    }
                                                    Column(
                                                        modifier = Modifier
                                                            .weight(1f)
                                                            .clip(RoundedCornerShape(8.dp))
                                                            .background(chipBg)
                                                            .border(BorderStroke(1.dp, chipBorder), RoundedCornerShape(8.dp))
                                                            .padding(horizontal = 5.dp, vertical = 5.dp)
                                                    ) {
                                                        Text(p.optString("name"), color = palette.textPrimary, fontFamily = fonts.sans, fontWeight = FontWeight.Bold, fontSize = 9.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                                        Text(p.optString("statusText"), color = palette.textSecondary, fontFamily = fonts.sans, fontSize = 8.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                                    }
                                                }
                                            }
                                        }
                                        Text(detailDay.optString("sunnahSummaryText"), color = palette.textSecondary, fontFamily = fonts.sans, fontSize = 11.sp)
                                    }
                                }
                            }
                        }
                    }
                } else {
                    item {
                        val months = statsVm.optJSONArray("months12")
                        if (months != null && months.length() > 0) {
                            val maxCap = remember(months) {
                                var m = 1
                                for (i in 0 until months.length()) {
                                    m = max(m, months.optJSONObject(i)?.optInt("elapsedTotal", 0) ?: 0)
                                }
                                m
                            }
                            val hasRealMax = remember(months) {
                                (0 until months.length()).any { (months.optJSONObject(it)?.optInt("elapsedTotal", 0) ?: 0) > 0 }
                            }
                            val midCap = (maxCap / 2.0).roundToInt()
                            val plotHeight = 114.dp

                            SurfaceCard(cornerRadius = 14.dp, contentPadding = PaddingValues(13.dp)) {
                                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        SectionKicker(text = if (isEn) "12-MONTH TREND" else "TREN 12 BULAN")
                                        Text(if (isEn) "Tap a month" else "Ketuk bulan", color = palette.textMuted, fontFamily = fonts.sans, fontSize = 10.sp)
                                    }

                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        verticalAlignment = Alignment.Top,
                                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                                    ) {
                                        Box(modifier = Modifier.width(28.dp).height(plotHeight)) {
                                            Text(if (hasRealMax) maxCap.toString() else "0", color = palette.textMuted, fontFamily = fonts.mono, fontSize = 9.sp, modifier = Modifier.align(Alignment.TopEnd))
                                            if (hasRealMax && midCap in 1 until maxCap) {
                                                Text(midCap.toString(), color = palette.textMuted, fontFamily = fonts.mono, fontSize = 9.sp, modifier = Modifier.align(Alignment.CenterEnd))
                                            }
                                            Text("0", color = palette.textMuted, fontFamily = fonts.mono, fontSize = 9.sp, modifier = Modifier.align(Alignment.BottomEnd))
                                        }

                                        val gridColor = palette.borderHairline
                                        val baseColor = palette.borderMid
                                        Row(
                                            modifier = Modifier
                                                .weight(1f)
                                                .drawBehind {
                                                    val dash = PathEffect.dashPathEffect(floatArrayOf(6f, 6f), 0f)
                                                    val ph = plotHeight.toPx()
                                                    drawLine(gridColor, Offset(0f, 0f), Offset(size.width, 0f), 1.5f, pathEffect = dash)
                                                    if (hasRealMax && midCap in 1 until maxCap) {
                                                        val midY = ph * (1f - midCap.toFloat() / maxCap.toFloat())
                                                        drawLine(gridColor, Offset(0f, midY), Offset(size.width, midY), 1.5f, pathEffect = dash)
                                                    }
                                                    drawLine(baseColor, Offset(0f, ph), Offset(size.width, ph), 2f)
                                                },
                                            horizontalArrangement = Arrangement.spacedBy(2.dp)
                                        ) {
                                            val fallbackKey = months.optJSONObject(months.length() - 1)?.optString("monthKey") ?: ""
                                            val effSelectedKey = selectedMonthKey ?: fallbackKey

                                            for (i in 0 until months.length()) {
                                                val m = months.optJSONObject(i) ?: continue
                                                val mk = m.optString("monthKey")
                                                val elapsed = m.optInt("elapsedTotal", 0)
                                                val counts = m.optJSONObject("counts")
                                                val j = counts?.optInt("j", 0) ?: 0
                                                val a = counts?.optInt("a", 0) ?: 0
                                                val l = counts?.optInt("l", 0) ?: 0
                                                val u = counts?.optInt("unrecorded", 0) ?: 0
                                                val sel = mk == effSelectedKey

                                                val barLip = when {
                                                    j > 0 -> palette.accentShadow3d
                                                    a > 0 -> palette.ibadahOnTimeShadow
                                                    l > 0 -> palette.ibadahEndTimeShadow
                                                    else -> palette.neutralShadow3d
                                                }

                                                // Tactile 3D stacked bar column!
                                                TactileSurfaceTap(
                                                    onClick = { selectedMonthKey = mk },
                                                    isPrimary = elapsed > 0,
                                                    pressedScale = 0.92f,
                                                    pressedShiftY = 2.dp,
                                                    modifier = Modifier
                                                        .weight(1f)
                                                        .clip(RoundedCornerShape(6.dp))
                                                        .background(if (sel) palette.bgSubtle else Color.Transparent)
                                                        .then(
                                                            if (sel) Modifier.border(1.dp, palette.borderMid, RoundedCornerShape(6.dp)) else Modifier
                                                        )
                                                        .padding(horizontal = 1.dp, vertical = 2.dp)
                                                ) {
                                                    Column(
                                                        modifier = Modifier.fillMaxWidth(),
                                                        horizontalAlignment = Alignment.CenterHorizontally
                                                    ) {
                                                        Box(
                                                            modifier = Modifier.fillMaxWidth().height(plotHeight).padding(bottom = 3.dp),
                                                            contentAlignment = Alignment.BottomCenter
                                                        ) {
                                                            if (elapsed > 0) {
                                                                val frac = (elapsed.toFloat() / maxCap.toFloat()).coerceIn(0.055f, 1f)
                                                                val barH = plotHeight * frac
                                                                val sum = max(1, j + a + l + u).toFloat()
                                                                Box(
                                                                    modifier = Modifier
                                                                        .widthIn(max = 16.dp)
                                                                        .fillMaxWidth(0.84f)
                                                                        .height(barH)
                                                                        .drawBehind {
                                                                            drawRoundRect(
                                                                                color = barLip,
                                                                                topLeft = Offset(0f, 2.dp.toPx()),
                                                                                size = size,
                                                                                cornerRadius = CornerRadius(4.dp.toPx(), 4.dp.toPx())
                                                                            )
                                                                        }
                                                                        .clip(RoundedCornerShape(topStart = 5.dp, topEnd = 5.dp, bottomStart = 4.dp, bottomEnd = 4.dp))
                                                                ) {
                                                                    Column(modifier = Modifier.fillMaxSize()) {
                                                                        if (u > 0) Box(Modifier.fillMaxWidth().weight(u / sum).background(palette.bgSubtle).border(0.5.dp, palette.borderMid))
                                                                        if (l > 0) Box(Modifier.fillMaxWidth().weight(l / sum).background(palette.borderStrong))
                                                                        if (a > 0) Box(Modifier.fillMaxWidth().weight(a / sum).background(palette.ibadahOnTime))
                                                                        if (j > 0) Box(Modifier.fillMaxWidth().weight(j / sum).background(palette.accent))
                                                                    }
                                                                    Box(
                                                                        modifier = Modifier
                                                                            .fillMaxSize()
                                                                            .background(
                                                                                Brush.horizontalGradient(
                                                                                    listOf(
                                                                                        Color.White.copy(alpha = 0.22f),
                                                                                        Color.White.copy(alpha = 0.03f),
                                                                                        Color.Black.copy(alpha = 0.12f)
                                                                                    )
                                                                                )
                                                                            )
                                                                    )
                                                                }
                                                            } else {
                                                                Box(
                                                                    modifier = Modifier
                                                                        .widthIn(max = 16.dp)
                                                                        .fillMaxWidth(0.84f)
                                                                        .height(4.dp)
                                                                        .clip(RoundedCornerShape(3.dp))
                                                                        .background(palette.borderHairline)
                                                                )
                                                            }
                                                        }
                                                        Text(
                                                            text = m.optString("shortMonth"),
                                                            color = if (sel) palette.accentText else palette.textMuted,
                                                            fontFamily = fonts.mono,
                                                            fontWeight = if (sel) FontWeight.Bold else FontWeight.Medium,
                                                            fontSize = 8.sp,
                                                            maxLines = 1
                                                        )
                                                    }
                                                }
                                            }
                                        }
                                    }

                                    val detailMonth = remember(months, selectedMonthKey) {
                                        var match: JSONObject? = null
                                        for (i in 0 until months.length()) {
                                            val m = months.optJSONObject(i)
                                            if (m != null && m.optString("monthKey") == selectedMonthKey) {
                                                match = m
                                                break
                                            }
                                        }
                                        match ?: months.optJSONObject(months.length() - 1)
                                    }
                                    if (detailMonth != null) {
                                        Box(Modifier.fillMaxWidth().height(1.dp).background(palette.borderHairline))
                                        Row(
                                            modifier = Modifier.fillMaxWidth(),
                                            horizontalArrangement = Arrangement.SpaceBetween
                                        ) {
                                            Text(detailMonth.optString("fullLabel"), color = palette.textPrimary, fontFamily = fonts.sans, fontWeight = FontWeight.Bold, fontSize = 13.sp)
                                            Text(detailMonth.optString("metaText"), color = palette.textSecondary, fontFamily = fonts.mono, fontWeight = FontWeight.SemiBold, fontSize = 11.sp)
                                        }
                                        val metrics = detailMonth.optJSONArray("metrics")
                                        if (metrics != null && metrics.length() >= 4) {
                                            for (r in 0..1) {
                                                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                                    for (c in 0..1) {
                                                        val mt = metrics.optJSONObject(r * 2 + c) ?: continue
                                                        val code = mt.optString("code")
                                                        Row(
                                                            modifier = Modifier
                                                                .weight(1f)
                                                                .clip(RoundedCornerShape(8.dp))
                                                                .background(palette.bgSubtle)
                                                                .border(
                                                                    BorderStroke(1.dp, if (code == "u") palette.borderMid else palette.borderHairline),
                                                                    RoundedCornerShape(8.dp)
                                                                )
                                                                .padding(horizontal = 9.dp, vertical = 6.dp),
                                                            horizontalArrangement = Arrangement.SpaceBetween,
                                                            verticalAlignment = Alignment.CenterVertically
                                                        ) {
                                                            Text(mt.optString("label"), color = palette.textSecondary, fontFamily = fonts.sans, fontSize = 10.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                                                            Spacer(Modifier.width(4.dp))
                                                            Text(mt.optString("valueText"), color = palette.textPrimary, fontFamily = fonts.mono, fontWeight = FontWeight.Bold, fontSize = 10.sp)
                                                        }
                                                    }
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }

                // Per-prayer horizontal bars
                val byPrayer = statsVm.optJSONArray("byPrayer")
                if (byPrayer != null && byPrayer.length() > 0) {
                    item {
                        SurfaceCard {
                            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                SectionKicker(text = if (isEn) "BY PRAYER" else "PER SHALAT")
                                for (i in 0 until byPrayer.length()) {
                                    val bp = byPrayer.optJSONObject(i) ?: continue
                                    val j = bp.optInt("j", 0)
                                    val a = bp.optInt("a", 0)
                                    val l = bp.optInt("l", 0)
                                    val tot = bp.optInt("elapsedTotal", 0).coerceAtLeast(1)
                                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                            Text(bp.optString("name"), color = palette.textPrimary, fontFamily = fonts.sans, fontWeight = FontWeight.Bold, fontSize = 12.sp)
                                            Text(bp.optString("numsText"), color = palette.textSecondary, fontFamily = fonts.mono, fontSize = 10.sp)
                                        }
                                        Row(
                                            modifier = Modifier
                                                .fillMaxWidth()
                                                .height(10.dp)
                                                .clip(RoundedCornerShape(999.dp))
                                                .background(palette.bgSubtle)
                                                .border(1.dp, palette.borderHairline, RoundedCornerShape(999.dp))
                                        ) {
                                            if (j > 0) Box(Modifier.fillMaxHeight().weight(j.toFloat() / tot).background(palette.accent))
                                            if (a > 0) Box(Modifier.fillMaxHeight().weight(a.toFloat() / tot).background(palette.ibadahOnTime))
                                            if (l > 0) Box(Modifier.fillMaxHeight().weight(l.toFloat() / tot).background(palette.borderStrong))
                                            val rem = (tot - j - a - l).coerceAtLeast(0)
                                            if (rem > 0) Box(Modifier.fillMaxHeight().weight(rem.toFloat() / tot).background(palette.ibadahUnrecorded))
                                        }
                                    }
                                }
                            }
                        }
                    }
                }

                // Sunnah summary cards with 12m dot trend
                val sunnahStats = statsVm.optJSONArray("sunnahStats")
                if (sunnahStats != null && sunnahStats.length() > 0) {
                    item {
                        SurfaceCard {
                            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                SectionKicker(text = "SUNNAH")
                                for (i in 0 until sunnahStats.length()) {
                                    val s = sunnahStats.optJSONObject(i) ?: continue
                                    Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                            Text(s.optString("title"), color = palette.textPrimary, fontFamily = fonts.sans, fontWeight = FontWeight.Bold, fontSize = 12.sp, modifier = Modifier.weight(1f))
                                            Text(s.optString("ratioText"), color = palette.accentText, fontFamily = fonts.mono, fontWeight = FontWeight.Bold, fontSize = 11.sp)
                                        }
                                        val mSeries = s.optJSONArray("monthlySeries")
                                        if (mSeries != null && mSeries.length() > 0) {
                                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                                Text("12M", color = palette.textMuted, fontFamily = fonts.mono, fontSize = 9.sp)
                                                Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                                    for (mi in 0 until mSeries.length()) {
                                                        val mp = mSeries.optJSONObject(mi) ?: continue
                                                        val done = mp.optInt("doneCount", 0)
                                                        val target = mp.optInt("targetTotal", 0)
                                                        val ratio = if (target > 0) done.toFloat() / target.toFloat() else -1f
                                                        val dotCol = when {
                                                            ratio < 0f -> palette.bgSubtle
                                                            ratio == 0f -> Color.Transparent
                                                            ratio >= 0.7f -> palette.accent
                                                            ratio >= 0.35f -> palette.ibadahOnTime
                                                            else -> palette.borderStrong
                                                        }
                                                        Box(
                                                            modifier = Modifier
                                                                .size(9.dp)
                                                                .clip(CircleShape)
                                                                .background(dotCol)
                                                                .then(
                                                                    if (ratio <= 0f) Modifier.border(1.dp, palette.borderMid, CircleShape) else Modifier
                                                                )
                                                        )
                                                    }
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun QualityPill(
    label: String,
    code: String,
    selected: Boolean,
    enabled: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    val palette = Rutinitas.colors
    val bg = when {
        !selected -> palette.bgSurface
        code == "j" -> palette.accent
        code == "a" -> palette.ibadahOnTime
        else -> palette.ibadahEndTime
    }
    val fg = when {
        !enabled -> palette.disabledText
        !selected -> palette.textSecondary
        code == "j" -> palette.accentInk
        else -> Color.White
    }
    val lip = when {
        !selected -> palette.neutralShadow3d
        code == "j" -> palette.accentShadow3d
        code == "a" -> palette.ibadahOnTimeShadow
        else -> palette.ibadahEndTimeShadow
    }
    TactileLabelButton(
        text = label,
        onClick = onClick,
        enabled = enabled,
        isPrimary = selected,
        backgroundColor = bg,
        contentColor = fg,
        lipColor = lip,
        fontSize = 10.sp,
        minHeight = 36.dp,
        lipHeight = 2.dp,
        cornerRadius = 9.dp,
        modifier = modifier
    )
}
