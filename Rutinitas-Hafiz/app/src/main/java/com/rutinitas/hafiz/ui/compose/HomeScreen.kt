package com.rutinitas.hafiz.ui.compose

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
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
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.json.JSONObject

@Composable
fun HomeScreen(
    controller: CoreUiController,
    onOpenDrawer: () -> Unit,
    onOpenQuranStart: (startPage: Int?, startSurah: Int?, startAyah: Int?) -> Unit,
    onOpenSchedule: () -> Unit,
    onOpenBackup: () -> Unit,
    modifier: Modifier = Modifier
) {
    val palette = Rutinitas.colors
    val fonts = Rutinitas.fonts
    val vm = controller.homeVm
    val isEn = controller.isEn

    val prayerChip = vm?.optJSONObject("prayerChip")
    val prevPrayerText = prayerChip?.optString("prevText", "") ?: ""
    val nextPrayerText = prayerChip?.optString("nextText", "") ?: ""

    val badge = vm?.optJSONObject("badge")
    val badgeLabel = badge?.optString("label", "") ?: ""
    val badgeIsNext = badge?.optBoolean("isNext", false) == true
    val badgeShowDot = badge?.optBoolean("showDot", false) == true
    val titleText = vm?.optString("title", if (isEn) "Loading..." else "Memuat...")
        ?: (if (isEn) "Loading..." else "Memuat...")

    val stepperBars = vm?.optJSONObject("stepperBars")
    val barMode = stepperBars?.optString("mode", "discrete") ?: "discrete"
    val totalSteps = stepperBars?.optInt("totalSteps", 1)?.coerceAtLeast(1) ?: 1
    val activeStepIdx = stepperBars?.optInt("activeStepIdx", 0) ?: 0

    val timerObj = vm?.optJSONObject("timer")
    val hasResettable = timerObj?.optBoolean("hasResettableTimer", false) == true
    val resetLabel = timerObj?.optString("resetLabel", "RESET") ?: "RESET"

    val stepperCard = vm?.optJSONObject("stepperCard")
    val rxCard = vm?.optJSONObject("prescriptionCard")
    val logBox = vm?.optJSONObject("logBox")
    val footer = vm?.optJSONObject("footer")
    val undo = vm?.optJSONObject("undo")

    Box(
        modifier = modifier
            .fillMaxSize()
            .padding(horizontal = 20.dp),
        contentAlignment = Alignment.TopCenter
    ) {
        Column(
            modifier = Modifier
                .widthIn(max = 480.dp)
                .fillMaxSize()
                .padding(top = 6.dp, bottom = 78.dp),
            verticalArrangement = Arrangement.SpaceBetween
        ) {
            // Top zone + middle log well
            Column(modifier = Modifier.weight(1f).fillMaxWidth()) {
                // Header: Clock + 3D Prayer Chip
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(top = 4.dp, bottom = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    HomeLiveClockText(controller = controller)
                    Spacer(Modifier.width(8.dp))
                    TactileButton(
                        onClick = { controller.openWorshipModal("today") },
                        isPrimary = false,
                        backgroundColor = palette.accentSoft,
                        pressedBackgroundColor = palette.accentBorder,
                        borderColor = palette.accent,
                        lipColor = palette.chipShadow3d,
                        lipHeight = 2.dp,
                        cornerRadius = 3.dp,
                        minHeight = 28.dp,
                        contentPadding = PaddingValues(horizontal = 9.dp, vertical = 4.dp)
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(4.dp)
                        ) {
                            if (prevPrayerText.isNotBlank()) {
                                Text(
                                    text = prevPrayerText,
                                    color = palette.textSecondary,
                                    fontFamily = fonts.mono,
                                    fontWeight = FontWeight.SemiBold,
                                    fontSize = 11.sp,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                                Text(
                                    text = "→",
                                    color = palette.textMuted,
                                    fontFamily = fonts.mono,
                                    fontSize = 11.sp
                                )
                            }
                            Text(
                                text = nextPrayerText,
                                color = palette.accentText,
                                fontFamily = fonts.mono,
                                fontWeight = FontWeight.Bold,
                                fontSize = 11.sp,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                    }
                }

                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(1.dp)
                        .background(palette.borderHairline)
                )

                // Status strip: Pill Badge + Launcher button (3x3 dots matching original SVG)
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(top = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    val badgeShape = RoundedCornerShape(999.dp)
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(7.dp),
                        modifier = Modifier
                            .weight(1f, fill = false)
                            .clip(badgeShape)
                            .background(if (badgeIsNext) palette.bgSubtle else palette.accentSoft, badgeShape)
                            .border(
                                BorderStroke(1.dp, if (badgeIsNext) palette.borderHairline else palette.accentBorder),
                                badgeShape
                            )
                            .padding(horizontal = 12.dp, vertical = 4.dp)
                    ) {
                        if (badgeShowDot) {
                            Box(
                                modifier = Modifier
                                    .size(7.dp)
                                    .clip(CircleShape)
                                    .background(if (badgeIsNext) palette.textMuted else palette.accent)
                            )
                        }
                        Text(
                            text = badgeLabel.uppercase(),
                            color = if (badgeIsNext) palette.textSecondary else palette.accentText,
                            fontFamily = fonts.mono,
                            fontWeight = FontWeight.SemiBold,
                            fontSize = 11.sp,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                    if (controller.surfaceState.isDefaultHome) {
                        Spacer(Modifier.width(8.dp))
                        TactileButton(
                            onClick = onOpenDrawer,
                            isPrimary = false,
                            backgroundColor = palette.bgSurface,
                            borderColor = palette.borderMid,
                            lipColor = palette.neutralShadow3d,
                            lipHeight = 2.dp,
                            cornerRadius = 6.dp,
                            minHeight = 28.dp,
                            contentPadding = PaddingValues(0.dp),
                            modifier = Modifier.size(width = 30.dp, height = 30.dp)
                        ) {
                            // 3x3 dot grid matching index.html app-launcher-btn SVG
                            Canvas(modifier = Modifier.size(16.dp)) {
                                val dot = size.width * 0.16f
                                val step = size.width * 0.28f
                                val start = size.width * 0.14f
                                val color = palette.textSecondary
                                for (r in 0..2) {
                                    for (c in 0..2) {
                                        drawRoundRect(
                                            color = color,
                                            topLeft = Offset(start + c * step, start + r * step),
                                            size = Size(dot, dot),
                                            cornerRadius = androidx.compose.ui.geometry.CornerRadius(2f, 2f)
                                        )
                                    }
                                }
                            }
                        }
                    }
                }

                Spacer(Modifier.height(10.dp))

                // Stepper progress bar (discrete 2/3-step or continuous fill)
                if (barMode == "discrete" && totalSteps > 1) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(7.dp)
                    ) {
                        for (idx in 0 until totalSteps) {
                            val active = idx <= activeStepIdx
                            Box(
                                modifier = Modifier
                                    .weight(1f)
                                    .height(4.dp)
                                    .clip(RoundedCornerShape(999.dp))
                                    .background(if (active) palette.accent else palette.borderHairline)
                            )
                        }
                    }
                } else {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(4.dp)
                            .clip(RoundedCornerShape(999.dp))
                            .background(palette.borderHairline)
                    ) {
                        HomeLiveContinuousProgressFill(
                            controller = controller,
                            isContinuous = barMode != "discrete"
                        )
                    }
                }

                Spacer(Modifier.height(10.dp))

                // Fixed 2-line title slot (mono matching home.css .block-title)
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(54.dp),
                    contentAlignment = Alignment.CenterStart
                ) {
                    Text(
                        text = titleText,
                        color = palette.textPrimary,
                        fontFamily = fonts.mono,
                        fontWeight = FontWeight.Bold,
                        fontSize = 20.sp,
                        lineHeight = 25.sp,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis
                    )
                }

                Spacer(Modifier.height(8.dp))

                // [UI-TIMER-RESET-ROW] Timer INSIDE its bordered container card, right-aligned beside 3D RESET button!
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(74.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.End
                ) {
                    val timerShape = RoundedCornerShape(12.dp)
                    Column(
                        modifier = Modifier
                            .height(72.dp)
                            .clip(timerShape)
                            .background(palette.bgSurface, timerShape)
                            .border(BorderStroke(1.dp, palette.borderHairline), timerShape)
                            .padding(horizontal = 14.dp, vertical = 8.dp),
                        verticalArrangement = Arrangement.Center,
                        horizontalAlignment = Alignment.End
                    ) {
                        HomeLiveTimerContent(controller = controller)
                    }
                    if (hasResettable) {
                        Spacer(Modifier.width(9.dp))
                        TactileButton(
                            onClick = { controller.dispatchType("RESET_TIMER") },
                            isPrimary = false,
                            backgroundColor = palette.bgSurface,
                            borderColor = palette.borderMid,
                            lipColor = palette.neutralShadow3d,
                            lipHeight = 2.5.dp,
                            cornerRadius = 12.dp,
                            minHeight = 70.dp,
                            contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp),
                            modifier = Modifier.height(72.dp).widthIn(min = 68.dp)
                        ) {
                            Column(
                                horizontalAlignment = Alignment.CenterHorizontally,
                                verticalArrangement = Arrangement.spacedBy(4.dp)
                            ) {
                                Canvas(modifier = Modifier.size(16.dp)) {
                                    val stroke = Stroke(width = 2.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round)
                                    val p = Path().apply {
                                        moveTo(size.width * 0.16f, size.height * 0.34f)
                                        lineTo(size.width * 0.16f, size.height * 0.12f)
                                        moveTo(size.width * 0.16f, size.height * 0.34f)
                                        lineTo(size.width * 0.38f, size.height * 0.34f)
                                    }
                                    drawArc(
                                        color = palette.textSecondary,
                                        startAngle = -140f,
                                        sweepAngle = 290f,
                                        useCenter = false,
                                        topLeft = Offset(size.width * 0.14f, size.height * 0.14f),
                                        size = Size(size.width * 0.72f, size.height * 0.72f),
                                        style = stroke
                                    )
                                    drawPath(p, palette.textSecondary, style = stroke)
                                }
                                Text(
                                    text = resetLabel,
                                    color = palette.textSecondary,
                                    fontFamily = fonts.mono,
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 10.sp,
                                    maxLines = 1
                                )
                            }
                        }
                    }
                }

                Spacer(Modifier.height(10.dp))

                // Active Step / Prescription Start–Finish card
                when {
                    stepperCard != null && stepperCard.optBoolean("visible", false) -> {
                        val isPreviewTap = stepperCard.optBoolean("isPreviewTap", false)
                        HomeTargetCard(
                            kicker = stepperCard.optString("label", ""),
                            hasBounds = stepperCard.optBoolean("hasBounds", false),
                            startText = stepperCard.optString("startText", ""),
                            startSub = stepperCard.optString("startSub", ""),
                            finishText = stepperCard.optString("finishText", ""),
                            finishSub = stepperCard.optString("finishSub", ""),
                            fallbackText = "",
                            isPreview = isPreviewTap,
                            isEn = isEn,
                            onCardTap = if (isPreviewTap) {
                                { controller.stepPreviewSubStep(1) }
                            } else null,
                            onStartTap = { invokeStartPill(stepperCard, onOpenQuranStart) }
                        )
                    }
                    rxCard != null && rxCard.optBoolean("visible", false) -> {
                        HomeTargetCard(
                            kicker = rxCard.optString("kicker", ""),
                            hasBounds = rxCard.optBoolean("hasBounds", false),
                            startText = rxCard.optString("startText", ""),
                            startSub = rxCard.optString("startSub", ""),
                            finishText = rxCard.optString("finishText", ""),
                            finishSub = rxCard.optString("finishSub", ""),
                            fallbackText = if (rxCard.optBoolean("showText", true)) rxCard.optString("text", "") else "",
                            isPreview = rxCard.optBoolean("isPreviewBox", false),
                            isEn = isEn,
                            onCardTap = null,
                            onStartTap = { invokeStartPill(rxCard, onOpenQuranStart) }
                        )
                    }
                }

                // Conditional Log well with exact LOG header strip
                if (logBox != null && logBox.optBoolean("visible", false)) {
                    Spacer(Modifier.height(10.dp))
                    HomeLogWell(
                        logBox = logBox,
                        onOpenSchedule = onOpenSchedule,
                        onOpenBackup = onOpenBackup,
                        modifier = Modifier.weight(1f, fill = false)
                    )
                }
            }

            // Bottom action rows + Undo
            Column(
                modifier = Modifier.fillMaxWidth().padding(top = 8.dp),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                if (footer != null) {
                    HomeFooterActions(
                        footer = footer,
                        controller = controller
                    )
                }
                Spacer(Modifier.height(6.dp))
                val undoVisible = undo?.optBoolean("visible", false) == true
                val undoLabel = undo?.optString("label", "") ?: ""
                Box(
                    modifier = Modifier
                        .height(34.dp)
                        .fillMaxWidth(),
                    contentAlignment = Alignment.Center
                ) {
                    if (undoVisible && undoLabel.isNotBlank()) {
                        TactileSurfaceTap(
                            onClick = { controller.dispatchType("UNDO") },
                            isPrimary = false,
                            pressedScale = 0.95f,
                            pressedShiftY = 1.dp,
                            modifier = Modifier
                                .clip(RoundedCornerShape(999.dp))
                                .padding(horizontal = 14.dp, vertical = 6.dp)
                        ) {
                            Text(
                                text = undoLabel,
                                color = palette.textMuted,
                                fontFamily = fonts.mono,
                                fontWeight = FontWeight.Medium,
                                fontSize = 11.sp,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun HomeLiveClockText(controller: CoreUiController) {
    val palette = Rutinitas.colors
    val fonts = Rutinitas.fonts
    Text(
        text = controller.formatNativeClock(controller.liveNowMs),
        color = palette.textPrimary,
        fontFamily = fonts.mono,
        fontWeight = FontWeight.Bold,
        fontSize = 15.sp,
        maxLines = 1,
        softWrap = false
    )
}

@Composable
private fun HomeLiveContinuousProgressFill(
    controller: CoreUiController,
    isContinuous: Boolean
) {
    val palette = Rutinitas.colors
    val liveProgress = if (isContinuous) {
        controller.computeLiveContinuousProgress(controller.liveNowMs)
    } else {
        0f
    }
    Box(
        modifier = Modifier
            .fillMaxWidth(liveProgress.coerceIn(0f, 1f))
            .height(4.dp)
            .clip(RoundedCornerShape(999.dp))
            .background(palette.accent)
    )
}

@Composable
private fun HomeLiveTimerContent(controller: CoreUiController) {
    val palette = Rutinitas.colors
    val fonts = Rutinitas.fonts
    val liveTimerState = controller.computeLiveTimerState(controller.liveNowMs)
    val liveTimerExpired = liveTimerState.isExpired
    if (liveTimerState.labelVisible && liveTimerState.labelText.isNotBlank()) {
        Text(
            text = liveTimerState.labelText.uppercase(),
            color = if (liveTimerExpired) palette.accentText else palette.textMuted,
            fontFamily = fonts.mono,
            fontWeight = if (liveTimerExpired) FontWeight.Bold else FontWeight.SemiBold,
            fontSize = 10.sp,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
        )
        Spacer(Modifier.height(2.dp))
    }
    Text(
        text = liveTimerState.displayText,
        color = if (liveTimerExpired) palette.accentText else palette.textPrimary,
        fontFamily = fonts.mono,
        fontWeight = FontWeight.Bold,
        fontSize = 31.sp,
        letterSpacing = (-0.5).sp,
        maxLines = 1
    )
}

@Composable
private fun HomeTargetCard(
    kicker: String,
    hasBounds: Boolean,
    startText: String,
    startSub: String,
    finishText: String,
    finishSub: String,
    fallbackText: String,
    isPreview: Boolean,
    isEn: Boolean,
    onCardTap: (() -> Unit)?,
    onStartTap: () -> Unit
) {
    val palette = Rutinitas.colors
    val fonts = Rutinitas.fonts
    val shape = RoundedCornerShape(16.dp)
    val bg = palette.bgSurface
    val border = if (isPreview) palette.borderMid else palette.borderHairline

    val innerContent: @Composable () -> Unit = {
        Column(modifier = Modifier.fillMaxWidth()) {
            if (kicker.isNotBlank()) {
                Text(
                    text = kicker,
                    color = palette.accentText,
                    fontFamily = fonts.sans,
                    fontWeight = FontWeight.SemiBold,
                    fontSize = 11.sp,
                    letterSpacing = 0.2.sp,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis
                )
                Spacer(Modifier.height(10.dp))
            }
            if (hasBounds) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    // Start pill — tactile button that jumps directly to Qur'an Reader
                    TactileButton(
                        onClick = onStartTap,
                        isPrimary = false,
                        backgroundColor = palette.bgSubtle,
                        pressedBackgroundColor = palette.bgPress,
                        borderColor = palette.borderMid,
                        lipColor = palette.neutralShadow3d,
                        lipHeight = 2.dp,
                        cornerRadius = 10.dp,
                        minHeight = 62.dp,
                        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 10.dp),
                        modifier = Modifier.weight(1f)
                    ) {
                        Column(modifier = Modifier.fillMaxWidth()) {
                            Text(
                                text = if (isEn) "START" else "MULAI",
                                color = palette.textMuted,
                                fontFamily = fonts.mono,
                                fontWeight = FontWeight.Bold,
                                fontSize = 10.sp,
                                letterSpacing = 1.sp
                            )
                            Spacer(Modifier.height(3.dp))
                            Text(
                                text = startText,
                                color = palette.textPrimary,
                                fontFamily = fonts.sans,
                                fontWeight = FontWeight.Bold,
                                fontSize = 14.sp,
                                maxLines = 2,
                                overflow = TextOverflow.Ellipsis
                            )
                            if (startSub.isNotBlank()) {
                                Text(
                                    text = startSub,
                                    color = palette.textSecondary,
                                    fontFamily = fonts.sans,
                                    fontSize = 12.sp,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                            }
                        }
                    }
                    // Finish pill — primary ink border matching .sf-pill.is-finish
                    Column(
                        modifier = Modifier
                            .weight(1f)
                            .heightIn(min = 64.dp)
                            .clip(RoundedCornerShape(10.dp))
                            .background(palette.bgSubtle)
                            .border(BorderStroke(1.dp, palette.textPrimary), RoundedCornerShape(10.dp))
                            .padding(horizontal = 12.dp, vertical = 10.dp)
                    ) {
                        Text(
                            text = if (isEn) "FINISH" else "SELESAI",
                            color = palette.textPrimary,
                            fontFamily = fonts.mono,
                            fontWeight = FontWeight.Bold,
                            fontSize = 10.sp,
                            letterSpacing = 1.sp
                        )
                        Spacer(Modifier.height(3.dp))
                        Text(
                            text = finishText,
                            color = palette.textPrimary,
                            fontFamily = fonts.sans,
                            fontWeight = FontWeight.Bold,
                            fontSize = 14.sp,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis
                        )
                        if (finishSub.isNotBlank()) {
                            Text(
                                text = finishSub,
                                color = palette.textSecondary,
                                fontFamily = fonts.sans,
                                fontSize = 12.sp,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                    }
                }
            } else if (fallbackText.isNotBlank()) {
                Text(
                    text = fallbackText,
                    color = palette.textPrimary,
                    fontFamily = fonts.sans,
                    fontWeight = FontWeight.SemiBold,
                    fontSize = 14.sp,
                    lineHeight = 20.sp
                )
            }
        }
    }

    if (onCardTap != null) {
        TactileSurfaceTap(
            onClick = onCardTap,
            pressedScale = 0.985f,
            pressedShiftY = 1.5.dp,
            modifier = Modifier
                .fillMaxWidth()
                .clip(shape)
                .background(bg, shape)
                .border(BorderStroke(1.dp, border), shape)
                .padding(horizontal = 18.dp, vertical = 16.dp)
        ) {
            innerContent()
        }
    } else {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .clip(shape)
                .background(bg, shape)
                .border(BorderStroke(1.dp, border), shape)
                .padding(horizontal = 18.dp, vertical = 16.dp)
        ) {
            innerContent()
        }
    }
}

@Composable
private fun HomeLogWell(
    logBox: JSONObject,
    onOpenSchedule: () -> Unit,
    onOpenBackup: () -> Unit,
    modifier: Modifier = Modifier
) {
    val palette = Rutinitas.colors
    val fonts = Rutinitas.fonts
    val freezeBanner = logBox.optJSONObject("freezeBanner")
    val warnBanner = logBox.optJSONObject("scheduleWarnBanner")
    val showNote = logBox.optBoolean("showNote", false)
    val noteText = logBox.optString("noteText", "")
    val protocolText = logBox.optString("protocolText", "")

    Column(
        modifier = modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(3.dp))
            .background(palette.logWell)
            .border(BorderStroke(1.dp, palette.borderMid), RoundedCornerShape(3.dp))
    ) {
        // Exact .shell-log-head header bar
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .background(palette.logHead)
                .border(BorderStroke(0.5.dp, palette.borderHairline))
                .padding(horizontal = 13.dp, vertical = 6.dp)
        ) {
            Text(
                text = "LOG",
                color = palette.textMuted,
                fontFamily = fonts.mono,
                fontWeight = FontWeight.Bold,
                fontSize = 10.sp,
                letterSpacing = 1.sp
            )
        }
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 13.dp, vertical = 10.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            if (showNote && noteText.isNotBlank()) {
                Text(
                    text = noteText,
                    color = palette.textMuted,
                    fontFamily = fonts.sans,
                    fontSize = 12.sp,
                    lineHeight = 18.sp
                )
            }
            if (protocolText.isNotBlank()) {
                Text(
                    text = protocolText,
                    color = palette.textSecondary,
                    fontFamily = fonts.sans,
                    fontSize = 13.sp,
                    lineHeight = 19.sp
                )
            }
            if (freezeBanner != null && freezeBanner.optBoolean("visible", false)) {
                val reason = freezeBanner.optString("reasonText", "")
                val dayTxt = freezeBanner.optString("dayText", "")
                val isSabaqOnly = freezeBanner.optBoolean("isSabaqOnly", false)
                val isBackupBanner = dayTxt.contains("BACKUP", true) || dayTxt.contains("CADANG", true)
                val bannerShape = RoundedCornerShape(12.dp)
                // Only BACKUP banner navigates to System; Manzil/Sabqi repeat status is informational ONLY (matches index.html <div>)!
                val freezeContent: @Composable () -> Unit = {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(bannerShape)
                            .background(if (isSabaqOnly) palette.bgSubtle else palette.accentSoft, bannerShape)
                            .border(
                                BorderStroke(1.dp, if (isSabaqOnly) palette.borderMid else palette.accentBorder),
                                bannerShape
                            )
                            .padding(horizontal = 14.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Text(
                            text = reason,
                            color = palette.textPrimary,
                            fontFamily = fonts.mono,
                            fontWeight = FontWeight.SemiBold,
                            fontSize = 11.sp,
                            modifier = Modifier.weight(1f),
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis
                        )
                        if (dayTxt.isNotBlank()) {
                            Spacer(Modifier.width(8.dp))
                            Text(
                                text = dayTxt,
                                color = palette.accentText,
                                fontFamily = fonts.mono,
                                fontWeight = FontWeight.Medium,
                                fontSize = 11.sp
                            )
                        }
                    }
                }
                if (isBackupBanner) {
                    TactileSurfaceTap(
                        onClick = onOpenBackup,
                        pressedScale = 0.985f,
                        pressedShiftY = 1.dp,
                        isPrimary = false,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        freezeContent()
                    }
                } else {
                    freezeContent()
                }
            }
            if (warnBanner != null && warnBanner.optBoolean("visible", false)) {
                val warnShape = RoundedCornerShape(12.dp)
                TactileSurfaceTap(
                    onClick = onOpenSchedule,
                    pressedScale = 0.985f,
                    pressedShiftY = 1.5.dp,
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(warnShape)
                        .background(palette.bgSurface, warnShape)
                        .border(BorderStroke(1.dp, palette.borderStrong), warnShape)
                        .padding(horizontal = 14.dp, vertical = 10.dp)
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Text(
                            text = warnBanner.optString("text", ""),
                            color = palette.textPrimary,
                            fontFamily = fonts.mono,
                            fontWeight = FontWeight.SemiBold,
                            fontSize = 11.sp,
                            modifier = Modifier.weight(1f),
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis
                        )
                        val act = warnBanner.optString("actionText", "")
                        if (act.isNotBlank()) {
                            Spacer(Modifier.width(8.dp))
                            Text(
                                text = act,
                                color = palette.accentText,
                                fontFamily = fonts.mono,
                                fontWeight = FontWeight.Bold,
                                fontSize = 11.sp
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun HomeFooterActions(
    footer: JSONObject,
    controller: CoreUiController
) {
    val palette = Rutinitas.colors
    val mode = footer.optString("mode", "primary")
    val previewNav = footer.optJSONObject("previewNav")
    val primaryBtn = footer.optJSONObject("primaryButton")
    val prevBtn = footer.optJSONObject("primaryPrevButton")
    val nextBtn = footer.optJSONObject("primaryNextButton")
    val dawnGroup = footer.optJSONObject("dawnChoiceGroup")
    val gateGroup = footer.optJSONObject("gateActionGroup")

    Column(
        modifier = Modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        if (previewNav != null && previewNav.optBoolean("visible", false)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                TactileLabelButton(
                    text = previewNav.optString("prevLabel", "<"),
                    onClick = {
                        if (previewNav.optBoolean("prevIsStepLabel", false)) {
                            controller.stepPreviewSubStep(-1)
                        } else {
                            controller.stepActiveSpan(-1)
                        }
                    },
                    enabled = !previewNav.optBoolean("prevDisabled", true),
                    isPrimary = false,
                    fontSize = 12.sp,
                    minHeight = 42.dp,
                    modifier = Modifier.weight(1f)
                )
                TactileLabelButton(
                    text = previewNav.optString("nextLabel", ">"),
                    onClick = {
                        if (previewNav.optBoolean("nextIsStepLabel", false)) {
                            controller.stepPreviewSubStep(1)
                        } else {
                            controller.stepActiveSpan(1)
                        }
                    },
                    enabled = !previewNav.optBoolean("nextDisabled", true),
                    isPrimary = false,
                    fontSize = 12.sp,
                    minHeight = 42.dp,
                    modifier = Modifier.weight(1f)
                )
            }
        }

        when (mode) {
            // Exact index.html order: ULANGI (repeat) ABOVE SELESAI (pass)!
            "dawn_choice" -> {
                if (dawnGroup != null && dawnGroup.optBoolean("visible", false)) {
                    if (dawnGroup.optBoolean("repeatVisible", false)) {
                        TactileLabelButton(
                            text = dawnGroup.optString("repeatLabel", "ULANGI BESOK"),
                            onClick = { controller.dispatchType("DAWN_STEP_REPEAT") },
                            isPrimary = false,
                            fontSize = 12.sp,
                            minHeight = 44.dp,
                            contentColor = palette.textPrimary,
                            modifier = Modifier.fillMaxWidth()
                        )
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        val showPrev = dawnGroup.optBoolean("prevVisible", false)
                        val showNext = dawnGroup.optBoolean("nextVisible", false)
                        val showPass = dawnGroup.optBoolean("passVisible", false)
                        if (showPrev) {
                            TactileLabelButton(
                                text = dawnGroup.optString("prevLabel", "<"),
                                onClick = {
                                    when (dawnGroup.optString("prevAction", "none")) {
                                        "step_back" -> controller.dispatchType("STEP_BACK")
                                        "span_prev" -> controller.stepActiveSpan(-1)
                                    }
                                },
                                enabled = !dawnGroup.optBoolean("prevDisabled", false),
                                isPrimary = false,
                                fontSize = 12.sp,
                                minHeight = 48.dp,
                                modifier = Modifier.weight(1f)
                            )
                        }
                        if (showNext) {
                            TactileLabelButton(
                                text = ">",
                                onClick = { controller.stepActiveSpan(1) },
                                enabled = !dawnGroup.optBoolean("nextDisabled", false),
                                isPrimary = true,
                                fontSize = 14.sp,
                                minHeight = 48.dp,
                                modifier = Modifier.weight(1f)
                            )
                        } else if (showPass) {
                            TactileLabelButton(
                                text = dawnGroup.optString("passLabel", "SELESAI >"),
                                onClick = { controller.dispatchType("DAWN_STEP_PASS") },
                                enabled = !dawnGroup.optBoolean("passDisabled", false),
                                isPrimary = true,
                                fontSize = 13.sp,
                                minHeight = 48.dp,
                                modifier = Modifier.weight(1f)
                            )
                        }
                    }
                }
            }
            "gate" -> {
                if (gateGroup != null && gateGroup.optBoolean("visible", false)) {
                    TactileLabelButton(
                        text = gateGroup.optString("passLabel", "SABAQ SELESAI"),
                        onClick = {
                            controller.dispatch(
                                JSONObject().put("type", "GATE_DECISION").put("decisionType", "passed")
                            )
                        },
                        isPrimary = true,
                        fontSize = 13.sp,
                        minHeight = 48.dp,
                        modifier = Modifier.fillMaxWidth()
                    )
                    if (gateGroup.optBoolean("failVisible", false)) {
                        TactileLabelButton(
                            text = gateGroup.optString("failLabel", "ULANGI SABAQ BESOK"),
                            onClick = {
                                controller.dispatch(
                                    JSONObject().put("type", "GATE_DECISION").put("decisionType", "sabaq_repeat")
                                )
                            },
                            isPrimary = false,
                            fontSize = 12.sp,
                            minHeight = 44.dp,
                            contentColor = palette.textPrimary,
                            modifier = Modifier.fillMaxWidth()
                        )
                    }
                }
            }
            "gate_stopped" -> {
                TactileLabelButton(
                    text = primaryBtn?.optString("label", "TANDAI SELESAI") ?: "TANDAI SELESAI",
                    onClick = {
                        controller.dispatch(
                            JSONObject().put("type", "GATE_DECISION").put("decisionType", "stopped_done")
                        )
                    },
                    isPrimary = true,
                    fontSize = 13.sp,
                    minHeight = 48.dp,
                    modifier = Modifier.fillMaxWidth()
                )
            }
            else -> {
                val showPrev = prevBtn != null && prevBtn.optBoolean("visible", false)
                val showNext = nextBtn != null && nextBtn.optBoolean("visible", false)
                val showPrimary = primaryBtn != null && primaryBtn.optBoolean("visible", false)
                // Exact 50 | 50 split when 2 buttons are visible; full width when 1 button!
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    if (showPrev) {
                        TactileLabelButton(
                            text = prevBtn!!.optString("label", "<"),
                            onClick = {
                                when (prevBtn.optString("action", "none")) {
                                    "STEP_BACK" -> controller.dispatchType("STEP_BACK")
                                    "SPAN_PREV" -> controller.stepActiveSpan(-1)
                                }
                            },
                            enabled = !prevBtn.optBoolean("disabled", false),
                            isPrimary = false,
                            fontSize = 12.sp,
                            minHeight = 48.dp,
                            modifier = Modifier.weight(1f)
                        )
                    }
                    if (showPrimary) {
                        val action = primaryBtn!!.optString("action", "none")
                        TactileLabelButton(
                            text = primaryBtn.optString("label", ""),
                            onClick = {
                                if (action != "none") {
                                    controller.dispatchType(action)
                                }
                            },
                            enabled = !primaryBtn.optBoolean("disabled", false),
                            isPrimary = mode != "locked",
                            fontSize = 13.sp,
                            minHeight = 48.dp,
                            modifier = Modifier.weight(1f)
                        )
                    }
                    if (showNext) {
                        TactileLabelButton(
                            text = nextBtn!!.optString("label", ">"),
                            onClick = { controller.stepActiveSpan(1) },
                            enabled = !nextBtn.optBoolean("disabled", false),
                            isPrimary = true,
                            fontSize = 13.sp,
                            minHeight = 48.dp,
                            modifier = Modifier.weight(1f)
                        )
                    }
                }
            }
        }
    }
}

private fun invokeStartPill(
    card: JSONObject,
    onOpenQuranStart: (startPage: Int?, startSurah: Int?, startAyah: Int?) -> Unit
) {
    val pg = if (card.isNull("startPage")) null else card.optInt("startPage", 0).takeIf { it in 1..604 }
    val refObj = card.optJSONObject("startRef")
    val surah = refObj?.let {
        it.optInt("surah", 0).takeIf { n -> n in 1..114 }
            ?: it.optInt("s", 0).takeIf { n -> n in 1..114 }
    }
    val ayah = refObj?.let {
        it.optInt("ayah", 0).takeIf { n -> n >= 1 }
            ?: it.optInt("a", 0).takeIf { n -> n >= 1 }
    }
    onOpenQuranStart(pg, surah, ayah)
}
