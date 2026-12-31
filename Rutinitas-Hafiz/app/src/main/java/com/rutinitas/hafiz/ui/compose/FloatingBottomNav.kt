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
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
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
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.dp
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

private val LeadingEdgeSpring = spring<Float>(dampingRatio = 0.82f, stiffness = 620f)
private val TrailingEdgeSpring = spring<Float>(dampingRatio = 0.82f, stiffness = 280f)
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
    val scope = rememberCoroutineScope()
    val tabs = remember { NavTab.entries }
    val activeIdx = tabs.indexOf(activeTab).coerceAtLeast(0)
    val latestOnSelect by rememberUpdatedState(onSelect)
    val latestTapFeedback by rememberUpdatedState(tapFeedback)

    val dockShape = RoundedCornerShape(999.dp)
    val innerPad = 6.dp
    val dockHeight = 58.dp

    // Dual-spring "liquid stretch" edges in normalized slot units [0 .. tabs.size - 1].
    val startEdge = remember { Animatable(activeIdx.toFloat()) }
    val endEdge = remember { Animatable(activeIdx.toFloat()) }
    var prevTargetIdx by remember { mutableIntStateOf(activeIdx) }
    var hasInitializedCapsule by remember { mutableStateOf(false) }
    var isDragging by remember { mutableStateOf(false) }
    var dragPreviewIdx by remember { mutableIntStateOf(activeIdx) }

    val visualActiveIdx = if (isDragging) dragPreviewIdx else activeIdx

    LaunchedEffect(activeIdx, isDragging) {
        if (isDragging) return@LaunchedEffect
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
        BoxWithConstraints(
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
                .padding(innerPad)
        ) {
            val maxSlot = (tabs.size - 1).coerceAtLeast(1)

            // Liquid dual-edge capsule positioned purely in the layout phase (zero recomposition per frame!)
            Box(
                modifier = Modifier
                    .fillMaxHeight()
                    .layout { measurable, constraints ->
                        val slotW = constraints.maxWidth.toFloat() / tabs.size
                        val rawStart = startEdge.value
                        val rawEnd = endEdge.value
                        val leftSlot = minOf(rawStart, rawEnd).coerceIn(0f, maxSlot.toFloat())
                        val rightSlot = maxOf(rawStart, rawEnd).coerceIn(leftSlot, maxSlot.toFloat())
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
                    .selectiveShadow(
                        elevation = 4.dp,
                        shape = dockShape,
                        palette = palette,
                        isAccentCapsule = true
                    )
                    .clip(dockShape)
                    .background(palette.accent, dockShape)
            )

            // Nav items row + optional horizontal drag-scrub with TextHandleMove haptics
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .fillMaxHeight()
                    .pointerInput(tabs.size) {
                        var lastScrubSlot = -1
                        var currentPosX = 0f
                        detectHorizontalDragGestures(
                            onDragStart = { offset ->
                                val w = size.width.toFloat().coerceAtLeast(1f)
                                isDragging = true
                                currentPosX = offset.x.coerceIn(0f, w)
                                val slotF = (currentPosX / (w / tabs.size) - 0.5f)
                                    .coerceIn(0f, maxSlot.toFloat())
                                val slot = slotF.roundToInt().coerceIn(0, maxSlot)
                                lastScrubSlot = slot
                                dragPreviewIdx = slot
                                scope.launch {
                                    startEdge.snapTo(slotF)
                                    endEdge.snapTo(slotF)
                                }
                            },
                            onDragCancel = {
                                isDragging = false
                                lastScrubSlot = -1
                            },
                            onDragEnd = {
                                val targetIdx = dragPreviewIdx.coerceIn(0, maxSlot)
                                val tab = tabs[targetIdx]
                                lastScrubSlot = -1
                                latestTapFeedback(tab == NavTab.QURAN || targetIdx == activeIdx)
                                latestOnSelect(tab)
                                // Single directional spring settle runs via LaunchedEffect(activeIdx, isDragging)
                                // once isDragging resets to false (avoids double-animation & QURAN slot stranding).
                                isDragging = false
                            },
                            onHorizontalDrag = { change, dragAmount ->
                                change.consume()
                                val w = size.width.toFloat().coerceAtLeast(1f)
                                currentPosX = (currentPosX + dragAmount).coerceIn(0f, w)
                                val slotF = (currentPosX / (w / tabs.size) - 0.5f)
                                    .coerceIn(0f, maxSlot.toFloat())
                                val slot = slotF.roundToInt().coerceIn(0, maxSlot)
                                val movingRight = slotF >= (startEdge.value + endEdge.value) * 0.5f
                                scope.launch {
                                    val lead = (slotF + if (movingRight) 0.16f else -0.16f).coerceIn(0f, maxSlot.toFloat())
                                    if (movingRight) {
                                        startEdge.snapTo(slotF)
                                        endEdge.snapTo(lead)
                                    } else {
                                        startEdge.snapTo(lead)
                                        endEdge.snapTo(slotF)
                                    }
                                }
                                if (slot != lastScrubSlot) {
                                    lastScrubSlot = slot
                                    dragPreviewIdx = slot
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
                            }
                        )
                    }
            ) {
                tabs.forEachIndexed { idx, tab ->
                    val isSelected = idx == visualActiveIdx
                    val interaction = remember { MutableInteractionSource() }
                    val pressedBySource by interaction.collectIsPressedAsState()
                    var fastTapHold by remember { mutableStateOf(false) }
                    LaunchedEffect(pressedBySource) {
                        if (pressedBySource) {
                            fastTapHold = true
                        } else if (fastTapHold) {
                            delay(70L)
                            fastTapHold = false
                        }
                    }
                    val isPressed = pressedBySource || fastTapHold

                    // Active icon settle pop: 0.93f -> 1.04f -> 1.0f (skip initial mount so icon doesn't bounce on open)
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
                                contentDescription = desc
                                selected = isSelected
                            }
                            .clickable(
                                interactionSource = interaction,
                                indication = null,
                                role = Role.Tab,
                                onClick = {
                                    tapFeedback(isSelected || tab == NavTab.QURAN)
                                    onSelect(tab)
                                }
                            ),
                        contentAlignment = Alignment.Center
                    ) {
                        NavIcon(
                            kind = tab.iconKind,
                            tint = iconTint,
                            modifier = Modifier
                                .size(21.dp)
                                .graphicsLayer {
                                    val combined = pressScale * settlePop.value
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
