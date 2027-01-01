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
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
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
private val TrailingEdgeSpring = spring<Float>(dampingRatio = 0.74f, stiffness = 260f)
private val HoldGlideSpring = spring<Float>(dampingRatio = 0.76f, stiffness = 520f)
private val ReselectBounceSpring = spring<Float>(dampingRatio = 0.58f, stiffness = 500f)
private val PressSquishTween = tween<Float>(durationMillis = 70, easing = TactilePressEase)
private val PressReleaseSpring = spring<Float>(dampingRatio = 0.78f, stiffness = 520f)

@Composable
fun FloatingBottomNav(
    activeTab: NavTab,
    isEn: Boolean,
    onSelect: (NavTab) -> Unit,
    modifier: Modifier = Modifier,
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

    val dockShape = RoundedCornerShape(999.dp)
    val innerPad = 6.dp
    val dockHeight = 58.dp
    val dragThresholdPx = with(density) { 4.dp.toPx() }
    val verticalCancelPx = with(density) { 56.dp.toPx() }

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
                        .padding(top = 24.dp, bottom = 10.dp, start = 16.dp, end = 16.dp)
                } else {
                    Modifier.padding(horizontal = 16.dp, vertical = 10.dp)
                }
            ),
        contentAlignment = Alignment.Center
    ) {
        // Plain Box instead of BoxWithConstraints (avoids wasted subcomposition!)
        Box(
            modifier = Modifier
                .widthIn(max = 480.dp)
                .fillMaxWidth()
                .height(dockHeight)
                .selectiveShadow(
                    elevation = 10.dp,
                    shape = dockShape,
                    palette = palette,
                    isAccentCapsule = false
                )
                .clip(dockShape)
                .background(palette.bgSurface, dockShape)
                .border(
                    BorderStroke(1.dp, if (palette.isDark) palette.borderMid else palette.borderHairline),
                    dockShape
                )
                .pointerInput(Unit) {
                    awaitEachGesture {
                        val rimDown = awaitFirstDown(requireUnconsumed = false)
                        rimDown.consume()
                    }
                }
                .padding(innerPad)
        ) {
            // Liquid dual-edge capsule positioned purely in layout + graphicsLayer (zero recomposition per frame)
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
                        val leftPx = (leftSlot * slotW).roundToInt()
                        val rightPx = ((rightSlot + 1f) * slotW).roundToInt()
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

                        // Rubbery cushion compression against outer dock walls instead of hard-stopping overshoot
                        val wallSquishX = 1f - (leftOverflow + rightOverflow) * 0.16f
                        val wallBulgeY = 1f + (leftOverflow + rightOverflow) * 0.12f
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
                    .selectiveShadow(
                        elevation = 4.dp,
                        shape = dockShape,
                        palette = palette,
                        isAccentCapsule = true
                    )
                    .clip(dockShape)
                    .background(palette.accent, dockShape)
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
                                                .coerceIn(0f, maxSlot.toFloat())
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
                        targetValue = if (isSelected) palette.accentInk else palette.textMuted,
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