package com.rutinitas.hafiz.ui.compose

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.layout
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.zIndex
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.roundToInt

private val DAY_FULL_ID = listOf("Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu")
private val DAY_FULL_EN = listOf("Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday")
private val DAY_SHORT_ID = listOf("MIN", "SEN", "SEL", "RAB", "KAM", "JUM", "SAB")
private val DAY_SHORT_EN = listOf("SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT")
internal val TIME_24H_REGEX = Regex("^([01]\\d|2[0-3]):[0-5]\\d$")
private val DASHED_BORDER_PATH_EFFECT = PathEffect.dashPathEffect(floatArrayOf(12f, 8f), 0f)

@Composable
fun ScheduleScreen(
    controller: CoreUiController,
    modifier: Modifier = Modifier
) {
    val palette = Rutinitas.colors
    val fonts = Rutinitas.fonts
    val isEn = controller.isEn
    val vm = controller.scheduleVm
    val listState = rememberLazyListState()
    val scope = rememberCoroutineScope()
    var confirmDeleteId by remember { mutableStateOf<String?>(null) }
    var highlightedBlockId by remember { mutableStateOf<String?>(null) }
    var highlightSeq by remember { mutableIntStateOf(0) }
    var pendingScrollBlockId by remember { mutableStateOf<String?>(null) }

    val cards = remember(vm) {
        val out = mutableListOf<JSONObject>()
        val arr = vm?.optJSONArray("cards")
        if (arr != null) {
            for (i in 0 until arr.length()) {
                arr.optJSONObject(i)?.let { out.add(it) }
            }
        }
        out
    }
    val cardKeys = remember(cards) {
        val seen = HashMap<String, Int>(cards.size)
        cards.map { item ->
            val base = "${item.optString("kind", "b")}_${item.optString("blockId", "b")}"
            val count = (seen[base] ?: 0) + 1
            seen[base] = count
            if (count == 1) base else "${base}__$count"
        }
    }

    val profile = vm?.optJSONObject("profile")
    val conflicts = vm?.optJSONObject("conflicts")
    val filters = vm?.optJSONArray("filters")
    val headerItemCount =
        2 +
        (if (vm != null) 1 else 0) +
        (if (filters != null) 1 else 0) +
        (if (conflicts != null && conflicts.optBoolean("visible", false)) 1 else 0)

    LaunchedEffect(highlightSeq) {
        if (highlightSeq == 0) return@LaunchedEffect
        delay(2000L)
        highlightedBlockId = null
    }

    LaunchedEffect(controller.selectedScheduleDay) {
        highlightedBlockId = null
        pendingScrollBlockId = null
    }

    LaunchedEffect(cards, pendingScrollBlockId) {
        val targetId = pendingScrollBlockId ?: return@LaunchedEffect
        val matchIdx = cards.indexOfFirst { it.optString("blockId", "") == targetId }
        if (matchIdx >= 0) {
            pendingScrollBlockId = null
            highlightedBlockId = targetId
            highlightSeq += 1
            listState.animateScrollToItem(headerItemCount + matchIdx)
        }
    }

    val onSelectTimelineBlock: (String) -> Unit = { blockId ->
        if (blockId.isNotBlank()) {
            val matchIdx = cards.indexOfFirst { it.optString("blockId", "") == blockId }
            if (matchIdx >= 0) {
                highlightedBlockId = blockId
                highlightSeq += 1
                scope.launch {
                    listState.animateScrollToItem(headerItemCount + matchIdx)
                }
            } else if (controller.selectedScheduleFilter != "all") {
                pendingScrollBlockId = blockId
                controller.selectedScheduleFilter = "all"
                controller.refreshSchedule()
            }
        }
    }

    val dayOptions = remember(isEn) {
        (if (isEn) DAY_FULL_EN else DAY_FULL_ID).mapIndexed { i, name -> i.toString() to name }
    }

    Box(
        modifier = modifier
            .fillMaxSize()
            .padding(horizontal = 16.dp),
        contentAlignment = Alignment.TopCenter
    ) {
        LazyColumn(
            state = listState,
            modifier = Modifier
                .widthIn(max = 480.dp)
                .fillMaxSize(),
            contentPadding = PaddingValues(top = 12.dp, bottom = 96.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            // Header
            item {
                Text(
                    text = if (isEn) "Daily Schedule" else "Jadwal Harian",
                    color = palette.textPrimary,
                    fontFamily = fonts.sans,
                    fontWeight = FontWeight.Bold,
                    fontSize = 20.sp
                )
            }

            // Day custom select + "+ Tambah Aktivitas" inline (matches index.html #selUnifiedDay + #openUnifiedBlockEditorBtn!)
            item {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    TactileDropdownPicker(
                        selectedLabel = dayOptions.getOrNull(controller.selectedScheduleDay)?.second ?: dayOptions[0].second,
                        options = dayOptions,
                        title = if (isEn) "Select Schedule Day" else "Pilih Hari Jadwal",
                        onSelect = { dowStr ->
                            controller.selectedScheduleDay = dowStr.toIntOrNull() ?: 0
                            controller.refreshSchedule()
                        },
                        modifier = Modifier.width(156.dp)
                    )
                    Spacer(Modifier.width(8.dp))
                    TactileLabelButton(
                        text = if (isEn) "+ Add Activity" else "+ Tambah Aktivitas",
                        onClick = {
                            controller.editingRoutineId = null
                            controller.showAddActivityModal = true
                        },
                        isPrimary = true,
                        fontSize = 11.sp,
                        minHeight = 40.dp,
                        lipHeight = 2.dp,
                        cornerRadius = 8.dp
                    )
                }
            }

            // Exact 2/3-Lane 24h Timeline Card (.day-block-viz)
            if (vm != null) {
                item {
                    Timeline24hCard(
                        vm = vm,
                        highlightedBlockId = highlightedBlockId,
                        onSelectBlock = onSelectTimelineBlock
                    )
                }
            }

            // Sunken Filter Pills (.sched-filter-row)
            if (filters != null) {
                item {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(2.dp))
                            .background(palette.logWell)
                            .border(BorderStroke(1.dp, palette.borderMid), RoundedCornerShape(2.dp))
                            .horizontalScroll(rememberScrollState())
                            .padding(horizontal = 6.dp, vertical = 6.dp),
                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        for (i in 0 until filters.length()) {
                            val f = filters.optJSONObject(i) ?: continue
                            if (!f.optBoolean("visible", true)) continue
                            val id = f.optString("id", "all")
                            val label = f.optString("label", id)
                            val selected = f.optBoolean("selected", false)
                            TactileLabelButton(
                                text = label,
                                onClick = {
                                    controller.selectedScheduleFilter = id
                                    controller.refreshSchedule()
                                },
                                isPrimary = selected,
                                fontFamily = fonts.sans,
                                fontSize = 11.sp,
                                minHeight = 34.dp,
                                lipHeight = 2.dp,
                                cornerRadius = 5.dp
                            )
                        }
                    }
                }
            }

            // Conflict box (matches .conflict-box)
            if (conflicts != null && conflicts.optBoolean("visible", false)) {
                item {
                    SurfaceCard(
                        backgroundColor = palette.accentSoft,
                        borderColor = palette.accentBorder,
                        cornerRadius = 12.dp,
                        contentPadding = PaddingValues(horizontal = 13.dp, vertical = 10.dp)
                    ) {
                        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text(
                                text = conflicts.optString("summaryLine", ""),
                                color = palette.accentText,
                                fontFamily = fonts.mono,
                                fontWeight = FontWeight.Bold,
                                fontSize = 11.sp
                            )
                            val reasons = conflicts.optJSONArray("reasons")
                            if (reasons != null) {
                                for (i in 0 until reasons.length()) {
                                    Text(
                                        text = "• ${reasons.optString(i)}",
                                        color = palette.accentText,
                                        fontFamily = fonts.mono,
                                        fontSize = 10.sp
                                    )
                                }
                            }
                        }
                    }
                }
            }

            val todayStr = vm?.optString("todayStr", "") ?: ""
            // Activity cards matching .timeline-row & .routine-cat-pills & .routine-time-grid (.rt-pill)
            itemsIndexed(
                cards,
                key = { idx, _ -> cardKeys[idx] }
            ) { _, card ->
                val cardBlockId = card.optString("blockId", "")
                val isHighlighted = highlightedBlockId != null && cardBlockId == highlightedBlockId
                ScheduleCardHighlightWrap(isHighlighted = isHighlighted) {
                    ScheduleActivityCard(
                        card = card,
                        isEn = isEn,
                        onToggle = { id ->
                            val wasEnabled = card.optBoolean("enabled", true)
                            controller.dispatch(
                                JSONObject().put("type", "TOGGLE_ROUTINE").put("id", id),
                                toastMessage = if (isEn) {
                                    if (!wasEnabled) "ACTIVITY ENABLED" else "ACTIVITY DISABLED"
                                } else {
                                    if (!wasEnabled) "AKTIVITAS DIAKTIFKAN" else "AKTIVITAS DINONAKTIFKAN"
                                }
                            )
                        },
                        onEdit = { id ->
                            controller.editingRoutineId = id
                            controller.showAddActivityModal = true
                        },
                        onDelete = { id -> confirmDeleteId = id },
                        onOpenHifz = { controller.selectTab(NavTab.HIFZ) {} },
                        onSetPrayerQuality = { prayerKey, quality ->
                            if (todayStr.isNotBlank()) {
                                controller.dispatch(
                                    JSONObject()
                                        .put("type", "SET_PRAYER_QUALITY")
                                        .put("dateStr", todayStr)
                                        .put("prayerKey", prayerKey)
                                        .put("quality", quality)
                                )
                            }
                        },
                        onStepRawatib = { delta ->
                            if (todayStr.isNotBlank()) {
                                controller.dispatch(
                                    JSONObject()
                                        .put("type", "STEP_RAWATIB_LOG")
                                        .put("dateStr", todayStr)
                                        .put("delta", delta)
                                )
                            }
                        },
                        onToggleSunnah = { sunnahId ->
                            if (todayStr.isNotBlank()) {
                                controller.dispatch(
                                    JSONObject()
                                        .put("type", "TOGGLE_SUNNAH_LOG")
                                        .put("dateStr", todayStr)
                                        .put("sunnahId", sunnahId)
                                )
                            }
                        }
                    )
                }
            }

            // Profil Jadwal Aktivitas BELOW the list as a Custom Select Dropdown (matches index.html lines 301-317!)
            if (profile != null) {
                item {
                    Spacer(Modifier.height(4.dp))
                    Box(Modifier.fillMaxWidth().height(1.dp).background(palette.borderHairline))
                    Spacer(Modifier.height(8.dp))
                    val optionsArr = profile.optJSONArray("options")
                    val profOpts = remember(optionsArr) {
                        val out = mutableListOf<Pair<String, String>>()
                        if (optionsArr != null) {
                            for (i in 0 until optionsArr.length()) {
                                val opt = optionsArr.optJSONObject(i) ?: continue
                                out.add(opt.optString("id", "profile_1") to opt.optString("name", "Profil ${i + 1}"))
                            }
                        }
                        out
                    }
                    val activeId = profile.optString("activeId", "profile_1")
                    val activeLabel = profOpts.firstOrNull { it.first == activeId }?.second ?: profile.optString("displayName", "Profil 1")
                    Column(verticalArrangement = Arrangement.spacedBy(7.dp)) {
                        Text(
                            text = if (isEn) "Activity Schedule Profile" else "Profil Jadwal Aktivitas",
                            color = palette.textPrimary,
                            fontFamily = fonts.sans,
                            fontWeight = FontWeight.SemiBold,
                            fontSize = 13.sp
                        )
                        SurfaceCard(cornerRadius = 12.dp, contentPadding = PaddingValues(13.dp)) {
                            Column(verticalArrangement = Arrangement.spacedBy(9.dp)) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.SpaceBetween
                                ) {
                                    Text(
                                        text = if (isEn) "Active Preset" else "Preset Aktif",
                                        color = palette.textSecondary,
                                        fontFamily = fonts.sans,
                                        fontSize = 12.sp
                                    )
                                    TactileDropdownPicker(
                                        selectedLabel = activeLabel,
                                        options = profOpts,
                                        title = if (isEn) "Activity Schedule Profile" else "Profil Jadwal Aktivitas",
                                        onSelect = { pid ->
                                            val pName = profOpts.firstOrNull { it.first == pid }?.second ?: pid
                                            controller.dispatch(
                                                JSONObject().put("type", "SWITCH_PROFILE").put("profileId", pid),
                                                toastMessage = "${if (isEn) "PROFILE" else "PROFIL"}: ${pName.uppercase()}"
                                            )
                                        },
                                        modifier = Modifier.width(160.dp)
                                    )
                                }
                                Text(
                                    text = profile.optString("hint", ""),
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
        }
    }

    if (controller.showAddActivityModal) {
        AddEditRoutineDialog(
            controller = controller,
            editingId = controller.editingRoutineId,
            onDismiss = {
                controller.showAddActivityModal = false
                controller.editingRoutineId = null
            }
        )
    }

    val delId = confirmDeleteId
    if (delId != null) {
        Dialog(
            onDismissRequest = { confirmDeleteId = null },
            properties = DialogProperties(usePlatformDefaultWidth = false)
        ) {
            ModalTransitionContainer(
                scrimColor = palette.scrim,
                contentAlignment = Alignment.Center,
                onScrimClick = { confirmDeleteId = null }
            ) {
                SurfaceCard(
                    modifier = Modifier
                        .padding(20.dp)
                        .widthIn(max = 380.dp)
                        .selectiveShadow(elevation = 16.dp, shape = RoundedCornerShape(16.dp), palette = palette)
                ) {
                    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text(
                        text = if (isEn) "Delete Activity?" else "Hapus Aktivitas?",
                        color = palette.textPrimary,
                        fontFamily = fonts.sans,
                        fontWeight = FontWeight.Bold,
                        fontSize = 16.sp
                    )
                    Text(
                        text = if (isEn) "This activity will be removed from the active profile." else "Aktivitas ini akan dihapus dari profil aktif.",
                        color = palette.textSecondary,
                        fontFamily = fonts.sans,
                        fontSize = 13.sp
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        TactileLabelButton(
                            text = if (isEn) "CANCEL" else "BATAL",
                            onClick = { confirmDeleteId = null },
                            isPrimary = false,
                            modifier = Modifier.weight(1f)
                        )
                        TactileLabelButton(
                            text = if (isEn) "YES, DELETE" else "YA, HAPUS",
                            onClick = {
                                controller.dispatch(
                                    JSONObject().put("type", "DELETE_ROUTINE").put("id", delId),
                                    toastMessage = if (isEn) "ACTIVITY DELETED" else "AKTIVITAS DIHAPUS"
                                )
                                confirmDeleteId = null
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

/**
 * Exact replica of .day-block-viz & .day-block-track from settings.css lines 587–838!
 */
private data class ParsedSleepZone(
    val leftPct: Float,
    val widthPct: Float,
    val isMorning: Boolean
)

private data class ParsedTimelineSeg(
    val id: String,
    val leftPct: Float,
    val widthPct: Float,
    val dimmed: Boolean,
    val isGate: Boolean = false,
    val isMutedDisabled: Boolean = false,
    val isDeferred: Boolean = false,
    val isCustom: Boolean = false,
    val done: Boolean = false
)

private data class ParsedTimelineData(
    val hasThreeLanes: Boolean,
    val dayLabel: String,
    val loadBadge: String,
    val sleepZones: List<ParsedSleepZone>,
    val fastingBand: ParsedTimelineSeg?,
    val topLane: List<ParsedTimelineSeg>,
    val midLane: List<ParsedTimelineSeg>,
    val rawatibPips: List<ParsedTimelineSeg>,
    val bottomLane: List<ParsedTimelineSeg>,
    val nowPinPct: Float,
    val axisLabels: List<String>,
    val loadBreakdownText: String
)

private fun parseTimelineData(vm: JSONObject): ParsedTimelineData {
    val hasThreeLanes = vm.optBoolean("hasThreeLanes", false)
    val sleepZones = buildList {
        val arr = vm.optJSONArray("sleepZones")
        if (arr != null) {
            for (i in 0 until arr.length()) {
                val sz = arr.optJSONObject(i) ?: continue
                add(
                    ParsedSleepZone(
                        leftPct = (sz.optDouble("leftPct", 0.0) / 100.0).toFloat(),
                        widthPct = (sz.optDouble("widthPct", 0.0) / 100.0).toFloat(),
                        isMorning = sz.optString("edge") == "morning"
                    )
                )
            }
        }
    }
    val fastingObj = vm.optJSONObject("fastingBand")
    val fastingBand = fastingObj?.let {
        ParsedTimelineSeg(
            id = it.optString("id", "ibadah_puasa_senin_kamis"),
            leftPct = it.optDouble("leftPct", 0.0).toFloat(),
            widthPct = it.optDouble("widthPct", 0.0).toFloat(),
            dimmed = it.optBoolean("dimmed", false)
        )
    }
    val topLane = buildList {
        val arr = vm.optJSONArray("topLane")
        if (arr != null) {
            for (i in 0 until arr.length()) {
                val b = arr.optJSONObject(i) ?: continue
                add(
                    ParsedTimelineSeg(
                        id = b.optString("id", ""),
                        leftPct = b.optDouble("leftPct", 0.0).toFloat(),
                        widthPct = b.optDouble("widthPct", 0.0).toFloat(),
                        dimmed = b.optBoolean("dimmed", false),
                        isGate = b.optBoolean("isGate", false),
                        isMutedDisabled = b.optBoolean("isMutedDisabled", false),
                        isDeferred = b.optBoolean("isDeferred", false),
                        isCustom = b.optString("layer") == "custom"
                    )
                )
            }
        }
    }
    val midLane = buildList {
        if (hasThreeLanes) {
            val arr = vm.optJSONArray("midLane")
            if (arr != null) {
                for (i in 0 until arr.length()) {
                    val b = arr.optJSONObject(i) ?: continue
                    add(
                        ParsedTimelineSeg(
                            id = b.optString("id", ""),
                            leftPct = b.optDouble("leftPct", 0.0).toFloat(),
                            widthPct = b.optDouble("widthPct", 0.0).toFloat(),
                            dimmed = b.optBoolean("dimmed", false),
                            done = b.optBoolean("done", false)
                        )
                    )
                }
            }
        }
    }
    val rawatibPips = buildList {
        if (hasThreeLanes) {
            val arr = vm.optJSONArray("rawatibPips")
            if (arr != null) {
                for (i in 0 until arr.length()) {
                    val p = arr.optJSONObject(i) ?: continue
                    add(
                        ParsedTimelineSeg(
                            id = "ibadah_rawatib",
                            leftPct = p.optDouble("leftPct", 0.0).toFloat(),
                            widthPct = p.optDouble("widthPct", 0.0).toFloat(),
                            dimmed = p.optBoolean("dimmed", false),
                            done = p.optBoolean("done", false)
                        )
                    )
                }
            }
        }
    }
    val bottomLane = buildList {
        val arr = vm.optJSONArray("bottomLane")
        if (arr != null) {
            for (i in 0 until arr.length()) {
                val b = arr.optJSONObject(i) ?: continue
                add(
                    ParsedTimelineSeg(
                        id = b.optString("id", ""),
                        leftPct = b.optDouble("leftPct", 0.0).toFloat(),
                        widthPct = b.optDouble("widthPct", 0.0).toFloat(),
                        dimmed = b.optBoolean("dimmed", false),
                        isMutedDisabled = b.optBoolean("isMutedDisabled", false),
                        isDeferred = b.optBoolean("isDeferred", false)
                    )
                )
            }
        }
    }
    val axisLabels = buildList {
        val arr = vm.optJSONArray("axisLabels")
        if (arr != null) {
            for (i in 0 until arr.length()) {
                add(arr.optString(i))
            }
        }
    }
    val loadParts = vm.optJSONArray("loadBreakdownParts")
    val loadBreakdownText = if (loadParts != null && loadParts.length() > 0) {
        (0 until loadParts.length()).joinToString(" · ") { loadParts.optString(it) }
    } else {
        ""
    }
    return ParsedTimelineData(
        hasThreeLanes = hasThreeLanes,
        dayLabel = vm.optString("dayLabel", "ACTIVITIES"),
        loadBadge = vm.optString("loadBadge", ""),
        sleepZones = sleepZones,
        fastingBand = fastingBand,
        topLane = topLane,
        midLane = midLane,
        rawatibPips = rawatibPips,
        bottomLane = bottomLane,
        nowPinPct = if (vm.isNull("nowPinLeftPct")) -1f else vm.optDouble("nowPinLeftPct", -1.0).toFloat(),
        axisLabels = axisLabels,
        loadBreakdownText = loadBreakdownText
    )
}

@Composable
private fun Timeline24hCard(
    vm: JSONObject,
    highlightedBlockId: String?,
    onSelectBlock: (String) -> Unit
) {
    val palette = Rutinitas.colors
    val fonts = Rutinitas.fonts
    val data = remember(vm) { parseTimelineData(vm) }
    val hasThreeLanes = data.hasThreeLanes
    val canvasHeight = if (hasThreeLanes) 72.dp else 48.dp
    val trackShape = RoundedCornerShape(2.dp)

    SurfaceCard(cornerRadius = 12.dp, contentPadding = PaddingValues(14.dp)) {
        Column(verticalArrangement = Arrangement.spacedBy(7.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = data.dayLabel,
                    color = palette.textSecondary,
                    fontFamily = fonts.mono,
                    fontWeight = FontWeight.Medium,
                    fontSize = 10.sp,
                    modifier = Modifier.weight(1f),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
                if (data.loadBadge.isNotBlank()) {
                    Spacer(Modifier.width(8.dp))
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(999.dp))
                            .background(palette.accentSoft)
                            .border(BorderStroke(1.dp, palette.accentBorder), RoundedCornerShape(999.dp))
                            .padding(horizontal = 8.dp, vertical = 2.dp)
                    ) {
                        Text(
                            text = data.loadBadge,
                            color = palette.accentText,
                            fontFamily = fonts.sans,
                            fontWeight = FontWeight.SemiBold,
                            fontSize = 10.sp
                        )
                    }
                }
            }

            // Track: base grid Canvas + tactile interactive segment overlays + now-pin Canvas on top
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(canvasHeight)
                    .clip(trackShape)
                    .background(palette.bgSubtle, trackShape)
                    .border(BorderStroke(1.dp, palette.borderHairline), trackShape)
            ) {
                Canvas(modifier = Modifier.fillMaxSize()) {
                    val w = size.width
                    val h = size.height
                    for (sz in data.sleepZones) {
                        val lp = sz.leftPct * w
                        val wp = sz.widthPct * w
                        drawRect(palette.bgHover, Offset(lp, 0f), Size(wp, h))
                        val edgeX = if (sz.isMorning) lp + wp else lp
                        drawLine(palette.borderMid, Offset(edgeX, 0f), Offset(edgeX, h), strokeWidth = 1.dp.toPx())
                    }
                    listOf(0.25f, 0.50f, 0.75f).forEach { frac ->
                        drawLine(palette.borderHairline, Offset(w * frac, 0f), Offset(w * frac, h), strokeWidth = 1.dp.toPx())
                    }
                    if (hasThreeLanes) {
                        drawLine(palette.borderHairline, Offset(0f, h / 3f), Offset(w, h / 3f), strokeWidth = 1.dp.toPx())
                        drawLine(palette.borderHairline, Offset(0f, (h * 2f) / 3f), Offset(w, (h * 2f) / 3f), strokeWidth = 1.dp.toPx())
                    } else {
                        drawLine(palette.borderHairline, Offset(0f, h / 2f), Offset(w, h / 2f), strokeWidth = 1.dp.toPx())
                    }
                }

                // Fasting band (middle lane spanning)
                val fastingBand = data.fastingBand
                if (fastingBand != null) {
                    val alpha = if (fastingBand.dimmed) 0.24f else 1f
                    TimelineSegmentBox(
                        leftPct = fastingBand.leftPct,
                        widthPct = fastingBand.widthPct,
                        laneHitTop = if (hasThreeLanes) 24.dp else 0.dp,
                        laneHitHeight = 24.dp,
                        visualHeight = if (hasThreeLanes) 18.dp else 19.dp,
                        minVisualWidth = 4.dp,
                        minHitWidth = 16.dp,
                        fillColor = (if (palette.isDark) Color(0x33429D76) else Color(0x2943A07C)).copy(alpha = alpha),
                        borderColor = palette.ibadahOnTimeBorder.copy(alpha = alpha),
                        cornerRadius = 0.dp,
                        dashed = true,
                        isHighlighted = highlightedBlockId == fastingBand.id,
                        highlightBorderColor = palette.accent,
                        onClick = { onSelectBlock(fastingBand.id) }
                    )
                }

                // Top lane: hifz / gate / custom-hifz / deferred / disabled
                for (b in data.topLane) {
                    val segId = b.id
                    val alpha = if (b.dimmed) 0.24f else 1f
                    val fill = when {
                        b.isGate -> palette.textPrimary
                        b.isMutedDisabled -> palette.disabledBg
                        b.isDeferred -> palette.accentSoft
                        b.isCustom -> palette.accentSoft
                        else -> palette.accent
                    }.copy(alpha = alpha)
                    val borderCol = when {
                        b.isGate -> palette.accent
                        b.isMutedDisabled -> palette.disabledBorder
                        b.isDeferred -> palette.accent
                        b.isCustom -> palette.accent
                        else -> palette.textPrimary
                    }.copy(alpha = alpha)
                    TimelineSegmentBox(
                        leftPct = b.leftPct,
                        widthPct = b.widthPct,
                        laneHitTop = 0.dp,
                        laneHitHeight = 24.dp,
                        visualHeight = if (hasThreeLanes) 18.dp else 19.dp,
                        minVisualWidth = 4.dp,
                        minHitWidth = 16.dp,
                        fillColor = fill,
                        borderColor = borderCol,
                        cornerRadius = 2.dp,
                        dashed = b.isMutedDisabled || b.isDeferred,
                        isHighlighted = segId.isNotBlank() && highlightedBlockId == segId,
                        highlightBorderColor = if (b.isGate || (!b.isMutedDisabled && !b.isDeferred && !b.isCustom)) palette.textPrimary else palette.accent,
                        onClick = { onSelectBlock(segId) }
                    )
                }

                // Mid lane: ibadah blocks (0dp radius, 1dp textPrimary border)
                if (hasThreeLanes) {
                    for (b in data.midLane) {
                        val segId = b.id
                        val alpha = if (b.dimmed) 0.24f else 1f
                        TimelineSegmentBox(
                            leftPct = b.leftPct,
                            widthPct = b.widthPct,
                            laneHitTop = 24.dp,
                            laneHitHeight = 24.dp,
                            visualHeight = 18.dp,
                            minVisualWidth = 4.dp,
                            minHitWidth = 14.dp,
                            fillColor = (if (b.done) palette.accent else palette.borderStrong).copy(alpha = alpha),
                            borderColor = palette.textPrimary.copy(alpha = alpha),
                            cornerRadius = 0.dp,
                            dashed = false,
                            isHighlighted = segId.isNotBlank() && highlightedBlockId == segId,
                            highlightBorderColor = palette.textPrimary,
                            onClick = { onSelectBlock(segId) }
                        )
                    }

                    // Rawatib 8 pips (0dp radius squares matching .is-rawatib-pip)
                    for (p in data.rawatibPips) {
                        val alpha = if (p.dimmed) 0.24f else 1f
                        TimelineSegmentBox(
                            leftPct = p.leftPct,
                            widthPct = p.widthPct,
                            laneHitTop = 24.dp,
                            laneHitHeight = 24.dp,
                            visualHeight = 18.dp,
                            minVisualWidth = 2.5.dp,
                            minHitWidth = 12.dp,
                            fillColor = (if (p.done) palette.accent else palette.borderStrong).copy(alpha = alpha),
                            borderColor = palette.textPrimary.copy(alpha = alpha),
                            cornerRadius = 0.dp,
                            dashed = false,
                            isHighlighted = highlightedBlockId == "ibadah_rawatib",
                            highlightBorderColor = palette.textPrimary,
                            onClick = { onSelectBlock("ibadah_rawatib") }
                        )
                    }
                }

                // Bottom lane: custom routines (bgSurface fill, 1dp accent border, 2dp radius)
                for (b in data.bottomLane) {
                    val segId = b.id
                    val alpha = if (b.dimmed) 0.24f else 1f
                    val fill = when {
                        b.isMutedDisabled -> palette.disabledBg
                        b.isDeferred -> palette.accentSoft
                        else -> palette.bgSurface
                    }.copy(alpha = alpha)
                    val borderCol = (if (b.isMutedDisabled) palette.disabledBorder else palette.accent).copy(alpha = alpha)
                    TimelineSegmentBox(
                        leftPct = b.leftPct,
                        widthPct = b.widthPct,
                        laneHitTop = if (hasThreeLanes) 48.dp else 24.dp,
                        laneHitHeight = 24.dp,
                        visualHeight = if (hasThreeLanes) 18.dp else 20.dp,
                        minVisualWidth = 4.dp,
                        minHitWidth = 16.dp,
                        fillColor = fill,
                        borderColor = borderCol,
                        cornerRadius = 2.dp,
                        dashed = b.isMutedDisabled || b.isDeferred,
                        isHighlighted = segId.isNotBlank() && highlightedBlockId == segId,
                        highlightBorderColor = palette.accent,
                        onClick = { onSelectBlock(segId) }
                    )
                }

                // Now pin: 2dp textPrimary vertical line (exact .day-block-now-pin)
                if (data.nowPinPct >= 0f) {
                    Canvas(modifier = Modifier.fillMaxSize()) {
                        val nx = (data.nowPinPct / 100f) * size.width
                        drawLine(palette.textPrimary, Offset(nx, 0f), Offset(nx, size.height), strokeWidth = 2.dp.toPx())
                    }
                }
            }

            if (data.axisLabels.isNotEmpty()) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    for (lbl in data.axisLabels) {
                        Text(
                            text = lbl,
                            color = palette.textMuted,
                            fontFamily = fonts.mono,
                            fontSize = 9.sp
                        )
                    }
                }
            }

            if (data.loadBreakdownText.isNotEmpty()) {
                Text(
                    text = data.loadBreakdownText,
                    color = palette.textMuted,
                    fontFamily = fonts.mono,
                    fontSize = 10.sp
                )
            }
        }
    }
}

@Composable
private fun TimelineSegmentBox(
    leftPct: Float,
    widthPct: Float,
    laneHitTop: Dp,
    laneHitHeight: Dp,
    visualHeight: Dp,
    minVisualWidth: Dp,
    minHitWidth: Dp,
    fillColor: Color,
    borderColor: Color,
    cornerRadius: Dp,
    dashed: Boolean,
    isHighlighted: Boolean,
    highlightBorderColor: Color,
    onClick: () -> Unit
) {
    val tapFeedback = LocalTapFeedback.current
    val (pressed, pressMod) = rememberTactilePressState()
    val scale by animateFloatAsState(
        targetValue = if (pressed) 0.88f else if (isHighlighted) 1.05f else 1f,
        animationSpec = tween(if (pressed) 65 else 170, easing = if (pressed) TactilePressEase else TactileReleaseEase),
        label = "tl_seg_scale"
    )
    val shiftY by animateDpAsState(
        targetValue = if (pressed) 1.dp else 0.dp,
        animationSpec = tween(if (pressed) 65 else 170, easing = if (pressed) TactilePressEase else TactileReleaseEase),
        label = "tl_seg_y"
    )
    val shape = RoundedCornerShape(cornerRadius)
    val effBorderColor = if (isHighlighted || pressed) highlightBorderColor else borderColor
    val effBorderWidth = if (isHighlighted || pressed) 1.75.dp else 1.dp

    val visualWidthPxCache = remember { IntArray(1) }

    Box(
        modifier = Modifier
            .zIndex(if (pressed) 3f else if (isHighlighted) 2f else 0f)
            .layout { measurable, constraints ->
                val trackW = constraints.maxWidth.coerceAtLeast(1)
                val minVisPx = minVisualWidth.roundToPx()
                val minHitPx = minHitWidth.roundToPx()
                val rawLeftPx = (leftPct / 100f) * trackW
                val rawW = (widthPct / 100f) * trackW
                val visW = rawW.roundToInt().coerceAtLeast(minVisPx).coerceAtMost(trackW)
                visualWidthPxCache[0] = visW
                val hitW = visW.coerceAtLeast(minHitPx).coerceAtMost(trackW)
                val centerX = rawLeftPx + (visW * 0.5f)
                val hitLeftPx = (centerX - (hitW * 0.5f)).roundToInt().coerceIn(0, (trackW - hitW).coerceAtLeast(0))
                val topPx = laneHitTop.roundToPx()
                val hitHPx = laneHitHeight.roundToPx()
                val placeable = measurable.measure(Constraints.fixed(hitW, hitHPx))
                layout(trackW, constraints.maxHeight) {
                    placeable.place(hitLeftPx, topPx)
                }
            }
            .then(pressMod)
            .clickable(
                interactionSource = remember { MutableInteractionSource() },
                indication = null,
                onClick = {
                    tapFeedback(false)
                    onClick()
                }
            ),
        contentAlignment = Alignment.Center
    ) {
        Box(
            modifier = Modifier
                .layout { measurable, constraints ->
                    val visW = (if (visualWidthPxCache[0] > 0) visualWidthPxCache[0] else constraints.maxWidth)
                        .coerceIn(1, constraints.maxWidth.coerceAtLeast(1))
                    val visH = visualHeight.roundToPx().coerceIn(1, constraints.maxHeight.coerceAtLeast(1))
                    val placeable = measurable.measure(Constraints.fixed(visW, visH))
                    layout(visW, visH) {
                        placeable.place(0, 0)
                    }
                }
                .graphicsLayer {
                    scaleX = scale
                    scaleY = scale
                    translationY = shiftY.toPx()
                }
                .clip(shape)
                .background(fillColor, shape)
                .then(
                    if (dashed && !isHighlighted && !pressed) {
                        Modifier.dashedBorder(width = effBorderWidth, color = effBorderColor, cornerRadius = cornerRadius)
                    } else {
                        Modifier.border(BorderStroke(effBorderWidth, effBorderColor), shape)
                    }
                )
        )
    }
}

@Composable
private fun ScheduleCardHighlightWrap(
    isHighlighted: Boolean,
    cornerRadius: Dp = 16.dp,
    content: @Composable () -> Unit
) {
    val palette = Rutinitas.colors
    val pulseScale = remember { Animatable(1f) }
    LaunchedEffect(isHighlighted) {
        if (isHighlighted) {
            pulseScale.snapTo(0.985f)
            pulseScale.animateTo(1.015f, tween(durationMillis = 120, easing = TactilePressEase))
            pulseScale.animateTo(1f, tween(durationMillis = 220, easing = TactileReleaseEase))
        } else {
            pulseScale.animateTo(1f, tween(durationMillis = 140))
        }
    }
    val glowAlpha by animateFloatAsState(
        targetValue = if (isHighlighted) 1f else 0f,
        animationSpec = tween(
            durationMillis = if (isHighlighted) 160 else 420,
            easing = TactileReleaseEase
        ),
        label = "sched_card_hl_alpha"
    )
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .graphicsLayer {
                scaleX = pulseScale.value
                scaleY = pulseScale.value
            }
    ) {
        content()
        if (glowAlpha > 0.01f) {
            Box(
                modifier = Modifier
                    .matchParentSize()
                    .drawBehind {
                        val rPx = cornerRadius.toPx()
                        val strokePx = 2.dp.toPx()
                        val half = strokePx * 0.5f
                        drawRoundRect(
                            color = palette.accent.copy(alpha = 0.09f * glowAlpha),
                            cornerRadius = CornerRadius(rPx, rPx)
                        )
                        drawRoundRect(
                            color = palette.accent.copy(alpha = 0.92f * glowAlpha),
                            topLeft = Offset(half, half),
                            size = Size(size.width - strokePx, size.height - strokePx),
                            cornerRadius = CornerRadius(rPx, rPx),
                            style = Stroke(width = strokePx)
                        )
                    }
            )
        }
    }
}

/**
 * Exact replica of .timeline-row, .routine-cat-pills (.rcat-pill), .routine-time-grid (.rt-pill),
 * and .is-ibadah-card from schedule-editor.js & settings.css (flat cards with 1.dp borders, no shadow).
 */
@Composable
private fun ScheduleActivityCard(
    card: JSONObject,
    isEn: Boolean,
    onToggle: (String) -> Unit,
    onEdit: (String) -> Unit,
    onDelete: (String) -> Unit,
    onOpenHifz: () -> Unit,
    onSetPrayerQuality: (prayerKey: String, quality: String) -> Unit,
    onStepRawatib: (delta: Int) -> Unit,
    onToggleSunnah: (sunnahId: String) -> Unit
) {
    when (card.optString("kind", "")) {
        "ibadah_prayer" -> {
            IbadahPrayerScheduleCard(card = card, onSetPrayerQuality = onSetPrayerQuality)
            return
        }
        "ibadah_rawatib", "ibadah_sunnah" -> {
            IbadahSunnahScheduleCard(
                card = card,
                onStepRawatib = onStepRawatib,
                onToggleSunnah = onToggleSunnah
            )
            return
        }
    }

    val palette = Rutinitas.colors
    val fonts = Rutinitas.fonts
    val blockId = card.optString("blockId", "")
    val isMuted = card.optBoolean("isMuted", false)
    val isSkipped = card.optBoolean("isSkipped", false)
    val isCompleted = card.optBoolean("isCompleted", false)
    val isGate = card.optBoolean("isGate", false)
    val isDeferred = card.optBoolean("isDeferred", false)
    val exceeds = card.optBoolean("exceedsBedtime", false)
    val classification = card.optJSONObject("classification")
    val planned = card.optJSONObject("planned")
    val rightCompare = card.optJSONObject("rightCompare")
    val canEditHifz = card.optBoolean("canEditHifz", false)
    val canToggle = card.optBoolean("canToggleCustom", false)
    val durationText = card.optString("durationText", "")
    val statusTag = card.optStringOrEmpty("statusTag")

    val cardBg = when {
        isSkipped || isMuted -> palette.disabledBg
        isCompleted -> palette.bgSubtle
        else -> palette.bgSurface
    }
    val cardBorderColor = when {
        isDeferred || exceeds -> palette.accentBorder
        isSkipped || isMuted -> palette.disabledBorder
        else -> palette.borderHairline
    }
    val useDashedCardBorder = isSkipped || isMuted || isDeferred || exceeds
    val cardShape = RoundedCornerShape(16.dp)

    Box(
        modifier = Modifier
            .fillMaxWidth()
            .clip(cardShape)
            .background(cardBg, cardShape)
            .then(
                if (useDashedCardBorder) {
                    Modifier.dashedBorder(width = 1.dp, color = cardBorderColor, cornerRadius = 16.dp)
                } else {
                    Modifier.border(BorderStroke(1.dp, cardBorderColor), cardShape)
                }
            )
            .padding(horizontal = 15.dp, vertical = 14.dp)
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(9.dp)) {
            // 1. Head Row (.routine-card-head): Completion mark + Title on left; Duration + Status pill on right
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.Top,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Row(
                    modifier = Modifier.weight(1f).padding(end = 10.dp),
                    verticalAlignment = Alignment.Top,
                    horizontalArrangement = Arrangement.spacedBy(7.dp)
                ) {
                    if (isCompleted) {
                        Box(
                            modifier = Modifier
                                .padding(top = 1.dp)
                                .size(18.dp)
                                .clip(CircleShape)
                                .background(palette.accentSoft),
                            contentAlignment = Alignment.Center
                        ) {
                            Text(
                                text = "✓",
                                color = palette.accentText,
                                fontFamily = fonts.sans,
                                fontWeight = FontWeight.Bold,
                                fontSize = 11.sp
                            )
                        }
                    }
                    Text(
                        text = card.optString("title", ""),
                        color = when {
                            isMuted || isSkipped -> palette.disabledText
                            isCompleted -> palette.textSecondary
                            else -> palette.textPrimary
                        },
                        fontFamily = fonts.sans,
                        fontWeight = FontWeight.Bold,
                        fontSize = 14.sp,
                        lineHeight = 19.sp,
                        textDecoration = if (isMuted || isSkipped) TextDecoration.LineThrough else TextDecoration.None,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis
                    )
                }

                if (durationText.isNotBlank() || statusTag.isNotBlank()) {
                    Column(
                        horizontalAlignment = Alignment.End,
                        verticalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        if (durationText.isNotBlank()) {
                            Text(
                                text = durationText,
                                color = palette.textMuted,
                                fontFamily = fonts.mono,
                                fontWeight = FontWeight.SemiBold,
                                fontSize = 10.5.sp,
                                maxLines = 1
                            )
                        }
                        if (statusTag.isNotBlank()) {
                            val tagShape = RoundedCornerShape(999.dp)
                            val tagBg = when {
                                isGate -> palette.bgSubtle
                                isDeferred || exceeds -> palette.accentSoft
                                else -> palette.disabledBg
                            }
                            val tagBorder = when {
                                isGate -> Color.Transparent
                                isDeferred || exceeds -> palette.accentBorder
                                else -> palette.disabledBorder
                            }
                            val tagFg = when {
                                isGate -> palette.textSecondary
                                isDeferred || exceeds -> palette.accentText
                                else -> palette.disabledText
                            }
                            Box(
                                modifier = Modifier
                                    .clip(tagShape)
                                    .background(tagBg, tagShape)
                                    .then(
                                        if (tagBorder != Color.Transparent) {
                                            Modifier.border(BorderStroke(1.dp, tagBorder), tagShape)
                                        } else Modifier
                                    )
                                    .padding(horizontal = 8.dp, vertical = 2.dp)
                            ) {
                                Text(
                                    text = statusTag,
                                    color = tagFg,
                                    fontFamily = fonts.sans,
                                    fontWeight = FontWeight.SemiBold,
                                    fontSize = 10.sp,
                                    maxLines = 1
                                )
                            }
                        }
                    }
                }
            }

            // 2. Descriptive Pills (.routine-cat-pills / .rcat-pill)
            if (classification != null) {
                val scheduleType = classification.optStringOrEmpty("scheduleType")
                val scheduleTypeKey = classification.optString("scheduleTypeKey", "fixed")
                val conflictPolicyLabel = classification.optStringOrEmpty("conflictPolicyLabel")
                val policyKey = classification.optString("policyKey", "shift")
                val flexibilityLabel = classification.optStringOrEmpty("flexibilityLabel")
                val timerModeLabel = classification.optStringOrEmpty("timerModeLabel")
                val isCommute = classification.optBoolean("isCommute", false)

                FlowRow(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(5.dp),
                    verticalArrangement = Arrangement.spacedBy(5.dp)
                ) {
                    if (scheduleType.isNotBlank()) {
                        val (bg, borderCol, fg, dashed) = when (scheduleTypeKey) {
                            "prayer" -> QuadPillStyle(palette.accentSoft, palette.accentBorder, palette.accentText, false)
                            "after_block" -> QuadPillStyle(palette.bgPure, palette.borderStrong, palette.textPrimary, true)
                            else -> QuadPillStyle(palette.bgSubtle, palette.borderMid, palette.textPrimary, false)
                        }
                        RoutineDescriptorPill(
                            text = scheduleType,
                            backgroundColor = bg,
                            borderColor = borderCol,
                            textColor = fg,
                            dashed = dashed
                        )
                    }
                    if (conflictPolicyLabel.isNotBlank()) {
                        val (bg, borderCol, fg, dashed) = when (policyKey) {
                            "strict" -> QuadPillStyle(palette.bgSubtle, palette.borderMid, palette.textPrimary, false)
                            "skip_if_busy" -> QuadPillStyle(palette.bgSubtle, palette.borderHairline, palette.textMuted, true)
                            else -> QuadPillStyle(palette.bgSubtle, palette.borderHairline, palette.textSecondary, false)
                        }
                        RoutineDescriptorPill(
                            text = conflictPolicyLabel,
                            backgroundColor = bg,
                            borderColor = borderCol,
                            textColor = fg,
                            dashed = dashed
                        )
                    }
                    if (flexibilityLabel.isNotBlank()) {
                        RoutineDescriptorPill(
                            text = flexibilityLabel,
                            backgroundColor = palette.bgSubtle,
                            borderColor = palette.borderHairline,
                            textColor = palette.textSecondary,
                            dashed = false
                        )
                    }
                    if (timerModeLabel.isNotBlank()) {
                        RoutineDescriptorPill(
                            text = timerModeLabel,
                            backgroundColor = palette.bgSubtle,
                            borderColor = palette.borderHairline,
                            textColor = palette.textSecondary,
                            dashed = false
                        )
                    }
                    if (isCommute) {
                        RoutineDescriptorPill(
                            text = if (isEn) "Commute" else "Perjalanan",
                            backgroundColor = palette.bgSubtle,
                            borderColor = palette.borderHairline,
                            textColor = palette.textSecondary,
                            dashed = false
                        )
                    }
                }
            }

            // 3. Two Time Comparison Containers (.routine-time-grid / .rt-pill):
            //    Left = JADWAL RENCANA (planned), Right = WAKTU BERGESER / GESER / STATUS (rightCompare)
            if (planned != null) {
                val plannedTimeText = "${planned.optString("startText", "")}–${planned.optString("endText", "")}"
                val plannedSub = planned.optString("subNote", "")
                val plannedBg = if (isCompleted || isSkipped || isMuted) palette.bgSurface else palette.bgSubtle

                if (rightCompare == null) {
                    ScheduleTimeContainer(
                        kicker = planned.optString("kicker", if (isEn) "SCHEDULE" else "JADWAL"),
                        valueText = plannedTimeText,
                        subText = plannedSub,
                        backgroundColor = plannedBg,
                        borderColor = palette.borderMid,
                        borderWidth = 1.dp,
                        dashedBorder = false,
                        kickerColor = palette.textMuted,
                        valueColor = palette.textPrimary,
                        valueFontFamily = fonts.mono,
                        subColor = palette.textSecondary,
                        subFontFamily = fonts.sans,
                        modifier = Modifier.fillMaxWidth()
                    )
                } else {
                    val rcSkipped = rightCompare.optBoolean("isSkipped", false)
                    val rcMuted = rightCompare.optBoolean("isMuted", false)
                    val rcDeferred = rightCompare.optBoolean("isDeferred", false)
                    val rcStatusOnly = rcSkipped || rcMuted

                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(IntrinsicSize.Max),
                        horizontalArrangement = Arrangement.spacedBy(7.dp)
                    ) {
                        ScheduleTimeContainer(
                            kicker = planned.optString("kicker", if (isEn) "PLANNED SCHEDULE" else "JADWAL RENCANA"),
                            valueText = plannedTimeText,
                            subText = plannedSub,
                            backgroundColor = plannedBg,
                            borderColor = palette.borderMid,
                            borderWidth = 1.dp,
                            dashedBorder = true,
                            kickerColor = palette.textMuted,
                            valueColor = palette.textSecondary,
                            valueFontFamily = fonts.mono,
                            subColor = palette.textSecondary,
                            subFontFamily = fonts.sans,
                            modifier = Modifier
                                .weight(1f)
                                .fillMaxHeight()
                        )

                        ScheduleTimeContainer(
                            kicker = rightCompare.optString("kicker", ""),
                            valueText = rightCompare.optString("valText", ""),
                            subText = rightCompare.optString("subText", ""),
                            backgroundColor = if (rcStatusOnly) palette.disabledBg else palette.accentSoft,
                            borderColor = if (rcStatusOnly) palette.disabledBorder else palette.accent,
                            borderWidth = if (rcStatusOnly) 1.dp else 1.5.dp,
                            dashedBorder = rcStatusOnly || rcDeferred,
                            kickerColor = if (rcStatusOnly) palette.textMuted else palette.accentText,
                            valueColor = if (rcStatusOnly) palette.disabledText else palette.textPrimary,
                            valueFontFamily = if (rcStatusOnly) fonts.sans else fonts.mono,
                            subColor = if (rcStatusOnly) palette.textSecondary else palette.accentText,
                            subFontFamily = if (rcStatusOnly) fonts.sans else fonts.mono,
                            modifier = Modifier
                                .weight(1f)
                                .fillMaxHeight()
                        )
                    }
                }
            }

            // 4. Action Strip (.routine-item-actions / .mini-chip-btn)
            if (!isGate && (canEditHifz || (canToggle && blockId.isNotBlank()))) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(top = 2.dp),
                    horizontalArrangement = Arrangement.spacedBy(6.dp, Alignment.Start),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    if (canEditHifz) {
                        TactileLabelButton(
                            text = if (isEn) "EDIT →" else "ATUR →",
                            onClick = onOpenHifz,
                            isPrimary = false,
                            backgroundColor = palette.bgPure,
                            contentColor = palette.textPrimary,
                            fontFamily = fonts.sans,
                            fontSize = 11.sp,
                            minHeight = 32.dp,
                            lipHeight = 2.dp,
                            cornerRadius = 5.dp
                        )
                    }
                    if (canToggle && blockId.isNotBlank()) {
                        val on = card.optBoolean("customEnabled", true)
                        TactileLabelButton(
                            text = if (on) (if (isEn) "ACTIVE" else "AKTIF") else (if (isEn) "ENABLE" else "AKTIFKAN"),
                            onClick = { onToggle(blockId) },
                            isPrimary = on,
                            backgroundColor = if (on) palette.accentSoft else palette.bgPure,
                            contentColor = if (on) palette.accentText else palette.textPrimary,
                            borderColor = if (on) palette.accent else palette.borderMid,
                            lipColor = if (on) palette.chipShadow3d else palette.neutralShadow3d,
                            fontFamily = fonts.sans,
                            fontSize = 11.sp,
                            minHeight = 32.dp,
                            lipHeight = 2.dp,
                            cornerRadius = 5.dp
                        )
                        TactileLabelButton(
                            text = if (isEn) "EDIT" else "UBAH",
                            onClick = { onEdit(blockId) },
                            isPrimary = false,
                            backgroundColor = palette.bgPure,
                            fontFamily = fonts.sans,
                            fontSize = 11.sp,
                            minHeight = 32.dp,
                            lipHeight = 2.dp,
                            cornerRadius = 5.dp
                        )
                        TactileLabelButton(
                            text = if (isEn) "DELETE" else "HAPUS",
                            onClick = { onDelete(blockId) },
                            isPrimary = false,
                            backgroundColor = palette.bgPure,
                            fontFamily = fonts.sans,
                            fontSize = 11.sp,
                            minHeight = 32.dp,
                            lipHeight = 2.dp,
                            cornerRadius = 5.dp,
                            contentColor = palette.dangerText
                        )
                    }
                }
            }
        }
    }
}

