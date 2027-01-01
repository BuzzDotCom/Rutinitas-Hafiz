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
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import org.json.JSONArray
import org.json.JSONObject

@Composable
fun HifzScreen(
    controller: CoreUiController,
    modifier: Modifier = Modifier
) {
    val palette = Rutinitas.colors
    val fonts = Rutinitas.fonts
    val isEn = controller.isEn
    val vm = controller.hifzVm

    var sabaqExpanded by remember { mutableStateOf(false) }
    var manzilExpanded by remember { mutableStateOf(false) }
    var showPriorJuzDialog by remember { mutableStateOf(false) }
    var pendingJuzSwitch by remember { mutableStateOf<Int?>(null) }

    val hifzEnabled = vm?.optBoolean("hifzEnabled", false) == true
    val controls = vm?.optJSONObject("controls")
    val corpus = vm?.optJSONObject("corpus")
    val manzil = vm?.optJSONObject("manzil")
    val activeListTab = controller.activeHifzListTab

    LaunchedEffect(hifzEnabled) {
        if (!hifzEnabled) {
            manzilExpanded = false
        }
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
            // Header
            item {
                Text(
                    text = if (isEn) "Memorization" else "Hafalan",
                    color = palette.textPrimary,
                    fontFamily = fonts.sans,
                    fontWeight = FontWeight.Bold,
                    fontSize = 20.sp
                )
            }

            // 0. Mode Program Harian — exact full-width 3D TactileToggleButton
            item {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    SectionKicker(text = if (isEn) "DAILY PROGRAM MODE" else "MODE PROGRAM HARIAN")
                    TactileToggleButton(
                        text = vm?.optString("modeToggleLabel", if (hifzEnabled) "MODE HAFALAN" else "MODE BACAAN") ?: "MODE",
                        checked = hifzEnabled,
                        onClick = {
                            val nextOn = !hifzEnabled
                            controller.dispatchType(
                                "TOGGLE_HIFZ_MODE",
                                toastMessage = if (isEn) {
                                    if (nextOn) "HIFZ MODE ENABLED" else "READING MODE ENABLED"
                                } else {
                                    if (nextOn) "MODE HAFALAN AKTIF" else "MODE BACAAN AKTIF"
                                }
                            )
                        },
                        modifier = Modifier.fillMaxWidth()
                    )
                }
            }

            // 1. Daftar Hafalan (Sabqi & Manzil) + Siklus Manzil — hidden in Reading Mode (!hifzEnabled)
            if (corpus != null && hifzEnabled) {
                item {
                    Column(verticalArrangement = Arrangement.spacedBy(7.dp)) {
                        SectionKicker(text = if (isEn) "MEMORIZATION LIST" else "DAFTAR HAFALAN")
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            TactileLabelButton(
                                text = if (isEn) "SABQI LIST" else "DAFTAR SABQI",
                                onClick = {
                                    controller.activeHifzListTab = "sabqi"
                                    controller.refreshHifz()
                                },
                                isPrimary = activeListTab == "sabqi",
                                fontSize = 11.sp,
                                minHeight = 40.dp,
                                modifier = Modifier.weight(1f)
                            )
                            TactileLabelButton(
                                text = if (isEn) "MANZIL LIST" else "DAFTAR MANZIL",
                                onClick = {
                                    controller.activeHifzListTab = "manzil"
                                    controller.refreshHifz()
                                },
                                isPrimary = activeListTab == "manzil",
                                fontSize = 11.sp,
                                minHeight = 40.dp,
                                modifier = Modifier.weight(1f)
                            )
                        }

                        // Exact .hv-table-box + .hv-row card rendering using REAL view-models.js keys!
                        val list = if (activeListTab == "manzil") corpus.optJSONArray("manzilList") else corpus.optJSONArray("sabqiList")
                        val listRows = remember(list) {
                            val out = mutableListOf<JSONObject>()
                            if (list != null) {
                                for (i in 0 until list.length()) {
                                    list.optJSONObject(i)?.let { out.add(it) }
                                }
                            }
                            out
                        }
                        val listBoxShape = RoundedCornerShape(12.dp)
                        val innerSpanShape = RoundedCornerShape(8.dp)
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .heightIn(max = 230.dp)
                                .clip(listBoxShape)
                                .background(palette.bgSubtle)
                                .border(BorderStroke(1.dp, palette.borderHairline), listBoxShape)
                                .consumeUnconsumedVerticalScroll()
                        ) {
                            if (listRows.isEmpty()) {
                                Text(
                                    text = corpus.optString("emptyText", ""),
                                    color = palette.textMuted,
                                    fontFamily = fonts.sans,
                                    fontSize = 12.sp,
                                    lineHeight = 17.sp,
                                    modifier = Modifier.padding(13.dp)
                                )
                            } else {
                                LazyColumn(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .heightIn(max = 230.dp),
                                    contentPadding = PaddingValues(9.dp),
                                    verticalArrangement = Arrangement.spacedBy(8.dp)
                                ) {
                                    itemsIndexed(
                                        items = listRows,
                                        key = { idx, row -> "${activeListTab}_${idx}_${row.optString("headerLeft", "")}" }
                                    ) { _, row ->
                                        val isToday = row.optBoolean("isToday", false) || row.optBoolean("isLatest", false)
                                        val headerLeft = row.optString("headerLeft", "")
                                        val headerRight = row.optString("headerRight", "")
                                        val sabqiText = row.optString("text", "")
                                        val spansArr = row.optJSONArray("spans")

                                        Column(
                                            modifier = Modifier
                                                .fillMaxWidth()
                                                .clip(listBoxShape)
                                                .background(if (isToday) palette.accentSoft else palette.bgSurface, listBoxShape)
                                                .border(
                                                    BorderStroke(
                                                        if (isToday) 1.5.dp else 1.dp,
                                                        if (isToday) palette.accent else palette.borderMid
                                                    ),
                                                    listBoxShape
                                                )
                                                .padding(horizontal = 12.dp, vertical = 10.dp)
                                        ) {
                                            Row(
                                                modifier = Modifier
                                                    .fillMaxWidth()
                                                    .padding(bottom = 6.dp),
                                                horizontalArrangement = Arrangement.SpaceBetween,
                                                verticalAlignment = Alignment.CenterVertically
                                            ) {
                                                Text(
                                                    text = headerLeft,
                                                    color = if (isToday) palette.accentText else palette.textPrimary,
                                                    fontFamily = fonts.mono,
                                                    fontWeight = FontWeight.Bold,
                                                    fontSize = 11.sp,
                                                    modifier = Modifier.weight(1f)
                                                )
                                                if (headerRight.isNotBlank()) {
                                                    Spacer(Modifier.width(8.dp))
                                                    Text(
                                                        text = headerRight,
                                                        color = palette.textSecondary,
                                                        fontFamily = fonts.mono,
                                                        fontWeight = FontWeight.SemiBold,
                                                        fontSize = 10.sp
                                                    )
                                                }
                                            }
                                            Box(
                                                Modifier
                                                    .fillMaxWidth()
                                                    .height(1.dp)
                                                    .background(if (isToday) palette.accentBorder else palette.borderHairline)
                                            )
                                            Spacer(Modifier.height(6.dp))
                                            if (spansArr != null && spansArr.length() > 0) {
                                                Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                                                    for (si in 0 until spansArr.length()) {
                                                        val sp = spansArr.optJSONObject(si) ?: continue
                                                        Column(
                                                            modifier = Modifier
                                                                .fillMaxWidth()
                                                                .clip(innerSpanShape)
                                                                .background(palette.bgPure)
                                                                .border(
                                                                    BorderStroke(1.dp, if (isToday) palette.accentBorder else palette.borderHairline),
                                                                    innerSpanShape
                                                                )
                                                                .padding(horizontal = 9.dp, vertical = 6.dp)
                                                        ) {
                                                            Text(
                                                                text = sp.optString("pagesText", ""),
                                                                color = palette.textPrimary,
                                                                fontFamily = fonts.mono,
                                                                fontWeight = FontWeight.SemiBold,
                                                                fontSize = 11.sp
                                                            )
                                                            val ay = sp.optString("ayahText", "")
                                                            if (ay.isNotBlank()) {
                                                                Text(
                                                                    text = ay,
                                                                    color = if (isToday) palette.textPrimary else palette.textSecondary,
                                                                    fontFamily = fonts.sans,
                                                                    fontSize = 11.sp
                                                                )
                                                            }
                                                        }
                                                    }
                                                }
                                            } else if (sabqiText.isNotBlank()) {
                                                Column(
                                                    modifier = Modifier
                                                        .fillMaxWidth()
                                                        .clip(innerSpanShape)
                                                        .background(palette.bgPure)
                                                        .border(
                                                            BorderStroke(1.dp, if (isToday) palette.accentBorder else palette.borderHairline),
                                                            innerSpanShape
                                                        )
                                                        .padding(horizontal = 9.dp, vertical = 6.dp)
                                                ) {
                                                    Text(
                                                        text = sabqiText,
                                                        color = palette.textSecondary,
                                                        fontFamily = fonts.sans,
                                                        fontWeight = FontWeight.Medium,
                                                        fontSize = 12.sp
                                                    )
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }

                        val hint = corpus.optString("hint", "")
                        if (hint.isNotBlank()) {
                            Text(
                                text = hint,
                                color = palette.textMuted,
                                fontFamily = fonts.sans,
                                fontSize = 11.sp,
                                lineHeight = 16.sp
                            )
                        }

                        // Siklus Manzil Hari Ke- (exact .day-stepper: - [input] / max +)
                        if (activeListTab == "manzil" && manzil != null) {
                            Spacer(Modifier.height(6.dp))
                            SectionKicker(text = if (isEn) "MANZIL CYCLE DAY" else "SIKLUS MANZIL HARI KE-")
                            val cycleDay = manzil.optInt("cycleDay", 1)
                            val cycleMax = manzil.optInt("cycleMax", 1).coerceAtLeast(1)
                            val cycleMaxText = manzil.optString("cycleMaxText", "/ $cycleMax")
                            var cycleInput by remember(cycleDay) { mutableStateOf(cycleDay.toString()) }
                            SurfaceCard(
                                cornerRadius = 12.dp,
                                contentPadding = PaddingValues(7.dp)
                            ) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.SpaceBetween
                                ) {
                                    TactileLabelButton(
                                        text = "−",
                                        onClick = {
                                            if (cycleMax <= 1) {
                                                controller.showToast(
                                                    if (isEn) "1-DAY MANZIL CYCLE" else "SIKLUS MANZIL 1 HARI"
                                                )
                                            } else {
                                                val nextDay = if (cycleDay <= 1) cycleMax else cycleDay - 1
                                                controller.dispatch(
                                                    JSONObject().put("type", "SET_MANZIL_CURSOR").put("mode", "shift").put("delta", -1),
                                                    toastMessage = if (isEn) "MANZIL DAY $nextDay/$cycleMax" else "MANZIL HARI $nextDay/$cycleMax"
                                                )
                                            }
                                        },
                                        isPrimary = false,
                                        backgroundColor = palette.bgSubtle,
                                        fontSize = 18.sp,
                                        minHeight = 40.dp,
                                        lipHeight = 2.dp,
                                        cornerRadius = 8.dp,
                                        modifier = Modifier.size(42.dp)
                                    )
                                    Row(
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                                    ) {
                                        RutinitasTextInput(
                                            value = cycleInput,
                                            onValueChange = { raw ->
                                                val clean = raw.filter { it.isDigit() }.take(4)
                                                cycleInput = clean
                                                clean.toIntOrNull()?.let { n ->
                                                    if (n in 1..cycleMax) {
                                                        controller.dispatch(
                                                            JSONObject()
                                                                .put("type", "SET_MANZIL_CURSOR")
                                                                .put("mode", "direct_day")
                                                                .put("day", n),
                                                            toastMessage = if (isEn) "MANZIL DAY $n SET" else "MANZIL HARI $n DIATUR"
                                                        )
                                                    } else {
                                                        controller.showToast(
                                                            if (isEn) "Enter day 1–$cycleMax" else "Masukkan hari 1–$cycleMax"
                                                        )
                                                    }
                                                }
                                            },
                                            mono = true,
                                            textAlign = androidx.compose.ui.text.style.TextAlign.Center,
                                            keyboardType = androidx.compose.ui.text.input.KeyboardType.Number,
                                            modifier = Modifier.width(72.dp)
                                        )
                                        Text(
                                            text = cycleMaxText,
                                            color = palette.textMuted,
                                            fontFamily = fonts.mono,
                                            fontSize = 13.sp
                                        )
                                    }
                                    TactileLabelButton(
                                        text = "+",
                                        onClick = {
                                            if (cycleMax <= 1) {
                                                controller.showToast(
                                                    if (isEn) "1-DAY MANZIL CYCLE" else "SIKLUS MANZIL 1 HARI"
                                                )
                                            } else {
                                                val nextDay = if (cycleDay >= cycleMax) 1 else cycleDay + 1
                                                controller.dispatch(
                                                    JSONObject().put("type", "SET_MANZIL_CURSOR").put("mode", "shift").put("delta", 1),
                                                    toastMessage = if (isEn) "MANZIL DAY $nextDay/$cycleMax" else "MANZIL HARI $nextDay/$cycleMax"
                                                )
                                            }
                                        },
                                        isPrimary = false,
                                        backgroundColor = palette.bgSubtle,
                                        fontSize = 18.sp,
                                        minHeight = 40.dp,
                                        lipHeight = 2.dp,
                                        cornerRadius = 8.dp,
                                        modifier = Modifier.size(42.dp)
                                    )
                                }
                            }
                        }
                    }
                }
            }

            // 2. Hafalan Baru (Sabaq) / Target Bacaan — Collapsible Accordion (exact controls + UPDATE_SABAQ wiring!)
            if (vm != null && controls != null) {
                item {
                    SurfaceCard(cornerRadius = 14.dp, contentPadding = PaddingValues(0.dp)) {
                        Column {
                            TactileSurfaceTap(
                                onClick = { sabaqExpanded = !sabaqExpanded },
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
                                            text = vm.optString("sabaqTitle", if (isEn) "Reading Target" else "Target Bacaan"),
                                            color = if (sabaqExpanded) palette.accentText else palette.textPrimary,
                                            fontFamily = fonts.sans,
                                            fontWeight = FontWeight.Bold,
                                            fontSize = 15.sp
                                        )
                                        Text(
                                            text = vm.optString("sabaqSummary", ""),
                                            color = palette.textMuted,
                                            fontFamily = fonts.mono,
                                            fontSize = 11.sp,
                                            maxLines = 2,
                                            overflow = TextOverflow.Ellipsis
                                        )
                                    }
                                    NavIcon(
                                        kind = if (sabaqExpanded) "chevron_up" else "chevron_down",
                                        tint = if (sabaqExpanded) palette.accentText else palette.textMuted,
                                        modifier = Modifier.size(18.dp)
                                    )
                                }
                            }
                            AnimatedVisibility(visible = sabaqExpanded) {
                                val mode = controls.optString("mode", "half_page")
                                val modeOptions = listOf(
                                    "quarter_page" to (if (isEn) "1/4 Page per Day" else "1/4 Halaman per Hari"),
                                    "half_page" to (if (isEn) "1/2 Page per Day" else "1/2 Halaman per Hari"),
                                    "one_page" to (if (isEn) "1 Page per Day" else "1 Halaman per Hari"),
                                    "multi_page" to (if (isEn) "Multi-Page (N Pages)" else "Beberapa Halaman (N Halaman)"),
                                    "ayah" to (if (isEn) "Ayah Target (N Ayahs)" else "Target Ayat (N Ayat)")
                                )
                                val modeLabel = modeOptions.firstOrNull { it.first == mode }?.second ?: modeOptions[1].second

                                val curTargetJuz = controls.optInt("targetJuz", 0)
                                val juzOptions = remember(isEn) {
                                    listOf("0" to (if (isEn) "Full Mushaf (1–604)" else "Seluruh mushaf")) +
                                        (1..30).map { it.toString() to "Juz $it" }
                                }
                                val juzLabel = juzOptions.firstOrNull { it.first == curTargetJuz.toString() }?.second ?: juzOptions[0].second

                                val curPage = controls.optInt("currentPage", 1)
                                val subSlot = controls.optInt("subSlot", 0)
                                val ppd = controls.optInt("pagesPerDay", 2)
                                val startPage = controls.optInt("startPage", 1)
                                val endPage = controls.optInt("endPage", 604)

                                fun dispatchSabaq(
                                    patch: JSONObject,
                                    rebuild: Boolean = true,
                                    toast: String? = null
                                ) {
                                    val msg = toast ?: if (hifzEnabled) {
                                        if (isEn) "SABAQ UPDATED" else "SABAQ DIPERBARUI"
                                    } else {
                                        if (isEn) "READING UPDATED" else "BACAAN DIPERBARUI"
                                    }
                                    controller.dispatch(
                                        JSONObject()
                                            .put("type", "UPDATE_SABAQ")
                                            .put("patch", patch)
                                            .put("rebuildSabqi", rebuild),
                                        toastMessage = msg
                                    )
                                }

                                Column(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .border(BorderStroke(0.5.dp, palette.borderHairline))
                                        .padding(14.dp),
                                    verticalArrangement = Arrangement.spacedBy(10.dp)
                                ) {
                                    // Target per day dropdown (ALL 5 modes!)
                                    Text(
                                        text = if (isEn) "Target per day" else "Target per hari",
                                        color = palette.textSecondary,
                                        fontFamily = fonts.sans,
                                        fontSize = 12.sp
                                    )
                                    TactileDropdownPicker(
                                        selectedLabel = modeLabel,
                                        options = modeOptions,
                                        onSelect = { nextMode ->
                                            dispatchSabaq(JSONObject().put("sabaqMode", nextMode))
                                        },
                                        modifier = Modifier.fillMaxWidth()
                                    )

                                    // Scope / Target Juz dropdown
                                    Text(
                                        text = vm.optString("sabaqScopeLabel", if (isEn) "Reading scope" else "Cakupan bacaan"),
                                        color = palette.textSecondary,
                                        fontFamily = fonts.sans,
                                        fontSize = 12.sp
                                    )
                                    TactileDropdownPicker(
                                        selectedLabel = juzLabel,
                                        options = juzOptions,
                                        onSelect = { picked ->
                                            val j = picked.toIntOrNull() ?: 0
                                            if (j != curTargetJuz) {
                                                pendingJuzSwitch = j
                                            }
                                        },
                                        modifier = Modifier.fillMaxWidth()
                                    )

                                    if (mode != "ayah") {
                                        // Start / End page range
                                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                            NumericCompactField(
                                                label = if (isEn) "Start page" else "Mulai halaman",
                                                value = startPage,
                                                min = 1,
                                                max = 604,
                                                onCommit = { v ->
                                                    val clampedEnd = endPage.coerceAtLeast(v)
                                                    val msg = if (v > endPage) {
                                                        if (isEn) "PAGE RANGE ADJUSTED ($v–$clampedEnd)" else "RENTANG DISESUAIKAN ($v–$clampedEnd)"
                                                    } else null
                                                    dispatchSabaq(
                                                        JSONObject().put(
                                                            "targetRange",
                                                            JSONObject()
                                                                .put("kind", "page")
                                                                .put("targetJuz", 0)
                                                                .put("startPage", v)
                                                                .put("endPage", clampedEnd)
                                                        ),
                                                        toast = msg
                                                    )
                                                },
                                                onInvalid = {
                                                    controller.showToast(
                                                        if (isEn) "Page must be 1–604" else "Halaman harus 1–604"
                                                    )
                                                },
                                                modifier = Modifier.weight(1f)
                                            )
                                            NumericCompactField(
                                                label = if (isEn) "End page" else "Sampai halaman",
                                                value = endPage,
                                                min = 1,
                                                max = 604,
                                                onCommit = { v ->
                                                    val clampedStart = startPage.coerceAtMost(v)
                                                    val msg = if (v < startPage) {
                                                        if (isEn) "PAGE RANGE ADJUSTED ($clampedStart–$v)" else "RENTANG DISESUAIKAN ($clampedStart–$v)"
                                                    } else null
                                                    dispatchSabaq(
                                                        JSONObject().put(
                                                            "targetRange",
                                                            JSONObject()
                                                                .put("kind", "page")
                                                                .put("targetJuz", 0)
                                                                .put("startPage", clampedStart)
                                                                .put("endPage", v)
                                                        ),
                                                        toast = msg
                                                    )
                                                },
                                                onInvalid = {
                                                    controller.showToast(
                                                        if (isEn) "Page must be 1–604" else "Halaman harus 1–604"
                                                    )
                                                },
                                                modifier = Modifier.weight(1f)
                                            )
                                        }

                                        // Current page numeric text input (matches index.html #inpSabaqPage!)
                                        NumericRowInput(
                                            label = if (isEn) "Current Page" else "Halaman Saat Ini",
                                            value = curPage,
                                            min = startPage,
                                            max = endPage,
                                            onCommit = { v ->
                                                dispatchSabaq(
                                                    JSONObject().put(
                                                        "jumpFrontier",
                                                        JSONObject().put("currentPage", v).put("subSlot", subSlot)
                                                    ),
                                                    toast = if (hifzEnabled) {
                                                        if (isEn) "SABAQ PAGE $v SET" else "HALAMAN SABAQ $v DIATUR"
                                                    } else {
                                                        if (isEn) "READING PAGE $v SET" else "HALAMAN BACAAN $v DIATUR"
                                                    }
                                                )
                                            },
                                            onInvalid = {
                                                controller.showToast(
                                                    if (isEn) "Page must be $startPage–$endPage" else "Halaman harus $startPage–$endPage"
                                                )
                                            }
                                        )

                                        // Half-page ATAS/BAWAH buttons
                                        if (mode == "half_page") {
                                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                                TactileLabelButton(
                                                    text = if (isEn) "TOP HALF" else "ATAS",
                                                    onClick = {
                                                        dispatchSabaq(
                                                            JSONObject().put(
                                                                "jumpFrontier",
                                                                JSONObject().put("currentPage", curPage).put("subSlot", 0)
                                                            )
                                                        )
                                                    },
                                                    isPrimary = subSlot == 0,
                                                    fontSize = 11.sp,
                                                    minHeight = 38.dp,
                                                    modifier = Modifier.weight(1f)
                                                )
                                                TactileLabelButton(
                                                    text = if (isEn) "BOTTOM HALF" else "BAWAH",
                                                    onClick = {
                                                        dispatchSabaq(
                                                            JSONObject().put(
                                                                "jumpFrontier",
                                                                JSONObject().put("currentPage", curPage).put("subSlot", 1)
                                                            )
                                                        )
                                                    },
                                                    isPrimary = subSlot == 1,
                                                    fontSize = 11.sp,
                                                    minHeight = 38.dp,
                                                    modifier = Modifier.weight(1f)
                                                )
                                            }
                                        }

                                        // Quarter-page 4-slot dropdown
                                        if (mode == "quarter_page") {
                                            val qArr = controls.optJSONArray("quarterSlotOptions")
                                            val qOpts = remember(qArr) {
                                                val out = mutableListOf<Pair<String, String>>()
                                                if (qArr != null && qArr.length() > 0) {
                                                    for (i in 0 until qArr.length()) {
                                                        val o = qArr.optJSONObject(i) ?: continue
                                                        out.add(o.optInt("value", i).toString() to o.optString("label", "Slot ${i + 1}"))
                                                    }
                                                } else {
                                                    out.addAll(
                                                        listOf(
                                                            "0" to "Baris 1–4",
                                                            "1" to "Baris 5–8",
                                                            "2" to "Baris 9–12",
                                                            "3" to "Baris 13–15"
                                                        )
                                                    )
                                                }
                                                out
                                            }
                                            val qLabel = qOpts.firstOrNull { it.first == subSlot.toString() }?.second ?: qOpts[0].second
                                            TactileDropdownPicker(
                                                selectedLabel = qLabel,
                                                options = qOpts,
                                                onSelect = { slotStr ->
                                                    dispatchSabaq(
                                                        JSONObject().put(
                                                            "jumpFrontier",
                                                            JSONObject().put("currentPage", curPage).put("subSlot", slotStr.toIntOrNull() ?: 0)
                                                        )
                                                    )
                                                },
                                                modifier = Modifier.fillMaxWidth()
                                            )
                                        }

                                        // Multi-page numeric input
                                        if (mode == "multi_page") {
                                            NumericRowInput(
                                                label = if (isEn) "Pages per Day" else "Halaman per Hari",
                                                value = ppd,
                                                min = 1,
                                                max = 20,
                                                onCommit = { v -> dispatchSabaq(JSONObject().put("pagesPerDay", v)) }
                                            )
                                        }
                                    } else {
                                        // Full Ayah target controls
                                        val surahsArr = controls.optJSONArray("surahs")
                                        val surahOpts = remember(surahsArr) {
                                            val out = mutableListOf<Pair<String, String>>()
                                            if (surahsArr != null) {
                                                for (i in 0 until surahsArr.length()) {
                                                    val su = surahsArr.optJSONObject(i) ?: continue
                                                    val num = su.optInt("number", i + 1)
                                                    out.add(num.toString() to "$num. ${su.optString("name", "")}")
                                                }
                                            }
                                            out
                                        }
                                        val curSurah = controls.optInt("surahNum", 1)
                                        val startAyah = controls.optInt("startAyah", 1)
                                        val startMax = controls.optInt("startSurahMaxAyah", 7).coerceAtLeast(1)
                                        val endSurah = controls.optInt("endSurah", curSurah)
                                        val endAyah = controls.optInt("endAyah", 7)
                                        val endMax = controls.optInt("endSurahMaxAyah", 7).coerceAtLeast(1)
                                        val apd = controls.optInt("ayahsPerDay", 10)

                                        if (surahOpts.isNotEmpty()) {
                                            Text(if (isEn) "Current Surah" else "Surah Saat Ini", color = palette.textSecondary, fontFamily = fonts.sans, fontSize = 12.sp)
                                            TactileDropdownPicker(
                                                selectedLabel = surahOpts.firstOrNull { it.first == curSurah.toString() }?.second ?: "$curSurah",
                                                options = surahOpts,
                                                onSelect = { numStr ->
                                                    val sNum = numStr.toIntOrNull() ?: 1
                                                    dispatchSabaq(
                                                        JSONObject().put(
                                                            "jumpFrontier",
                                                            JSONObject().put("surahNum", sNum).put("startAyah", 1)
                                                        )
                                                    )
                                                },
                                                modifier = Modifier.fillMaxWidth()
                                            )
                                        }
                                        NumericRowInput(
                                            label = if (isEn) "Start Ayah" else "Ayat Mulai",
                                            value = startAyah,
                                            min = 1,
                                            max = startMax,
                                            onCommit = { v ->
                                                dispatchSabaq(JSONObject().put("jumpFrontier", JSONObject().put("surahNum", curSurah).put("startAyah", v)))
                                            },
                                            onInvalid = {
                                                controller.showToast(
                                                    if (isEn) "Ayah must be 1–$startMax" else "Ayat harus 1–$startMax"
                                                )
                                            }
                                        )
                                        NumericRowInput(
                                            label = if (isEn) "End Ayah" else "Ayat Akhir Target",
                                            value = endAyah,
                                            min = 1,
                                            max = endMax,
                                            onCommit = { v ->
                                                dispatchSabaq(
                                                    JSONObject().put(
                                                        "targetRange",
                                                        JSONObject().put("kind", "ayah").put("startSurah", curSurah).put("startAyah", startAyah).put("endSurah", endSurah).put("endAyah", v)
                                                    )
                                                )
                                            },
                                            onInvalid = {
                                                controller.showToast(
                                                    if (isEn) "Ayah must be 1–$endMax" else "Ayat harus 1–$endMax"
                                                )
                                            }
                                        )
                                        NumericRowInput(
                                            label = if (isEn) "Ayahs per Day" else "Jumlah Ayat per Hari",
                                            value = apd,
                                            min = 1,
                                            max = 150,
                                            onCommit = { v -> dispatchSabaq(JSONObject().put("ayahsPerDay", v)) },
                                            onInvalid = {
                                                controller.showToast(
                                                    if (isEn) "Ayahs/day must be 1–150" else "Ayat/hari harus 1–150"
                                                )
                                            }
                                        )
                                    }

                                    // Freeze & Sunday Sabaq — Hifz mode only (matches settings-drawer.js)
                                    if (hifzEnabled) {
                                        val frozen = controls.optBoolean("sabaqFrozen", false)
                                        TactileToggleButton(
                                            text = controls.optString("sabaqFreezeLabel", ""),
                                            checked = !frozen,
                                            enabled = !controls.optBoolean("sabaqFreezeLocked", false),
                                            onClick = {
                                                controller.dispatchType(
                                                    "TOGGLE_FREEZE",
                                                    toastMessage = if (isEn) {
                                                        if (!frozen) "SABAQ PAUSED" else "SABAQ RESUMED"
                                                    } else {
                                                        if (!frozen) "SABAQ DIHENTIKAN" else "SABAQ DILANJUTKAN"
                                                    }
                                                )
                                            },
                                            modifier = Modifier.fillMaxWidth()
                                        )
                                        val freezeHint = controls.optString("sabaqFreezeHint", "")
                                        if (freezeHint.isNotBlank()) {
                                            Text(
                                                text = freezeHint,
                                                color = palette.textMuted,
                                                fontFamily = fonts.sans,
                                                fontSize = 11.sp
                                            )
                                        }

                                        val sundayOn = controls.optBoolean("sundayNewSabaq", false)
                                        TactileToggleButton(
                                            text = controls.optString("sundayLabel", ""),
                                            checked = sundayOn,
                                            enabled = true,
                                            onClick = {
                                                dispatchSabaq(
                                                    JSONObject().put("sundayNewSabaq", !sundayOn),
                                                    rebuild = false,
                                                    toast = if (isEn) {
                                                        if (!sundayOn) "SUNDAY SABAQ ON" else "SUNDAY SABAQ OFF"
                                                    } else {
                                                        if (!sundayOn) "SABAQ BARU AHAD AKTIF" else "SABAQ BARU AHAD NONAKTIF"
                                                    }
                                                )
                                            },
                                            modifier = Modifier.fillMaxWidth()
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }

            // 3. Hafalan Lama (Manzil) — Hifz mode only (matches settings-drawer.js)
            if (vm != null && manzil != null && hifzEnabled) {
                item {
                    SurfaceCard(cornerRadius = 14.dp, contentPadding = PaddingValues(0.dp)) {
                        Column {
                            TactileSurfaceTap(
                                onClick = { manzilExpanded = !manzilExpanded },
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
                                            text = if (isEn) "Old Memorization (Manzil)" else "Hafalan Lama (Manzil)",
                                            color = if (manzilExpanded) palette.accentText else palette.textPrimary,
                                            fontFamily = fonts.sans,
                                            fontWeight = FontWeight.Bold,
                                            fontSize = 15.sp
                                        )
                                        Text(
                                            text = vm.optString("manzilSummary", ""),
                                            color = palette.textMuted,
                                            fontFamily = fonts.mono,
                                            fontSize = 11.sp,
                                            maxLines = 2,
                                            overflow = TextOverflow.Ellipsis
                                        )
                                    }
                                    NavIcon(
                                        kind = if (manzilExpanded) "chevron_up" else "chevron_down",
                                        tint = if (manzilExpanded) palette.accentText else palette.textMuted,
                                        modifier = Modifier.size(18.dp)
                                    )
                                }
                            }
                            AnimatedVisibility(visible = manzilExpanded) {
                                Column(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .border(BorderStroke(0.5.dp, palette.borderHairline))
                                        .padding(14.dp),
                                    verticalArrangement = Arrangement.spacedBy(10.dp)
                                ) {
                                    // Auto phase status badges
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween
                                    ) {
                                        Text(
                                            text = vm.optString("phaseBadge", ""),
                                            color = palette.accentText,
                                            fontFamily = fonts.mono,
                                            fontWeight = FontWeight.Bold,
                                            fontSize = 10.sp
                                        )
                                        Text(
                                            text = vm.optString("phaseProgressText", ""),
                                            color = palette.textSecondary,
                                            fontFamily = fonts.mono,
                                            fontWeight = FontWeight.Bold,
                                            fontSize = 10.sp
                                        )
                                    }
                                    Text(
                                        text = vm.optString("phaseDescHint", ""),
                                        color = palette.textMuted,
                                        fontFamily = fonts.sans,
                                        fontSize = 11.sp,
                                        lineHeight = 16.sp
                                    )

                                    // Prior Juz selector trigger
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.SpaceBetween
                                    ) {
                                        Text(
                                            text = if (isEn) "Previously Memorized Juz" else "Juz Hafalan Lama",
                                            color = palette.textPrimary,
                                            fontFamily = fonts.sans,
                                            fontSize = 12.sp,
                                            modifier = Modifier.weight(1f)
                                        )
                                        Spacer(Modifier.width(8.dp))
                                        TactileLabelButton(
                                            text = manzil.optString("priorJuzSummary", if (isEn) "None" else "Belum dipilih"),
                                            onClick = { showPriorJuzDialog = true },
                                            isPrimary = false,
                                            fontSize = 11.sp,
                                            minHeight = 36.dp,
                                            lipHeight = 2.dp,
                                            cornerRadius = 9.dp
                                        )
                                    }

                                    val phase = vm.optString("phase", "low")
                                    if (phase == "high") {
                                        val hvMagOn = manzil.optBoolean("hvMaghribEnabled", false)
                                        val hvPace = manzil.optInt("hvPace", 1)
                                        TactileToggleButton(
                                            text = if (isEn) "MAGHRIB MANZIL SESSION" else "SESI MANZIL MAGHRIB",
                                            subtitle = manzil.optString("hvSlotHint", ""),
                                            checked = hvMagOn,
                                            enabled = true,
                                            onClick = {
                                                if (hvPace == 2 && hvMagOn) {
                                                    controller.showToast(
                                                        if (isEn) "2 JUZ/DAY REQUIRES MAGHRIB MANZIL" else "2 JUZ/HARI MEWAJIBKAN MANZIL MAGHRIB"
                                                    )
                                                } else {
                                                    controller.dispatch(
                                                        JSONObject().put("type", "UPDATE_MANZIL_SETTINGS").put("op", "toggle_hv_maghrib"),
                                                        toastMessage = if (isEn) {
                                                            if (!hvMagOn) "MAGHRIB MANZIL ON" else "MAGHRIB MANZIL OFF"
                                                        } else {
                                                            if (!hvMagOn) "MANZIL MAGHRIB AKTIF" else "MANZIL MAGHRIB NONAKTIF"
                                                        }
                                                    )
                                                }
                                            },
                                            modifier = Modifier.fillMaxWidth()
                                        )
                                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                            listOf(1, 2).forEach { p ->
                                                TactileLabelButton(
                                                    text = if (isEn) "$p JUZ/DAY" else "$p JUZ/HARI",
                                                    onClick = {
                                                        controller.dispatch(
                                                            JSONObject().put("type", "UPDATE_MANZIL_SETTINGS")
                                                                .put("op", "set_hv_pace")
                                                                .put("pace", p),
                                                            toastMessage = if (isEn) "MANZIL PACE: $p JUZ/DAY" else "TARGET MANZIL: $p JUZ/HARI"
                                                        )
                                                    },
                                                    isPrimary = hvPace == p,
                                                    fontSize = 11.sp,
                                                    minHeight = 38.dp,
                                                    modifier = Modifier.weight(1f)
                                                )
                                            }
                                        }
                                    } else {
                                        val lvMagOn = manzil.optBoolean("lvMaghribEnabled", false)
                                        val lvPace = manzil.optInt("lvPace", 10)
                                        TactileToggleButton(
                                            text = if (isEn) "MAGHRIB MANZIL SESSION" else "SESI MANZIL MAGHRIB",
                                            subtitle = manzil.optString("lvSlotHint", ""),
                                            checked = lvMagOn,
                                            onClick = {
                                                controller.dispatch(
                                                    JSONObject().put("type", "UPDATE_MANZIL_SETTINGS").put("op", "toggle_lv_maghrib"),
                                                    toastMessage = if (isEn) {
                                                        if (!lvMagOn) "MAGHRIB MANZIL ON" else "MAGHRIB MANZIL OFF"
                                                    } else {
                                                        if (!lvMagOn) "MANZIL MAGHRIB AKTIF" else "MANZIL MAGHRIB NONAKTIF"
                                                    }
                                                )
                                            },
                                            modifier = Modifier.fillMaxWidth()
                                        )
                                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                            listOf(10, 20).forEach { p ->
                                                TactileLabelButton(
                                                    text = if (isEn) "$p PAGES/DAY" else "$p HALAMAN/HARI",
                                                    onClick = {
                                                        controller.dispatch(
                                                            JSONObject().put("type", "UPDATE_MANZIL_SETTINGS")
                                                                .put("op", "set_lv_pace")
                                                                .put("pace", p),
                                                            toastMessage = if (isEn) "MANZIL PACE: $p PAGES/DAY" else "TARGET MANZIL: $p HALAMAN/HARI"
                                                        )
                                                    },
                                                    enabled = p == 10 || lvMagOn,
                                                    isPrimary = lvPace == p,
                                                    fontSize = 10.sp,
                                                    minHeight = 38.dp,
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
        }
    }

    // Prior Juz 1–30 Multi-Select Dialog
    if (showPriorJuzDialog && manzil != null) {
        PriorJuzDialog(
            isEn = isEn,
            initialSelected = remember(manzil) {
                val arr = manzil.optJSONArray("priorJuzList")
                val set = mutableSetOf<Int>()
                if (arr != null) {
                    for (i in 0 until arr.length()) {
                        set.add(arr.optInt(i))
                    }
                }
                set
            },
            onDismiss = { showPriorJuzDialog = false },
            onSave = { selected ->
                controller.dispatch(
                    JSONObject()
                        .put("type", "UPDATE_PRIOR_JUZ")
                        .put("priorJuzList", JSONArray(selected.sorted())),
                    toastMessage = if (isEn) "PREVIOUSLY MEMORIZED JUZ SAVED" else "JUZ HAFALAN LAMA TERSIMPAN"
                )
                showPriorJuzDialog = false
            }
        )
    }

    // Juz-Switch Confirmation Dialog
    val targetSwitch = pendingJuzSwitch
    if (targetSwitch != null) {
        Dialog(
            onDismissRequest = { pendingJuzSwitch = null },
            properties = DialogProperties(usePlatformDefaultWidth = false)
        ) {
            ModalTransitionContainer(
                scrimColor = palette.scrim,
                contentAlignment = Alignment.Center,
                onScrimClick = { pendingJuzSwitch = null }
            ) {
                SurfaceCard(
                    modifier = Modifier
                        .padding(20.dp)
                        .widthIn(max = 380.dp)
                        .selectiveShadow(elevation = 16.dp, shape = RoundedCornerShape(16.dp), palette = palette)
                ) {
                    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    val label = if (targetSwitch == 0) (if (isEn) "Full Mushaf" else "Seluruh Mushaf") else "Juz $targetSwitch"
                    Text(
                        text = if (isEn) "Switch Target to $label?" else "Pindah Target ke $label?",
                        color = palette.textPrimary,
                        fontFamily = fonts.sans,
                        fontWeight = FontWeight.Bold,
                        fontSize = 16.sp
                    )
                    Text(
                        text = if (isEn) "Your active frontier will adjust to match $label." else "Titik target aktif akan berpindah menyesuaikan $label.",
                        color = palette.textSecondary,
                        fontFamily = fonts.sans,
                        fontSize = 13.sp
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        TactileLabelButton(
                            text = if (isEn) "CANCEL" else "BATAL",
                            onClick = { pendingJuzSwitch = null },
                            isPrimary = false,
                            modifier = Modifier.weight(1f)
                        )
                        TactileLabelButton(
                            text = if (isEn) "CONFIRM" else "YA, PINDAH",
                            onClick = {
                                val tr = if (targetSwitch == 0) {
                                    JSONObject().put("kind", "page").put("targetJuz", 0).put("startPage", 1).put("endPage", 604)
                                } else {
                                    JSONObject().put("kind", "juz").put("targetJuz", targetSwitch)
                                }
                                controller.dispatch(
                                    JSONObject()
                                        .put("type", "UPDATE_SABAQ")
                                        .put("patch", JSONObject().put("targetRange", tr))
                                        .put("rebuildSabqi", true),
                                    toastMessage = if (targetSwitch == 0) {
                                        if (isEn) "FULL MUSHAF TARGET SELECTED" else "TARGET SELURUH MUSHAF DIPILIH"
                                    } else {
                                        if (isEn) "JUZ $targetSwitch TARGET SELECTED" else "TARGET JUZ $targetSwitch DIPILIH"
                                    }
                                )
                                pendingJuzSwitch = null
                            },
                            isPrimary = true,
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
internal fun NumericRowInput(
    label: String,
    value: Int,
    min: Int,
    max: Int,
    enabled: Boolean = true,
    onInvalid: (() -> Unit)? = null,
    onCommit: (Int) -> Unit
) {
    val palette = Rutinitas.colors
    var text by remember(value) { mutableStateOf(value.toString()) }
    Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Text(
            text = label,
            color = if (enabled) palette.textPrimary else palette.disabledText,
            fontFamily = Rutinitas.fonts.sans,
            fontSize = 12.sp,
            modifier = Modifier.weight(1f).padding(end = 10.dp)
        )
        RutinitasTextInput(
            value = text,
            onValueChange = { raw ->
                val cleaned = raw.filter { it.isDigit() }.take(4)
                text = cleaned
                cleaned.toIntOrNull()?.let { n ->
                    if (n in min..max) onCommit(n) else onInvalid?.invoke()
                }
            },
            enabled = enabled,
            mono = true,
            textAlign = androidx.compose.ui.text.style.TextAlign.Center,
            keyboardType = androidx.compose.ui.text.input.KeyboardType.Number,
            modifier = Modifier.width(78.dp)
        )
    }
}

@Composable
private fun NumericCompactField(
    label: String,
    value: Int,
    min: Int,
    max: Int,
    onInvalid: (() -> Unit)? = null,
    onCommit: (Int) -> Unit,
    modifier: Modifier = Modifier
) {
    val palette = Rutinitas.colors
    var text by remember(value) { mutableStateOf(value.toString()) }
    Row(
        modifier = modifier,
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Text(
            text = label,
            color = palette.textSecondary,
            fontFamily = Rutinitas.fonts.sans,
            fontSize = 11.sp,
            modifier = Modifier.weight(1f).padding(end = 6.dp)
        )
        RutinitasTextInput(
            value = text,
            onValueChange = { raw ->
                val cleaned = raw.filter { it.isDigit() }.take(3)
                text = cleaned
                cleaned.toIntOrNull()?.let { n ->
                    if (n in min..max) onCommit(n) else onInvalid?.invoke()
                }
            },
            mono = true,
            textAlign = androidx.compose.ui.text.style.TextAlign.Center,
            keyboardType = androidx.compose.ui.text.input.KeyboardType.Number,
            modifier = Modifier.width(64.dp)
        )
    }
}

@Composable
internal fun StepperControlRow(
    label: String,
    valueText: String,
    onMinus: () -> Unit,
    onPlus: () -> Unit,
    canMinus: Boolean = true,
    canPlus: Boolean = true
) {
    val palette = Rutinitas.colors
    val fonts = Rutinitas.fonts
    Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = if (label.isBlank()) Arrangement.Center else Arrangement.SpaceBetween
    ) {
        if (label.isNotBlank()) {
            Text(
                text = label,
                color = palette.textPrimary,
                fontFamily = fonts.sans,
                fontWeight = FontWeight.Medium,
                fontSize = 13.sp,
                modifier = Modifier.weight(1f)
            )
        }
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            TactileLabelButton(
                text = "−",
                onClick = onMinus,
                enabled = canMinus,
                isPrimary = false,
                fontSize = 17.sp,
                minHeight = 36.dp,
                lipHeight = 2.dp,
                cornerRadius = 9.dp,
                modifier = Modifier.width(42.dp)
            )
            Text(
                text = valueText,
                color = palette.textPrimary,
                fontFamily = fonts.mono,
                fontWeight = FontWeight.Bold,
                fontSize = 14.sp
            )
            TactileLabelButton(
                text = "+",
                onClick = onPlus,
                enabled = canPlus,
                isPrimary = false,
                fontSize = 17.sp,
                minHeight = 36.dp,
                lipHeight = 2.dp,
                cornerRadius = 9.dp,
                modifier = Modifier.width(42.dp)
            )
        }
    }
}

@Composable
private fun PriorJuzDialog(
    isEn: Boolean,
    initialSelected: Set<Int>,
    onDismiss: () -> Unit,
    onSave: (Set<Int>) -> Unit
) {
    val palette = Rutinitas.colors
    val fonts = Rutinitas.fonts
    var selected by remember { mutableStateOf(initialSelected) }

    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false)
    ) {
        ModalTransitionContainer(
            scrimColor = palette.scrim,
            contentAlignment = Alignment.Center,
            onScrimClick = onDismiss
        ) {
            SurfaceCard(
                modifier = Modifier
                    .padding(16.dp)
                    .widthIn(max = 420.dp)
                    .selectiveShadow(elevation = 16.dp, shape = RoundedCornerShape(16.dp), palette = palette),
                contentPadding = PaddingValues(0.dp)
            ) {
                Column {
                    ModalHeaderBar(
                        title = if (isEn) "Previously Memorized Juz" else "Juz Hafalan Lama",
                        subtitle = "${selected.size} / 30",
                        onClose = onDismiss
                    )
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        TactileLabelButton(
                            text = if (isEn) "SELECT ALL" else "PILIH SEMUA",
                            onClick = { selected = (1..30).toSet() },
                            isPrimary = false,
                            fontSize = 10.sp,
                            minHeight = 32.dp,
                            modifier = Modifier.weight(1f)
                        )
                        TactileLabelButton(
                            text = if (isEn) "CLEAR ALL" else "HAPUS SEMUA",
                            onClick = { selected = emptySet() },
                            isPrimary = false,
                            fontSize = 10.sp,
                            minHeight = 32.dp,
                            modifier = Modifier.weight(1f)
                        )
                    }
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .heightIn(max = 360.dp)
                            .verticalScroll(rememberScrollState())
                            .padding(horizontal = 16.dp, vertical = 8.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        for (row in 0 until 6) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                for (col in 0 until 5) {
                                    val j = row * 5 + col + 1
                                    val isSel = selected.contains(j)
                                    TactileLabelButton(
                                        text = j.toString(),
                                        onClick = {
                                            selected = if (isSel) selected - j else selected + j
                                        },
                                        isPrimary = isSel,
                                        fontSize = 12.sp,
                                        minHeight = 38.dp,
                                        lipHeight = 2.dp,
                                        cornerRadius = 9.dp,
                                        modifier = Modifier.weight(1f)
                                    )
                                }
                            }
                        }
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(16.dp),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        TactileLabelButton(
                            text = if (isEn) "CANCEL" else "BATAL",
                            onClick = onDismiss,
                            isPrimary = false,
                            modifier = Modifier.weight(1f)
                        )
                        TactileLabelButton(
                            text = if (isEn) "SAVE" else "SIMPAN",
                            onClick = { onSave(selected) },
                            isPrimary = true,
                            modifier = Modifier.weight(1f)
                        )
                    }
                }
            }
        }
    }
}
