package com.rutinitas.hafiz.ui.compose

import android.os.Build
import android.view.HapticFeedbackConstants
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlin.math.abs
import kotlin.math.roundToInt

enum class NavTab(val iconKind: String, val labelId: String, val labelEn: String) {
    HOME("home", "Beranda", "Home"),
    SCHEDULE("schedule", "Jadwal", "Schedule"),
    HIFZ("hifz", "Hafalan", "Hifz"),
    WORSHIP("worship", "Ibadah", "Worship"),
    SYSTEM("system", "Sistem", "System"),
    QURAN("quran", "Qur'an", "Qur'an")
}

private val LeadingEdgeSpring = spring<Float>(dampingRatio = 0.68f, stiffness = 680f)
private val TrailingEdgeSpring = spring<Float>(dampingRatio = 0.76f, stiffness = 330f)
private val HoldGlideSpring = spring<Float>(dampingRatio = 0.76f, stiffness = 520f)
private val ReselectBounceSpring = spring<Float>(dampingRatio = 0.58f, stiffness = 500f)
private val PressSquishTween = tween<Float>(durationMillis = 70, easing = TactilePressEase)
private val PressReleaseSpring = spring<Float>(dampingRatio = 0.78f, stiffness = 520f)
private val NavDockPillShape = RoundedCornerShape(999.dp)