private data class QuadPillStyle(
    val bg: Color,
    val border: Color,
    val fg: Color,
    val dashed: Boolean
)

@Composable
private fun RoutineDescriptorPill(
    text: String,
    backgroundColor: Color,
    borderColor: Color,
    textColor: Color,
    dashed: Boolean
) {
    val fonts = Rutinitas.fonts
    val shape = RoundedCornerShape(999.dp)
    Box(
        modifier = Modifier
            .clip(shape)
            .background(backgroundColor, shape)
            .then(
                if (dashed) {
                    Modifier.dashedBorder(width = 1.dp, color = borderColor, cornerRadius = 999.dp)
                } else {
                    Modifier.border(BorderStroke(1.dp, borderColor), shape)
                }
            )
            .padding(horizontal = 8.dp, vertical = 3.dp)
    ) {
        Text(
            text = text,
            color = textColor,
            fontFamily = fonts.sans,
            fontWeight = FontWeight.SemiBold,
            fontSize = 10.5.sp,
            lineHeight = 14.sp
        )
    }
}

@Composable
private fun ScheduleTimeContainer(
    kicker: String,
    valueText: String,
    subText: String,
    backgroundColor: Color,
    borderColor: Color,
    borderWidth: Dp,
    dashedBorder: Boolean,
    kickerColor: Color,
    valueColor: Color,
    valueFontFamily: FontFamily,
    subColor: Color,
    subFontFamily: FontFamily,
    modifier: Modifier = Modifier
) {
    val fonts = Rutinitas.fonts
    val shape = RoundedCornerShape(10.dp)
    Column(
        modifier = modifier
            .clip(shape)
            .background(backgroundColor, shape)
            .then(
                if (dashedBorder) {
                    Modifier.dashedBorder(width = borderWidth, color = borderColor, cornerRadius = 10.dp)
                } else {
                    Modifier.border(BorderStroke(borderWidth, borderColor), shape)
                }
            )
            .padding(horizontal = 10.dp, vertical = 9.dp),
        verticalArrangement = Arrangement.spacedBy(2.dp)
    ) {
        Text(
            text = kicker.uppercase(),
            color = kickerColor,
            fontFamily = fonts.mono,
            fontWeight = FontWeight.Bold,
            fontSize = 9.5.sp,
            letterSpacing = 0.7.sp,
            lineHeight = 12.sp
        )
        Text(
            text = valueText,
            color = valueColor,
            fontFamily = valueFontFamily,
            fontWeight = FontWeight.Bold,
            fontSize = 13.sp,
            lineHeight = 17.sp
        )
        if (subText.isNotBlank()) {
            Text(
                text = subText,
                color = subColor,
                fontFamily = subFontFamily,
                fontWeight = FontWeight.SemiBold,
                fontSize = 11.sp,
                lineHeight = 15.sp
            )
        }
    }
}

@Composable
private fun IbadahPrayerScheduleCard(
    card: JSONObject,
    onSetPrayerQuality: (prayerKey: String, quality: String) -> Unit
) {
    val palette = Rutinitas.colors
    val fonts = Rutinitas.fonts
    val prayerKey = card.optString("prayerKey", "")
    val isToday = card.optBoolean("isToday", false)
    val isElapsed = card.optBoolean("isElapsed", true)
    val isCurrent = card.optBoolean("isCurrent", false)
    val statusTag = card.optStringOrEmpty("statusTag")
    val badgeText = card.optStringOrEmpty("badgeText")
    val opts = card.optJSONArray("qualityOptions")

    val bg = if (isToday && !isElapsed) palette.bgSubtle else palette.bgSurface
    val border = if (isCurrent) palette.accentBorder else palette.borderHairline

    SurfaceCard(
        backgroundColor = bg,
        borderColor = border,
        cornerRadius = 16.dp,
        contentPadding = PaddingValues(horizontal = 14.dp, vertical = 12.dp)
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                FlowRow(
                    modifier = Modifier.weight(1f).padding(end = 8.dp),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalArrangement = Arrangement.spacedBy(4.dp)
                ) {
                    Text(
                        text = card.optString("title", ""),
                        color = palette.textPrimary,
                        fontFamily = fonts.sans,
                        fontWeight = FontWeight.Bold,
                        fontSize = 13.5.sp
                    )
                    if (badgeText.isNotBlank()) {
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(999.dp))
                                .background(palette.ibadahOnTimeSoft)
                                .border(BorderStroke(1.dp, palette.ibadahOnTimeBorder), RoundedCornerShape(999.dp))
                                .padding(horizontal = 7.dp, vertical = 2.dp)
                        ) {
                            Text(
                                text = badgeText,
                                color = palette.ibadahOnTime,
                                fontFamily = fonts.mono,
                                fontWeight = FontWeight.Bold,
                                fontSize = 9.5.sp
                            )
                        }
                    }
                    if (statusTag.isNotBlank()) {
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(999.dp))
                                .background(if (isCurrent) palette.accentSoft else palette.bgSubtle)
                                .border(
                                    BorderStroke(1.dp, if (isCurrent) palette.accentBorder else palette.borderHairline),
                                    RoundedCornerShape(999.dp)
                                )
                                .padding(horizontal = 7.dp, vertical = 2.dp)
                        ) {
                            Text(
                                text = statusTag,
                                color = if (isCurrent) palette.accentText else palette.textMuted,
                                fontFamily = fonts.mono,
                                fontWeight = FontWeight.Bold,
                                fontSize = 9.5.sp
                            )
                        }
                    }
                }
                Text(
                    text = card.optString("timeText", ""),
                    color = palette.textMuted,
                    fontFamily = fonts.mono,
                    fontWeight = FontWeight.SemiBold,
                    fontSize = 11.sp
                )
            }

            if (isToday && opts != null && opts.length() > 0) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    for (i in 0 until opts.length()) {
                        val o = opts.optJSONObject(i) ?: continue
                        val code = o.optString("code", "")
                        val sel = o.optBoolean("selected", false)
                        val enabled = !o.optBoolean("disabled", false)
                        val pillBg = when {
                            !sel -> palette.bgSurface
                            code == "j" -> palette.accent
                            code == "a" -> palette.ibadahOnTime
                            else -> palette.ibadahEndTime
                        }
                        val pillFg = when {
                            !enabled -> palette.disabledText
                            !sel -> palette.textSecondary
                            code == "j" -> palette.accentInk
                            else -> Color.White
                        }
                        val pillLip = when {
                            !sel -> palette.neutralShadow3d
                            code == "j" -> palette.accentShadow3d
                            code == "a" -> palette.ibadahOnTimeShadow
                            else -> palette.ibadahEndTimeShadow
                        }
                        TactileLabelButton(
                            text = o.optString("label", ""),
                            onClick = { onSetPrayerQuality(prayerKey, code) },
                            enabled = enabled,
                            isPrimary = sel,
                            backgroundColor = pillBg,
                            contentColor = pillFg,
                            lipColor = pillLip,
                            fontSize = 10.sp,
                            minHeight = 35.dp,
                            lipHeight = 2.dp,
                            cornerRadius = 9.dp,
                            modifier = Modifier.weight(1f)
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun IbadahSunnahScheduleCard(
    card: JSONObject,
    onStepRawatib: (delta: Int) -> Unit,
    onToggleSunnah: (sunnahId: String) -> Unit
) {
    val palette = Rutinitas.colors
    val fonts = Rutinitas.fonts
    val kind = card.optString("kind", "")
    val sunnahId = card.optString("sunnahId", "")
    val isToday = card.optBoolean("isToday", false)
    val isFasting = card.optBoolean("isFasting", false)
    val badgeText = card.optStringOrEmpty("badgeText")

    SurfaceCard(
        backgroundColor = palette.bgSurface,
        borderColor = palette.borderHairline,
        cornerRadius = 16.dp,
        contentPadding = PaddingValues(horizontal = 14.dp, vertical = 12.dp)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Column(
                modifier = Modifier.weight(1f).padding(end = 10.dp),
                verticalArrangement = Arrangement.spacedBy(4.dp)
            ) {
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalArrangement = Arrangement.spacedBy(4.dp)
                ) {
                    Text(
                        text = card.optString("title", ""),
                        color = palette.textPrimary,
                        fontFamily = fonts.sans,
                        fontWeight = FontWeight.Bold,
                        fontSize = 13.5.sp
                    )
                    if (badgeText.isNotBlank()) {
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(999.dp))
                                .background(if (isFasting) palette.accentSoft else palette.ibadahOnTimeSoft)
                                .border(
                                    BorderStroke(1.dp, if (isFasting) palette.accentBorder else palette.ibadahOnTimeBorder),
                                    RoundedCornerShape(999.dp)
                                )
                                .padding(horizontal = 7.dp, vertical = 2.dp)
                        ) {
                            Text(
                                text = badgeText,
                                color = if (isFasting) palette.accentText else palette.ibadahOnTime,
                                fontFamily = fonts.mono,
                                fontWeight = FontWeight.Bold,
                                fontSize = 9.5.sp
                            )
                        }
                    }
                }
                Text(
                    text = card.optString("timeText", ""),
                    color = palette.textMuted,
                    fontFamily = fonts.mono,
                    fontWeight = FontWeight.SemiBold,
                    fontSize = 11.sp
                )
            }

            if (isToday) {
                if (kind == "ibadah_rawatib") {
                    val count = card.optInt("rawatibCount", 0)
                    val maxCount = card.optInt("rawatibMax", 8)
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        TactileLabelButton(
                            text = "−",
                            onClick = { onStepRawatib(-1) },
                            enabled = count > 0,
                            isPrimary = false,
                            fontSize = 16.sp,
                            minHeight = 34.dp,
                            lipHeight = 2.dp,
                            cornerRadius = 8.dp,
                            contentPadding = PaddingValues(0.dp),
                            modifier = Modifier.width(34.dp)
                        )
                        Text(
                            text = "$count / $maxCount",
                            color = palette.textPrimary,
                            fontFamily = fonts.mono,
                            fontWeight = FontWeight.Bold,
                            fontSize = 12.sp
                        )
                        TactileLabelButton(
                            text = "+",
                            onClick = { onStepRawatib(1) },
                            enabled = count < maxCount,
                            isPrimary = false,
                            fontSize = 16.sp,
                            minHeight = 34.dp,
                            lipHeight = 2.dp,
                            cornerRadius = 8.dp,
                            contentPadding = PaddingValues(0.dp),
                            modifier = Modifier.width(34.dp)
                        )
                    }
                } else {
                    val checked = card.optBoolean("checked", false)
                    val label = card.optStringOrEmpty("toggleLabel")
                    TactileLabelButton(
                        text = if (checked) "✓ $label" else label,
                        onClick = { onToggleSunnah(sunnahId) },
                        isPrimary = checked,
                        backgroundColor = if (checked) palette.accentSoft else palette.bgSurface,
                        contentColor = if (checked) palette.accentText else palette.textPrimary,
                        borderColor = if (checked) palette.accentBorder else palette.borderMid,
                        lipColor = if (checked) palette.chipShadow3d else palette.neutralShadow3d,
                        fontFamily = fonts.sans,
                        fontSize = 11.sp,
                        minHeight = 36.dp,
                        lipHeight = 2.dp,
                        cornerRadius = 8.dp
                    )
                }
            }
        }
    }
}