@Composable
fun FloatingBottomNav(
    activeTab: NavTab,
    isEn: Boolean,
    onSelect: (NavTab) -> Unit,
    modifier: Modifier = Modifier,
    navBarStyle: String = "enamel",
    showFadeBackdrop: Boolean = true
) {
    val palette = Rutinitas.colors
    val tapFeedback = LocalTapFeedback.current
    val hostView = LocalView.current
    val density = LocalDensity.current
    val scope = rememberCoroutineScope()
    val tabs = remember { NavTab.entries }
    val activeIdx = tabs.indexOf(activeTab).coerceAtLeast(0)
    val maxSlot = (tabs.size - 1).coerceAtLeast(1)

    val latestActiveIdx by rememberUpdatedState(activeIdx)
    val latestOnSelect by rememberUpdatedState(onSelect)
    val latestTapFeedback by rememberUpdatedState(tapFeedback)

    val dockShape = NavDockPillShape
    val innerPad = 4.dp
    val dockHeight = 56.dp
    val dragThresholdPx = with(density) { 4.dp.toPx() }
    val verticalCancelPx = with(density) { 56.dp.toPx() }
    val maxEdgeTravelPx = with(density) { 2.8.dp.toPx() }
    val maxDockRecoilPx = with(density) { 2.4.dp.toPx() }
    val capsuleLipPx = with(density) {
        if (navBarStyle == "classic" || navBarStyle == "enamel") 1.5.dp.toPx() else 0f
    }

    val dockBrush = remember(palette, navBarStyle) {
        when (navBarStyle) {
            "glass" -> Brush.verticalGradient(
                listOf(
                    palette.bgSurface.copy(alpha = if (palette.isDark) 0.78f else 0.80f),
                    palette.bgSurface.copy(alpha = if (palette.isDark) 0.88f else 0.91f)
                )
            )
            "enamel" -> Brush.verticalGradient(
                listOf(
                    palette.bgSurface.copy(alpha = if (palette.isDark) 0.94f else 0.96f),
                    palette.bgSurface
                )
            )
            "tonal" -> SolidColor(palette.bgSurface.copy(alpha = 0.96f))
            else -> SolidColor(palette.bgSurface)
        }
    }
    val dockBorderBrush = remember(palette, navBarStyle) {
        when (navBarStyle) {
            "glass" -> Brush.verticalGradient(
                listOf(
                    Color.White.copy(alpha = if (palette.isDark) 0.22f else 0.92f),
                    palette.borderMid.copy(alpha = if (palette.isDark) 0.45f else 0.65f)
                )
            )
            "enamel" -> Brush.verticalGradient(
                listOf(
                    Color.White.copy(alpha = if (palette.isDark) 0.14f else 0.85f),
                    if (palette.isDark) palette.borderMid else palette.borderHairline
                )
            )
            else -> SolidColor(if (palette.isDark) palette.borderMid else palette.borderHairline)
        }
    }
    val capsuleBrush = remember(palette, navBarStyle) {
        when (navBarStyle) {
            "glass" -> Brush.verticalGradient(
                listOf(
                    palette.accent.copy(alpha = 0.84f),
                    palette.accent.copy(alpha = 0.95f)
                )
            )
            "enamel" -> Brush.verticalGradient(
                if (palette.isDark) {
                    listOf(Color(0xFF6ECEA4), palette.accent)
                } else {
                    listOf(Color(0xFF1A8266), palette.accent)
                }
            )
            "tonal" -> SolidColor(palette.accentSoft)
            else -> SolidColor(palette.accent)
        }
    }
    val capsuleBorderBrush = remember(palette, navBarStyle) {
        when (navBarStyle) {
            "glass" -> Brush.verticalGradient(
                listOf(
                    Color.White.copy(alpha = if (palette.isDark) 0.34f else 0.52f),
                    Color.White.copy(alpha = 0.08f)
                )
            )
            "enamel" -> Brush.verticalGradient(
                listOf(
                    Color.White.copy(alpha = if (palette.isDark) 0.18f else 0.14f),
                    Color.Transparent
                )
            )
            "tonal" -> SolidColor(palette.accentBorder)
            else -> null
        }
    }
    val capsuleLipColor = remember(palette, navBarStyle) {
        when (navBarStyle) {
            "enamel" -> palette.accentShadow3d.copy(alpha = if (palette.isDark) 0.38f else 0.45f)
            "classic" -> palette.accentShadow3d.copy(alpha = 0.55f)
            else -> Color.Transparent
        }
    }
    val selectedIconColor = if (navBarStyle == "tonal") palette.accentText else palette.accentInk

    // Dual-spring "liquid stretch" edges in normalized slot units [0 .. tabs.size - 1].
    val startEdge = remember { Animatable(activeIdx.toFloat()) }
    val endEdge = remember { Animatable(activeIdx.toFloat()) }
    val reselectAnim = remember { Animatable(0f) }

    var prevTargetIdx by remember { mutableIntStateOf(activeIdx) }
    var hasInitializedCapsule by remember { mutableStateOf(false) }
    var isScrubbing by remember { mutableStateOf(false) }
    var dragPreviewIdx by remember { mutableIntStateOf(activeIdx) }
    var pressedSlot by remember { mutableIntStateOf(-1) }
    var reselectPulse by remember { mutableIntStateOf(0) }

    val visualActiveIdx = if (isScrubbing) dragPreviewIdx else activeIdx

    LaunchedEffect(reselectPulse) {
        if (reselectPulse == 0) return@LaunchedEffect
        reselectAnim.animateTo(1f, tween(durationMillis = 65, easing = TactilePressEase))
        reselectAnim.animateTo(0f, ReselectBounceSpring)
    }

    LaunchedEffect(activeIdx, isScrubbing) {
        if (isScrubbing) return@LaunchedEffect
        val target = activeIdx.toFloat()
        if (!hasInitializedCapsule) {
            hasInitializedCapsule = true
            prevTargetIdx = activeIdx
            if (abs(startEdge.value - target) > 0.001f || abs(endEdge.value - target) > 0.001f) {
                startEdge.snapTo(target)
                endEdge.snapTo(target)
            }
            return@LaunchedEffect
        }
        val currentCenter = (startEdge.value + endEdge.value) * 0.5f
        val needsSettle = abs(startEdge.value - target) > 0.001f ||
                abs(endEdge.value - target) > 0.001f ||
                activeIdx != prevTargetIdx
        if (!needsSettle) return@LaunchedEffect
        val movingRight = if (activeIdx != prevTargetIdx && abs(currentCenter - prevTargetIdx) < 0.05f) {
            activeIdx > prevTargetIdx
        } else {
            target >= currentCenter
        }
        prevTargetIdx = activeIdx
        val startSpec = if (movingRight) TrailingEdgeSpring else LeadingEdgeSpring
        val endSpec = if (movingRight) LeadingEdgeSpring else TrailingEdgeSpring
        launch { startEdge.animateTo(target, startSpec) }
        launch { endEdge.animateTo(target, endSpec) }
    }

    val backdropBrush = remember(palette.bgPure, showFadeBackdrop) {
        if (!showFadeBackdrop) {
            null
        } else {
            Brush.verticalGradient(
                0.0f to Color.Transparent,
                0.38f to palette.bgPure.copy(alpha = 0.70f),
                0.76f to palette.bgPure.copy(alpha = 0.94f),
                1.0f to palette.bgPure
            )
        }
    }

    Box(
        modifier = modifier
            .fillMaxWidth()
            .then(
                if (backdropBrush != null) {
                    Modifier
                        .background(backdropBrush)
                        .padding(top = 24.dp)
                } else {
                    Modifier
                }
            ),
        contentAlignment = Alignment.Center
    ) {
        // Swallow all unconsumed touches across the dock zone (pill + 16.dp side & 10.dp bottom margins).
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .pointerInput(Unit) {
                    awaitEachGesture {
                        val down = awaitFirstDown(requireUnconsumed = false)
                        down.consume()
                        while (true) {
                            val event = awaitPointerEvent()
                            val anyPressed = event.changes.any { it.pressed }
                            event.changes.forEach { it.consume() }
                            if (!anyPressed) break
                        }
                    }
                }
                .padding(
                    start = 16.dp,
                    end = 16.dp,
                    top = if (backdropBrush != null) 0.dp else 10.dp,
                    bottom = 10.dp
                ),
            contentAlignment = Alignment.Center
        ) {
        // Plain Box instead of BoxWithConstraints (avoids wasted subcomposition!)
        Box(
            modifier = Modifier
                .widthIn(max = 480.dp)
                .fillMaxWidth()
                .height(dockHeight)
                .graphicsLayer {
                    val rawLeft = minOf(startEdge.value, endEdge.value)
                    val rawRight = maxOf(startEdge.value, endEdge.value)
                    val rawLeftOver = (-rawLeft).coerceAtLeast(0f)
                    val rawRightOver = (rawRight - maxSlot.toFloat()).coerceAtLeast(0f)
                    val leftRecoil = if (rawLeftOver > 0f) {
                        maxDockRecoilPx * (rawLeftOver / (rawLeftOver + 0.08f))
                    } else 0f
                    val rightRecoil = if (rawRightOver > 0f) {
                        maxDockRecoilPx * (rawRightOver / (rawRightOver + 0.08f))
                    } else 0f
                    translationX = rightRecoil - leftRecoil
                }
                .selectiveShadow(
                    elevation = 10.dp,
                    shape = dockShape,
                    palette = palette,
                    isAccentCapsule = false
                )
                .clip(dockShape)
                .background(dockBrush, dockShape)
                .border(BorderStroke(1.dp, dockBorderBrush), dockShape)
                .pointerInput(Unit) {
                    awaitEachGesture {
                        val rimDown = awaitFirstDown(requireUnconsumed = false)
                        rimDown.consume()
                        while (true) {
                            val event = awaitPointerEvent()
                            val anyPressed = event.changes.any { it.pressed }
                            event.changes.forEach { it.consume() }
                            if (!anyPressed) break
                        }
                    }
                }
                .padding(innerPad)
        ) {
            // Liquid dual-edge capsule positioned purely in layout + graphicsLayer (zero per-frame shadow re-raster)
            Box(
                modifier = Modifier
                    .fillMaxHeight()
                    .layout { measurable, constraints ->
                        val slotW = constraints.maxWidth.toFloat() / tabs.size
                        val rawStart = startEdge.value
                        val rawEnd = endEdge.value
                        val rawLeft = minOf(rawStart, rawEnd)
                        val rawRight = maxOf(rawStart, rawEnd)
                        val leftSlot = rawLeft.coerceIn(0f, maxSlot.toFloat())
                        val rightSlot = rawRight.coerceIn(leftSlot, maxSlot.toFloat())
                        // Smooth elastic travel into the 4.dp inner cushion (paired with whole-dock recoil).
                        val rawLeftOver = (-rawLeft).coerceAtLeast(0f)
                        val rawRightOver = (rawRight - maxSlot.toFloat()).coerceAtLeast(0f)
                        val leftTravelPx = if (rawLeftOver > 0f) {
                            maxEdgeTravelPx * (rawLeftOver / (rawLeftOver + 0.06f))
                        } else 0f
                        val rightTravelPx = if (rawRightOver > 0f) {
                            maxEdgeTravelPx * (rawRightOver / (rawRightOver + 0.06f))
                        } else 0f
                        val leftPx = (leftSlot * slotW - leftTravelPx).roundToInt()
                        val rightPx = ((rightSlot + 1f) * slotW + rightTravelPx).roundToInt()
                        val capsuleW = (rightPx - leftPx).coerceAtLeast(slotW.roundToInt())
                        val placeable = measurable.measure(
                            Constraints.fixed(width = capsuleW, height = constraints.maxHeight)
                        )
                        layout(constraints.maxWidth, constraints.maxHeight) {
                            placeable.place(leftPx, 0)
                        }
                    }
                    .graphicsLayer {
                        val rawLeft = minOf(startEdge.value, endEdge.value)
                        val rawRight = maxOf(startEdge.value, endEdge.value)
                        val leftOverflow = (-rawLeft).coerceIn(0f, 0.35f)
                        val rightOverflow = (rawRight - maxSlot.toFloat()).coerceIn(0f, 0.35f)
                        val pulse = reselectAnim.value

                        val wallSquishX = 1f - (leftOverflow + rightOverflow) * 0.05f
                        val wallBulgeY = 1f + (leftOverflow + rightOverflow) * 0.03f
                        val pulseScaleX = 1f + 0.09f * pulse
                        val pulseScaleY = 1f - 0.09f * pulse

                        transformOrigin = when {
                            leftOverflow > 0f -> TransformOrigin(0f, 0.5f)
                            rightOverflow > 0f -> TransformOrigin(1f, 0.5f)
                            visualActiveIdx == 0 && abs(pulse) > 0.001f -> TransformOrigin(0f, 0.5f)
                            visualActiveIdx == maxSlot && abs(pulse) > 0.001f -> TransformOrigin(1f, 0.5f)
                            else -> TransformOrigin.Center
                        }
                        scaleX = wallSquishX * pulseScaleX
                        scaleY = wallBulgeY * pulseScaleY
                    }
                    .then(
                        if (capsuleLipPx > 0f) {
                            Modifier.drawBehind {
                                val r = size.height * 0.5f
                                drawRoundRect(
                                    color = capsuleLipColor,
                                    topLeft = Offset(0f, capsuleLipPx),
                                    size = size,
                                    cornerRadius = CornerRadius(r, r)
                                )
                            }
                        } else Modifier
                    )
                    .clip(dockShape)
                    .background(capsuleBrush, dockShape)
                    .then(
                        if (capsuleBorderBrush != null) {
                            Modifier.border(BorderStroke(1.dp, capsuleBorderBrush), dockShape)
                        } else Modifier
                    )
            )

            // Unified press / hold / drag-scrub tracker (zero touchSlop dead-zone & zero click/drag conflict)
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .fillMaxHeight()
                    .pointerInput(tabs.size) {
                        fun slotFloatForX(x: Float): Float {
                            val safeW = size.width.toFloat().coerceAtLeast(1f)
                            return (x.coerceIn(0f, safeW) / (safeW / tabs.size) - 0.5f)
                                .coerceIn(0f, maxSlot.toFloat())
                        }

                        fun fireBoundaryTick() {
                            val hapticCode = if (Build.VERSION.SDK_INT >= 27) {
                                HapticFeedbackConstants.TEXT_HANDLE_MOVE
                            } else {
                                HapticFeedbackConstants.CLOCK_TICK
                            }
                            hostView.performHapticFeedback(
                                hapticCode,
                                HapticFeedbackConstants.FLAG_IGNORE_VIEW_SETTING
                            )
                        }

                        awaitEachGesture {
                            val down = awaitFirstDown(requireUnconsumed = false)
                            down.consume()
                            val pointerId = down.id
                            val downAtMs = System.currentTimeMillis()
                            val downSlotF = slotFloatForX(down.position.x)
                            val downSlot = downSlotF.roundToInt().coerceIn(0, maxSlot)

                            pressedSlot = downSlot
                            dragPreviewIdx = downSlot
                            var lastScrubSlot = downSlot
                            var localScrubbing = false
                            var movedIntoDrag = false
                            var lastPos: Offset = down.position
                            var released = false
                            var glideJob: Job? = null

                            // Short hold grabs the pill immediately to the finger's slot (screen stays unchanged!)
                            val holdJob = scope.launch {
                                delay(60L)
                                if (!localScrubbing) {
                                    localScrubbing = true
                                    isScrubbing = true
                                    dragPreviewIdx = downSlot
                                    lastScrubSlot = downSlot
                                    if (downSlot != latestActiveIdx) {
                                        fireBoundaryTick()
                                        glideJob?.cancel()
                                        val target = downSlot.toFloat()
                                        val center = (startEdge.value + endEdge.value) * 0.5f
                                        val movingRight = target >= center
                                        val startSpec = if (movingRight) TrailingEdgeSpring else HoldGlideSpring
                                        val endSpec = if (movingRight) HoldGlideSpring else TrailingEdgeSpring
                                        glideJob = scope.launch {
                                            launch { startEdge.animateTo(target, startSpec) }
                                            launch { endEdge.animateTo(target, endSpec) }
                                        }
                                    }
                                }
                            }

                            try {
                                while (true) {
                                    val event = awaitPointerEvent()
                                    val change = event.changes.firstOrNull { it.id == pointerId } ?: break
                                    lastPos = change.position
                                    if (!change.pressed) {
                                        change.consume()
                                        released = true
                                        break
                                    }

                                    val dx = abs(lastPos.x - down.position.x)
                                    val outVertically = lastPos.y < -verticalCancelPx || lastPos.y > size.height + verticalCancelPx

                                    if (!movedIntoDrag && dx > dragThresholdPx && !outVertically) {
                                        movedIntoDrag = true
                                        holdJob.cancel()
                                        if (!localScrubbing) {
                                            localScrubbing = true
                                            isScrubbing = true
                                        }
                                    }

                                    if (localScrubbing && !outVertically) {
                                        change.consume()
                                        val slotF = slotFloatForX(lastPos.x)
                                        val slot = slotF.roundToInt().coerceIn(0, maxSlot)
                                        pressedSlot = slot
                                        if (movedIntoDrag) {
                                            glideJob?.cancel()
                                            val movingRight = slotF >= (startEdge.value + endEdge.value) * 0.5f
                                            val lead = (slotF + if (movingRight) 0.16f else -0.16f)
                                                .coerceIn(-0.08f, maxSlot.toFloat() + 0.08f)
                                            glideJob = scope.launch {
                                                if (movingRight) {
                                                    startEdge.snapTo(slotF)
                                                    endEdge.snapTo(lead)
                                                } else {
                                                    startEdge.snapTo(lead)
                                                    endEdge.snapTo(slotF)
                                                }
                                            }
                                        }
                                        if (slot != lastScrubSlot) {
                                            lastScrubSlot = slot
                                            dragPreviewIdx = slot
                                            fireBoundaryTick()
                                        }
                                    } else if (outVertically) {
                                        pressedSlot = -1
                                    }
                                }
                            } finally {
                                holdJob.cancel()
                                glideJob?.cancel()
                            }

                            val elapsed = System.currentTimeMillis() - downAtMs
                            val holdLeft = (70L - elapsed).coerceAtLeast(0L)
                            if (holdLeft > 0L) {
                                scope.launch {
                                    delay(holdLeft)
                                    pressedSlot = -1
                                }
                            } else {
                                pressedSlot = -1
                            }

                            val outVerticallyOnEnd = lastPos.y < -verticalCancelPx || lastPos.y > size.height + verticalCancelPx
                            if (released && !outVerticallyOnEnd) {
                                val targetIdx = if (localScrubbing) {
                                    slotFloatForX(lastPos.x).roundToInt().coerceIn(0, maxSlot)
                                } else {
                                    downSlot
                                }
                                val targetTab = tabs[targetIdx]
                                val currentIdx = latestActiveIdx
                                if (targetIdx == currentIdx) {
                                    latestTapFeedback(true)
                                    reselectPulse += 1
                                } else {
                                    latestTapFeedback(targetTab == NavTab.QURAN)
                                    latestOnSelect(targetTab)
                                }
                            }
                            isScrubbing = false
                        }
                    }
            ) {
                tabs.forEachIndexed { idx, tab ->
                    val isSelected = idx == visualActiveIdx
                    val isPressed = idx == pressedSlot

                    // Active icon settle pop on tab switch: 0.93f -> 1.04f -> 1.0f
                    val settlePop = remember { Animatable(1f) }
                    var hasInitializedPop by remember { mutableStateOf(false) }
                    LaunchedEffect(isSelected) {
                        if (!hasInitializedPop) {
                            hasInitializedPop = true
                            return@LaunchedEffect
                        }
                        if (isSelected) {
                            settlePop.snapTo(0.93f)
                            settlePop.animateTo(1.04f, tween(durationMillis = 110, easing = SharedAxisEase))
                            settlePop.animateTo(1.0f, spring(dampingRatio = 0.72f, stiffness = 500f))
                        } else {
                            settlePop.animateTo(1.0f, tween(durationMillis = 140))
                        }
                    }

                    // Active icon reselect bounce: 0.90f -> 1.12f -> 1.0f
                    val reselectIconPop = remember { Animatable(1f) }
                    LaunchedEffect(reselectPulse) {
                        if (reselectPulse == 0 || idx != latestActiveIdx) return@LaunchedEffect
                        reselectIconPop.snapTo(0.90f)
                        reselectIconPop.animateTo(1.12f, tween(durationMillis = 95, easing = SharedAxisEase))
                        reselectIconPop.animateTo(1.0f, spring(dampingRatio = 0.62f, stiffness = 480f))
                    }

                    val pressScale by animateFloatAsState(
                        targetValue = if (isPressed) 0.90f else 1f,
                        animationSpec = if (isPressed) PressSquishTween else PressReleaseSpring,
                        label = "nav_press_squish"
                    )
                    val iconTint by animateColorAsState(
                        targetValue = if (isSelected) selectedIconColor else palette.textMuted,
                        animationSpec = tween(durationMillis = 180, easing = SharedAxisEase),
                        label = "nav_icon_tint"
                    )

                    val desc = if (isEn) tab.labelEn else tab.labelId
                    Box(
                        modifier = Modifier
                            .weight(1f)
                            .fillMaxHeight()
                            .clip(dockShape)
                            .semantics {
                                role = Role.Tab
                                contentDescription = desc
                                selected = isSelected
                                onClick {
                                    if (idx == latestActiveIdx) {
                                        latestTapFeedback(true)
                                        reselectPulse += 1
                                    } else {
                                        latestTapFeedback(tab == NavTab.QURAN)
                                        latestOnSelect(tab)
                                    }
                                    true
                                }
                            },
                        contentAlignment = Alignment.Center
                    ) {
                        NavIcon(
                            kind = tab.iconKind,
                            tint = iconTint,
                            modifier = Modifier
                                .size(21.dp)
                                .graphicsLayer {
                                    val combined = pressScale * settlePop.value * reselectIconPop.value
                                    scaleX = combined
                                    scaleY = combined
                                }
                        )
                    }
                }
            }
        }
        }
    }
}