private fun Modifier.dashedBorder(
    width: Dp,
    color: Color,
    cornerRadius: Dp
): Modifier = this.drawBehind {
    val strokePx = width.toPx()
    val half = strokePx * 0.5f
    val rawRadius = cornerRadius.toPx()
    val clampedRadius = rawRadius.coerceAtMost(minOf(size.width, size.height) * 0.5f)
    drawRoundRect(
        color = color,
        topLeft = Offset(half, half),
        size = Size((size.width - strokePx).coerceAtLeast(0f), (size.height - strokePx).coerceAtLeast(0f)),
        cornerRadius = CornerRadius(clampedRadius, clampedRadius),
        style = Stroke(
            width = strokePx,
            pathEffect = DASHED_BORDER_PATH_EFFECT
        )
    )
}

/**
 * Exact replica of #unifiedBlockEditorCard from index.html lines 888–995!
 */
@Composable
private fun AddEditRoutineDialog(
    controller: CoreUiController,
    editingId: String?,
    onDismiss: () -> Unit
) {
    val palette = Rutinitas.colors
    val fonts = Rutinitas.fonts
    val isEn = controller.isEn

    val existingRoutine = remember(controller.rawStateJson, editingId) {
        if (editingId == null || controller.rawStateJson == null) null
        else {
            try {
                val s = JSONObject(controller.rawStateJson!!)
                val arr = s.optJSONArray("customRoutines")
                var found: JSONObject? = null
                if (arr != null) {
                    for (i in 0 until arr.length()) {
                        val r = arr.optJSONObject(i)
                        if (r != null && r.optString("id") == editingId) {
                            found = r
                            break
                        }
                    }
                }
                found
            } catch (_: Exception) {
                null
            }
        }
    }

    val existingAnchor = existingRoutine?.optJSONObject("anchor")
    var title by remember { mutableStateOf(existingRoutine?.optString("title", "") ?: "") }
    var protocol by remember { mutableStateOf(existingRoutine?.optString("protocol", "") ?: "") }
    var anchorType by remember { mutableStateOf(existingAnchor?.optString("type", "fixed") ?: "fixed") }
    var startTime by remember { mutableStateOf(existingAnchor?.optString("time", "09:00") ?: "09:00") }
    var prayerKey by remember { mutableStateOf(existingAnchor?.optString("prayer", "dzuhur") ?: "dzuhur") }
    var prayerOffset by remember { mutableStateOf((existingAnchor?.optInt("offsetMins", 15) ?: 15).toString()) }
    var afterBlockId by remember { mutableStateOf(existingAnchor?.optString("blockId", "primary_hifz") ?: "primary_hifz") }
    var blockOffset by remember { mutableStateOf((existingAnchor?.optInt("offsetMins", 15) ?: 15).toString()) }
    var windowMins by remember { mutableStateOf((existingRoutine?.optInt("windowMins", 60) ?: 60).toString()) }
    var timerMins by remember { mutableStateOf((existingRoutine?.optInt("durationMins", 60) ?: 60).toString()) }
    var conflictPolicy by remember { mutableStateOf(existingRoutine?.optString("conflictPolicy", "shift") ?: "shift") }
    var isFlexible by remember { mutableStateOf(existingRoutine?.optBoolean("isFlexible", true) ?: true) }
    var startGated by remember { mutableStateOf(existingRoutine?.optBoolean("startGated", true) ?: true) }
    var isCommute by remember { mutableStateOf(existingRoutine?.optBoolean("isCommute", false) == true) }
    var isHifz by remember { mutableStateOf(existingRoutine?.optBoolean("includeHifzTarget", false) == true) }
    var days by remember {
        mutableStateOf(
            if (existingRoutine?.optJSONArray("daysOfWeek") != null) {
                val arr = existingRoutine.optJSONArray("daysOfWeek")!!
                (0 until arr.length()).map { arr.optInt(it) }.toSet()
            } else setOf(0, 1, 2, 3, 4, 5, 6)
        )
    }

    val anchorOptions = listOf(
        "fixed" to (if (isEn) "Fixed Time" else "Jadwal Jam"),
        "prayer" to (if (isEn) "Prayer +/− Mins" else "Shalat +/− Menit"),
        "after_block" to (if (isEn) "After Activity" else "Setelah Aktivitas")
    )
    val prayerOptions = listOf(
        "subuh" to (if (isEn) "AT FAJR" else "SAAT SUBUH"),
        "dzuhur" to (if (isEn) "AT DHUHR" else "SAAT DZUHUR"),
        "ashar" to (if (isEn) "AT ASR" else "SAAT ASHAR"),
        "maghrib" to (if (isEn) "AT MAGHRIB" else "SAAT MAGHRIB"),
        "isya" to (if (isEn) "AT ISHA" else "SAAT ISYA")
    )
    val parentBlockOptions = remember(controller.rawStateJson, editingId, isEn) {
        val list = mutableListOf(
            "primary_hifz" to (if (isEn) "AFTER FAJR SESSION" else "SETELAH HAFALAN SUBUH"),
            "hv_maghrib_manzil" to (if (isEn) "AFTER MAGHRIB MANZIL" else "SETELAH MANZIL MAGHRIB")
        )
        try {
            val arr = JSONObject(controller.rawStateJson ?: "{}").optJSONArray("customRoutines")
            if (arr != null) {
                for (i in 0 until arr.length()) {
                    val r = arr.optJSONObject(i) ?: continue
                    val rid = r.optString("id", "")
                    if (rid.isNotBlank() && rid != editingId) {
                        list.add(rid to "${if (isEn) "AFTER" else "SETELAH"} ${r.optString("title", rid).uppercase()}")
                    }
                }
            }
        } catch (_: Exception) {
        }
        list
    }
    val conflictOptions = listOf(
        "strict" to (if (isEn) "Fixed" else "Tetap"),
        "shift" to (if (isEn) "Shift" else "Geser"),
        "skip_if_busy" to (if (isEn) "Skip" else "Lewati")
    )

    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false)
    ) {
        ModalTransitionContainer(
            scrimColor = palette.scrim,
            contentAlignment = Alignment.Center,
            onScrimClick = onDismiss,
            modifier = Modifier.imePadding()
        ) {
            SurfaceCard(
                modifier = Modifier
                    .padding(14.dp)
                    .widthIn(max = 440.dp)
                    .selectiveShadow(elevation = 16.dp, shape = RoundedCornerShape(18.dp), palette = palette),
                cornerRadius = 18.dp,
                contentPadding = PaddingValues(0.dp)
            ) {
                Column(modifier = Modifier.fillMaxWidth()) {
                    ModalHeaderBar(
                        title = if (editingId == null) {
                            if (isEn) "ADD NEW ACTIVITY" else "TAMBAH AKTIVITAS BARU"
                        } else {
                            if (isEn) "EDIT ACTIVITY" else "UBAH AKTIVITAS"
                        },
                        onClose = onDismiss
                    )
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .heightIn(max = 520.dp)
                            .verticalScroll(rememberScrollState())
                            .padding(horizontal = 16.dp, vertical = 4.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        RutinitasTextInput(
                            value = title,
                            onValueChange = { title = it },
                            placeholder = if (isEn) "Activity title (e.g., Study / Exercise)" else "Judul aktivitas (contoh: Olahraga Sore)",
                            modifier = Modifier.fillMaxWidth()
                        )
                        RutinitasTextInput(
                            value = protocol,
                            onValueChange = { protocol = it },
                            placeholder = if (isEn) "Note (optional)" else "Catatan (opsional)",
                            modifier = Modifier.fillMaxWidth()
                        )

                        // Days row (7 compact tactile pills)
                        Text(
                            text = if (isEn) "Active Routine Days" else "Hari Aktif Rutinitas",
                            color = palette.textSecondary,
                            fontFamily = fonts.sans,
                            fontSize = 12.sp
                        )
                        val dayLabels = if (isEn) DAY_SHORT_EN else DAY_SHORT_ID
                        Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                            for (dow in 0..6) {
                                val sel = days.contains(dow)
                                TactileLabelButton(
                                    text = dayLabels[dow],
                                    onClick = {
                                        days = if (sel && days.size > 1) days - dow else days + dow
                                    },
                                    isPrimary = sel,
                                    fontSize = 9.sp,
                                    minHeight = 34.dp,
                                    lipHeight = 2.dp,
                                    cornerRadius = 7.dp,
                                    modifier = Modifier.weight(1f)
                                )
                            }
                        }

                        // Anchor custom select
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Text(
                                text = if (isEn) "Time" else "Waktu",
                                color = palette.textSecondary,
                                fontFamily = fonts.sans,
                                fontSize = 12.sp
                            )
                            TactileDropdownPicker(
                                selectedLabel = anchorOptions.firstOrNull { it.first == anchorType }?.second ?: anchorOptions[0].second,
                                options = anchorOptions,
                                title = if (isEn) "Time Anchor" else "Jenis Waktu",
                                insideModal = true,
                                onSelect = { anchorType = it },
                                modifier = Modifier.width(196.dp)
                            )
                        }

                        when (anchorType) {
                            "fixed" -> {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.SpaceBetween
                                ) {
                                    Text(if (isEn) "Start Time" else "Waktu Mulai", color = palette.textSecondary, fontFamily = fonts.sans, fontSize = 12.sp)
                                    RutinitasTextInput(
                                        value = startTime,
                                        onValueChange = { startTime = it.take(5) },
                                        mono = true,
                                        textAlign = TextAlign.Center,
                                        modifier = Modifier.width(96.dp)
                                    )
                                }
                            }
                            "prayer" -> {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                                ) {
                                    TactileDropdownPicker(
                                        selectedLabel = prayerOptions.firstOrNull { it.first == prayerKey }?.second ?: prayerOptions[1].second,
                                        options = prayerOptions,
                                        title = if (isEn) "Prayer Anchor" else "Jangkar Shalat",
                                        insideModal = true,
                                        onSelect = { prayerKey = it },
                                        modifier = Modifier.weight(1f)
                                    )
                                    Text(if (isEn) "Offset" else "Geser", color = palette.textSecondary, fontFamily = fonts.sans, fontSize = 11.sp)
                                    RutinitasTextInput(
                                        value = prayerOffset,
                                        onValueChange = { prayerOffset = it.filter { ch -> ch.isDigit() || ch == '-' }.take(4) },
                                        mono = true,
                                        textAlign = TextAlign.Center,
                                        keyboardType = KeyboardType.Number,
                                        modifier = Modifier.width(68.dp)
                                    )
                                }
                            }
                            "after_block" -> {
                                TactileDropdownPicker(
                                    selectedLabel = parentBlockOptions.firstOrNull { it.first == afterBlockId }?.second ?: parentBlockOptions[0].second,
                                    options = parentBlockOptions,
                                    title = if (isEn) "After Activity" else "Setelah Aktivitas",
                                    insideModal = true,
                                    onSelect = { afterBlockId = it },
                                    modifier = Modifier.fillMaxWidth()
                                )
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.SpaceBetween
                                ) {
                                    Text(if (isEn) "Gap After (Minutes)" else "Jeda Setelah Aktivitas (Menit)", color = palette.textSecondary, fontFamily = fonts.sans, fontSize = 12.sp, modifier = Modifier.weight(1f))
                                    RutinitasTextInput(
                                        value = blockOffset,
                                        onValueChange = { blockOffset = it.filter { ch -> ch.isDigit() }.take(3) },
                                        mono = true,
                                        textAlign = TextAlign.Center,
                                        keyboardType = KeyboardType.Number,
                                        modifier = Modifier.width(72.dp)
                                    )
                                }
                            }
                        }

                        // Special Activity box
                        EditorSectionBox(title = if (isEn) "Special Activity" else "Aktivitas Spesial") {
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                TactileLabelButton(
                                    text = if (isEn) "Hifz" else "Hafalan",
                                    onClick = { isHifz = !isHifz },
                                    isPrimary = isHifz,
                                    enabled = !isCommute,
                                    fontSize = 11.sp,
                                    minHeight = 36.dp,
                                    lipHeight = 2.dp,
                                    modifier = Modifier.weight(1f)
                                )
                                TactileLabelButton(
                                    text = if (isEn) "Commute" else "Perjalanan",
                                    onClick = {
                                        isCommute = !isCommute
                                        if (isCommute) {
                                            isHifz = false
                                            isFlexible = false
                                            startGated = false
                                            conflictPolicy = "strict"
                                        }
                                    },
                                    isPrimary = isCommute,
                                    fontSize = 11.sp,
                                    minHeight = 36.dp,
                                    lipHeight = 2.dp,
                                    modifier = Modifier.weight(1f)
                                )
                            }
                        }

                        // Duration box
                        EditorSectionBox(title = if (isEn) "Duration" else "Durasi") {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween
                            ) {
                                Text(if (isEn) "Window (Minutes)" else "Rentang (Menit)", color = palette.textSecondary, fontFamily = fonts.sans, fontSize = 12.sp)
                                RutinitasTextInput(
                                    value = windowMins,
                                    onValueChange = { windowMins = it.filter { ch -> ch.isDigit() }.take(3) },
                                    mono = true,
                                    textAlign = TextAlign.Center,
                                    keyboardType = KeyboardType.Number,
                                    modifier = Modifier.width(72.dp)
                                )
                            }
                            TactileToggleButton(
                                text = if (isEn) "FLEXIBLE (CAN BE TRIMMED)" else "FLEKSIBEL (BISA DIPANGKAS)",
                                checked = isFlexible && !isCommute,
                                enabled = !isCommute,
                                onClick = { isFlexible = !isFlexible },
                                modifier = Modifier.fillMaxWidth()
                            )
                        }

                        // Conflict policy box
                        EditorSectionBox(title = if (isEn) "On Conflict" else "Jika Bentrok") {
                            TactileDropdownPicker(
                                selectedLabel = conflictOptions.firstOrNull { it.first == conflictPolicy }?.second ?: conflictOptions[1].second,
                                options = conflictOptions,
                                title = if (isEn) "Conflict Policy" else "Kebijakan Bentrok",
                                enabled = !isCommute,
                                insideModal = true,
                                onSelect = { conflictPolicy = it },
                                modifier = Modifier.fillMaxWidth()
                            )
                        }

                        // Timer box
                        EditorSectionBox(title = "Timer") {
                            TactileToggleButton(
                                text = if (isEn) "MANUAL START (TAP START)" else "MULAI MANUAL (KETUK MULAI)",
                                checked = startGated && !isCommute,
                                enabled = !isCommute,
                                onClick = { startGated = !startGated },
                                modifier = Modifier.fillMaxWidth()
                            )
                            if (startGated && !isCommute) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.SpaceBetween
                                ) {
                                    Text(if (isEn) "Timer (Minutes)" else "Timer (Menit)", color = palette.textSecondary, fontFamily = fonts.sans, fontSize = 12.sp)
                                    RutinitasTextInput(
                                        value = timerMins,
                                        onValueChange = { timerMins = it.filter { ch -> ch.isDigit() }.take(3) },
                                        mono = true,
                                        textAlign = TextAlign.Center,
                                        keyboardType = KeyboardType.Number,
                                        modifier = Modifier.width(72.dp)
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
                            minHeight = 42.dp,
                            modifier = Modifier.weight(1f)
                        )
                        TactileLabelButton(
                            text = if (isEn) "SAVE ACTIVITY" else "SIMPAN AKTIVITAS",
                            onClick = {
                                val trimmedTitle = title.trim()
                                if (trimmedTitle.isEmpty()) {
                                    controller.showToast(if (isEn) "Activity title is required." else "Judul aktivitas wajib diisi.")
                                    return@TactileLabelButton
                                }
                                val winRaw = windowMins.toIntOrNull()
                                if (winRaw == null || winRaw !in 5..480) {
                                    controller.showToast(if (isEn) "Window must be 5–480 minutes." else "Rentang harus 5–480 menit.")
                                    return@TactileLabelButton
                                }
                                if (anchorType == "fixed" && !TIME_24H_REGEX.matches(startTime)) {
                                    controller.showToast(if (isEn) "Use 24h time format (HH:MM)." else "Gunakan format waktu 24 jam (HH:MM).")
                                    return@TactileLabelButton
                                }
                                val win = winRaw
                                val tim = (timerMins.toIntOrNull() ?: win).coerceIn(1, win)
                                val anchorObj = when (anchorType) {
                                    "prayer" -> JSONObject()
                                        .put("type", "prayer")
                                        .put("prayer", prayerKey)
                                        .put("offsetMins", (prayerOffset.toIntOrNull() ?: 15).coerceIn(-120, 240))
                                    "after_block" -> JSONObject()
                                        .put("type", "after_block")
                                        .put("blockId", afterBlockId)
                                        .put("offsetMins", (blockOffset.toIntOrNull() ?: 15).coerceIn(0, 240))
                                    else -> JSONObject()
                                        .put("type", "fixed")
                                        .put("time", if (TIME_24H_REGEX.matches(startTime)) startTime else "09:00")
                                }
                                val routine = JSONObject().apply {
                                    if (editingId != null) put("id", editingId)
                                    put("title", trimmedTitle)
                                    put("protocol", protocol.trim())
                                    put("enabled", existingRoutine?.optBoolean("enabled", true) ?: true)
                                    put("anchor", anchorObj)
                                    put("windowMins", win)
                                    put("durationMins", if (!isCommute && startGated) tim else win)
                                    put("isFlexible", if (isCommute) false else isFlexible)
                                    put("startGated", if (isCommute) false else startGated)
                                    put("includeHifzTarget", if (isCommute) false else isHifz)
                                    put("isCommute", isCommute)
                                    put("conflictPolicy", if (isCommute) "strict" else conflictPolicy)
                                    put("daysOfWeek", JSONArray(days.sorted()))
                                }
                                controller.dispatch(
                                    JSONObject().put("type", "SAVE_ROUTINE").put("routine", routine),
                                    toastMessage = if (isEn) "ACTIVITY SAVED" else "AKTIVITAS TERSIMPAN"
                                )
                                onDismiss()
                            },
                            isPrimary = true,
                            minHeight = 42.dp,
                            modifier = Modifier.weight(1f)
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun EditorSectionBox(
    title: String,
    content: @Composable () -> Unit
) {
    val palette = Rutinitas.colors
    val fonts = Rutinitas.fonts
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(10.dp))
            .background(palette.bgSubtle)
            .border(BorderStroke(1.dp, palette.borderHairline), RoundedCornerShape(10.dp))
            .padding(10.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        Text(
            text = title.uppercase(),
            color = palette.textMuted,
            fontFamily = fonts.mono,
            fontWeight = FontWeight.Bold,
            fontSize = 10.sp,
            letterSpacing = 0.5.sp
        )
        content()
    }
}

@Composable
internal fun ToggleRow(
    label: String,
    checked: Boolean,
    subtitle: String? = null,
    onCheckedChange: (Boolean) -> Unit
) {
    TactileToggleButton(
        text = label,
        subtitle = subtitle,
        checked = checked,
        onClick = { onCheckedChange(!checked) },
        modifier = Modifier.fillMaxWidth()
    )
}
