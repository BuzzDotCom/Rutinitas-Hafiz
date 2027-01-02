package com.rutinitas.hafiz.ui.compose

import android.os.Build
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.MutableTransitionState
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.waitForUpOrCancellation
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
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
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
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
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.PlatformTextStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.LineHeightStyle
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntRect
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.Velocity
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.window.Popup
import androidx.compose.ui.window.PopupPositionProvider
import androidx.compose.ui.window.PopupProperties
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

val TactileReleaseEase = CubicBezierEasing(0.22f, 1f, 0.36f, 1f)
val TactilePressEase = CubicBezierEasing(0.2f, 0.8f, 0.3f, 1f)
val SharedAxisEase = CubicBezierEasing(0.22f, 1f, 0.36f, 1f)
private val PillShape = RoundedCornerShape(999.dp)

/**
 * Selective emerald-tinted soft shadow for floating surfaces only (nav dock, active capsule, modals, dropdowns).
 * Light mode uses API 28+ colored ambient/spot shadows with graceful fallback on API 24–27.
 * Dark mode relies on tonal surface lift + 1.dp hairline borders rather than heavy shadows.
 */
fun Modifier.selectiveShadow(
    elevation: Dp,
    shape: Shape,
    palette: RutinitasPalette,
    isAccentCapsule: Boolean = false
): Modifier {
    if (palette.isDark || elevation <= 0.dp) {
        return this
    }
    return if (Build.VERSION.SDK_INT >= 28) {
        val ambient = if (isAccentCapsule) {
            Color(0xFF15745A).copy(alpha = 0.28f)
        } else {
            Color(0xFF15745A).copy(alpha = 0.16f)
        }
        val spot = if (isAccentCapsule) {
            Color(0xFF0B4937).copy(alpha = 0.36f)
        } else {
            Color(0xFF0B4937).copy(alpha = 0.22f)
        }
        this.shadow(
            elevation = elevation,
            shape = shape,
            clip = false,
            ambientColor = ambient,
            spotColor = spot
        )
    } else {
        this.shadow(
            elevation = elevation,
            shape = shape,
            clip = false
        )
    }
}

/**
 * Gentle upward modal entrance (10% height slide + scrim fade) running on GPU layers.
 */
@Composable
fun ModalTransitionContainer(
    scrimColor: Color,
    contentAlignment: Alignment,
    onScrimClick: (() -> Unit)? = null,
    modifier: Modifier = Modifier,
    content: @Composable () -> Unit
) {
    val visibleState = remember { MutableTransitionState(false).apply { targetState = true } }
    Box(
        modifier = modifier.fillMaxSize(),
        contentAlignment = contentAlignment
    ) {
        AnimatedVisibility(
            visibleState = visibleState,
            enter = fadeIn(tween(durationMillis = 190, easing = SharedAxisEase)),
            exit = fadeOut(tween(durationMillis = 140, easing = SharedAxisEase))
        ) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(scrimColor)
                    .then(
                        if (onScrimClick != null) {
                            Modifier.clickable(
                                interactionSource = remember { MutableInteractionSource() },
                                indication = null,
                                onClick = onScrimClick
                            )
                        } else {
                            Modifier
                        }
                    )
            )
        }
        AnimatedVisibility(
            visibleState = visibleState,
            enter = slideInVertically(
                animationSpec = tween(durationMillis = 240, easing = SharedAxisEase),
                initialOffsetY = { fullH -> (fullH * 0.10f).toInt() }
            ) + fadeIn(tween(durationMillis = 200, easing = SharedAxisEase)),
            exit = slideOutVertically(
                animationSpec = tween(durationMillis = 150, easing = SharedAxisEase),
                targetOffsetY = { fullH -> (fullH * 0.06f).toInt() }
            ) + fadeOut(tween(durationMillis = 140, easing = SharedAxisEase))
        ) {
            content()
        }
    }
}

/**
 * Guarantees a crisp minimum tactile press pulse even on ultra-fast taps
 * (matches main.js [data-tactile-pressed="1"] feel).
 */
@Composable
fun rememberTactilePressState(): Pair<Boolean, Modifier> {
    var pressed by remember { mutableStateOf(false) }
    var downAtMs by remember { mutableStateOf(0L) }
    val scope = rememberCoroutineScope()
    val mod = Modifier.pointerInput(Unit) {
        awaitEachGesture {
            awaitFirstDown(requireUnconsumed = false)
            downAtMs = System.currentTimeMillis()
            pressed = true
            waitForUpOrCancellation()
            val elapsed = System.currentTimeMillis() - downAtMs
            val holdLeft = (90L - elapsed).coerceAtLeast(0L)
            if (holdLeft > 0L) {
                scope.launch {
                    delay(holdLeft)
                    pressed = false
                }
            } else {
                pressed = false
            }
        }
    }
    return Pair(pressed, mod)
}

/**
 * 3D bottom-lip tactile button matching home.css / modals-nav.css active press physics.
 * Fires tactile sound/haptic immediately and keeps press dip visible even on fast taps.
 */
@Composable
fun TactileButton(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    isPrimary: Boolean = true,
    backgroundColor: Color = if (isPrimary) Rutinitas.colors.accent else Rutinitas.colors.bgSurface,
    pressedBackgroundColor: Color = if (isPrimary) Rutinitas.colors.accentPressBg else Rutinitas.colors.bgPress,
    borderColor: Color = if (isPrimary) Color.Transparent else Rutinitas.colors.borderMid,
    lipColor: Color = if (isPrimary) Rutinitas.colors.accentShadow3d else Rutinitas.colors.neutralShadow3d,
    lipHeight: Dp = 2.5.dp,
    cornerRadius: Dp = 12.dp,
    minHeight: Dp = 44.dp,
    contentPadding: PaddingValues = PaddingValues(horizontal = 14.dp, vertical = 10.dp),
    content: @Composable BoxScope.() -> Unit
) {
    val palette = Rutinitas.colors
    val tapFeedback = LocalTapFeedback.current
    val (pressed, pressMod) = rememberTactilePressState()

    val animDuration = if (pressed) 75 else 220
    val animEasing = if (pressed) TactilePressEase else TactileReleaseEase
    val pressProgressState = animateFloatAsState(
        targetValue = if (pressed && enabled) 1f else 0f,
        animationSpec = tween(animDuration, easing = animEasing),
        label = "tactile_press_progress"
    )

    val depthRatio = (lipHeight.value / 2.5f).coerceIn(0.45f, 1.3f)
    val glowBaseColor = if (isPrimary) palette.accentShadowGlow else palette.neutralShadowGlow
    val insetShadowColor = if (isPrimary) palette.pressedInsetPrimary else palette.pressedInsetNeutral
    val restElevationDp = if (isPrimary) (5.5f * depthRatio).dp else (3.5f * depthRatio).dp
    val pressedElevationDp = 1.dp

    val effBg = when {
        !enabled -> palette.disabledBg
        pressed -> pressedBackgroundColor
        else -> backgroundColor
    }
    val effBorder = if (!enabled) palette.disabledBorder else borderColor
    val shape = RoundedCornerShape(cornerRadius)

    Box(
        modifier = modifier
            .padding(bottom = lipHeight)
            .graphicsLayer {
                val p = pressProgressState.value
                val scale = 1f - (0.035f * p) // 1.0 -> 0.965 (matches web home.css)
                scaleX = scale
                scaleY = scale
            }
            .drawBehind {
                if (!enabled) return@drawBehind
                val p = pressProgressState.value
                val restFactor = 1f - p
                val rPx = cornerRadius.toPx()
                val lipMaxPx = lipHeight.toPx()
                val shiftPx = lipMaxPx * p
                val lipPx = (lipMaxPx - shiftPx).coerceAtLeast(0f)

                // 1. Fast GPU ambient drop-shadow halo (zero BlurMaskFilter / software passes).
                // Blooms beneath the resting button (matching web 0 5px 12px --accent-shadow)
                // and compresses snugly to a grounded contact shadow when pressed.
                val haloSpreadOuter = (3.5.dp.toPx() * depthRatio) * (0.28f + 0.72f * restFactor)
                val haloDropOuter = ((5.0.dp.toPx() * depthRatio) * restFactor) + (1.0.dp.toPx() * p)
                val outerAlpha = (glowBaseColor.alpha * (0.22f + 0.50f * restFactor)).coerceIn(0f, 1f)
                if (outerAlpha > 0.01f) {
                    drawRoundRect(
                        color = glowBaseColor.copy(alpha = outerAlpha),
                        topLeft = Offset(-haloSpreadOuter * 0.35f, lipPx + shiftPx + haloDropOuter * 0.55f),
                        size = Size(size.width + haloSpreadOuter * 0.7f, size.height + haloSpreadOuter * 0.35f),
                        cornerRadius = CornerRadius(rPx + haloSpreadOuter * 0.35f, rPx + haloSpreadOuter * 0.35f)
                    )
                }
                val haloSpreadInner = (1.6.dp.toPx() * depthRatio) * (0.35f + 0.65f * restFactor)
                val haloDropInner = ((2.4.dp.toPx() * depthRatio) * restFactor) + (0.6.dp.toPx() * p)
                val innerAlpha = (glowBaseColor.alpha * (0.35f + 0.65f * restFactor)).coerceIn(0f, 1f)
                if (innerAlpha > 0.01f) {
                    drawRoundRect(
                        color = glowBaseColor.copy(alpha = innerAlpha),
                        topLeft = Offset(-haloSpreadInner * 0.25f, lipPx + shiftPx + haloDropInner * 0.5f),
                        size = Size(size.width + haloSpreadInner * 0.5f, size.height + haloSpreadInner * 0.2f),
                        cornerRadius = CornerRadius(rPx + haloSpreadInner * 0.25f, rPx + haloSpreadInner * 0.25f)
                    )
                }

                // 2. Crisp 3D bottom lip (0 3px 0 #0B4937 / #378D66 / #B5C3B7 / #3A5142).
                if (lipPx > 0.25f) {
                    drawRoundRect(
                        color = lipColor,
                        topLeft = Offset(0f, lipPx + shiftPx),
                        size = Size(size.width, size.height),
                        cornerRadius = CornerRadius(rPx, rPx)
                    )
                }
            }
            .graphicsLayer {
                val p = pressProgressState.value
                val restFactor = 1f - p
                translationY = (lipHeight * p).toPx()
                if (enabled) {
                    val elev = restElevationDp + (pressedElevationDp - restElevationDp) * p
                    shadowElevation = elev.toPx()
                    this.shape = shape
                    clip = false
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                        val spotAlpha = (glowBaseColor.alpha * (0.45f + 0.55f * restFactor)).coerceIn(0f, 1f)
                        spotShadowColor = glowBaseColor.copy(alpha = spotAlpha)
                        ambientShadowColor = glowBaseColor.copy(alpha = (spotAlpha * 0.65f).coerceIn(0f, 1f))
                    }
                }
            }
            .heightIn(min = minHeight)
            .clip(shape)
            .background(effBg, shape)
            .drawWithContent {
                drawContent()
                if (!enabled) return@drawWithContent
                val p = pressProgressState.value
                val restFactor = 1f - p
                // 3. Prime resting enamel top highlight (fades out cleanly as key depresses).
                if (restFactor > 0.02f) {
                    val highlightAlpha = (if (isPrimary) {
                        if (palette.isDark) 0.22f else 0.16f
                    } else {
                        if (palette.isDark) 0.10f else 0.55f
                    }) * restFactor
                    val bevelH = 6.dp.toPx().coerceAtMost(size.height * 0.35f)
                    drawRect(
                        brush = Brush.verticalGradient(
                            colors = listOf(Color.White.copy(alpha = highlightAlpha), Color.Transparent),
                            startY = 0f,
                            endY = bevelH
                        ),
                        size = Size(size.width, bevelH)
                    )
                }
                // 4. Pressed inset inner shadow (matches web inset 0 2px 4px rgba(...)).
                if (p > 0.02f) {
                    val insetH = 8.dp.toPx().coerceAtMost(size.height * 0.45f)
                    drawRect(
                        brush = Brush.verticalGradient(
                            colors = listOf(
                                insetShadowColor.copy(alpha = insetShadowColor.alpha * p),
                                Color.Transparent
                            ),
                            startY = 0f,
                            endY = insetH
                        ),
                        size = Size(size.width, insetH)
                    )
                }
            }
            .then(
                if (effBorder != Color.Transparent) {
                    Modifier.border(BorderStroke(1.dp, effBorder), shape)
                } else {
                    Modifier
                }
            )
            .then(if (enabled) pressMod else Modifier)
            .clickable(
                enabled = enabled,
                interactionSource = remember { MutableInteractionSource() },
                indication = null,
                role = Role.Button,
                onClick = {
                    tapFeedback(isPrimary)
                    onClick()
                }
            )
            .padding(contentPadding),
        contentAlignment = Alignment.Center,
        content = content
    )
}

/**
 * Subtle tactile pressable container (for flat items: bar chart columns, heatmap cells,
 * undo pill, accordion triggers, warning banners). Shows crisp dip/scale even on fast taps
 * and fires tapFeedback sound/haptic!
 */
@Composable
fun TactileSurfaceTap(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    isPrimary: Boolean = false,
    pressedScale: Float = 0.96f,
    pressedShiftY: Dp = 1.5.dp,
    content: @Composable BoxScope.() -> Unit
) {
    val tapFeedback = LocalTapFeedback.current
    val (pressed, pressMod) = rememberTactilePressState()
    val scale by animateFloatAsState(
        targetValue = if (pressed && enabled) pressedScale else 1f,
        animationSpec = tween(if (pressed) 65 else 170, easing = if (pressed) TactilePressEase else TactileReleaseEase),
        label = "flat_tactile_scale"
    )
    val shiftY by animateDpAsState(
        targetValue = if (pressed && enabled) pressedShiftY else 0.dp,
        animationSpec = tween(if (pressed) 65 else 170, easing = if (pressed) TactilePressEase else TactileReleaseEase),
        label = "flat_tactile_y"
    )
    Box(
        modifier = modifier
            .graphicsLayer {
                scaleX = scale
                scaleY = scale
                translationY = shiftY.toPx()
            }
            .then(if (enabled) pressMod else Modifier)
            .clickable(
                enabled = enabled,
                interactionSource = remember { MutableInteractionSource() },
                indication = null,
                onClick = {
                    tapFeedback(isPrimary)
                    onClick()
                }
            ),
        content = content
    )
}

@Composable
fun TactileLabelButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    isPrimary: Boolean = true,
    fontSize: TextUnit = 13.sp,
    fontFamily: FontFamily? = null,
    lipHeight: Dp = 2.5.dp,
    minHeight: Dp = 44.dp,
    cornerRadius: Dp = 12.dp,
    contentColor: Color? = null,
    backgroundColor: Color? = null,
    borderColor: Color? = null,
    lipColor: Color? = null,
    contentPadding: PaddingValues = PaddingValues(horizontal = 14.dp, vertical = 10.dp),
    maxLines: Int = 1
) {
    val palette = Rutinitas.colors
    val resolvedBg = backgroundColor ?: if (isPrimary) palette.accent else palette.bgSurface
    val resolvedContent = when {
        !enabled -> palette.disabledText
        contentColor != null -> contentColor
        isPrimary -> palette.accentInk
        else -> palette.textPrimary
    }
    TactileButton(
        onClick = onClick,
        modifier = modifier,
        enabled = enabled,
        isPrimary = isPrimary,
        backgroundColor = resolvedBg,
        pressedBackgroundColor = if (isPrimary) palette.accentPressBg else palette.bgPress,
        borderColor = borderColor ?: if (isPrimary) Color.Transparent else palette.borderMid,
        lipColor = lipColor ?: if (isPrimary) palette.accentShadow3d else palette.neutralShadow3d,
        lipHeight = lipHeight,
        minHeight = minHeight,
        cornerRadius = cornerRadius,
        contentPadding = contentPadding
    ) {
        Text(
            text = text,
            color = resolvedContent,
            fontFamily = fontFamily ?: Rutinitas.fonts.mono,
            fontWeight = FontWeight.Bold,
            fontSize = fontSize,
            maxLines = maxLines,
            overflow = TextOverflow.Ellipsis
        )
    }
}

@Composable
fun TactileToggleButton(
    text: String,
    checked: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    subtitle: String? = null,
    enabled: Boolean = true,
    compact: Boolean = false,
    minHeight: Dp = if (compact) 42.dp else 46.dp
) {
    val palette = Rutinitas.colors
    val fonts = Rutinitas.fonts
    val trackW = if (compact) 29.dp else 35.dp
    val trackH = if (compact) 17.dp else 20.dp
    val thumbSize = if (compact) 12.dp else 14.dp
    val thumbOffset by animateDpAsState(
        targetValue = if (checked) (trackW - thumbSize - 3.dp) else 3.dp,
        animationSpec = tween(durationMillis = 200, easing = TactileReleaseEase),
        label = "toggle_thumb"
    )
    val trackColor = when {
        !enabled -> palette.disabledBg
        checked -> palette.accent
        else -> palette.bgPress
    }
    val trackBorder = when {
        !enabled -> palette.disabledBorder
        checked -> palette.accent
        else -> palette.borderStrong
    }
    val thumbColor = when {
        !enabled -> palette.disabledText.copy(alpha = 0.65f)
        checked -> palette.accentInk
        palette.isDark -> palette.textSecondary
        else -> Color.White
    }
    val btnBg = if (checked) palette.accentSoft else palette.bgSurface
    val btnPressed = if (checked) palette.accentBorder else palette.bgPress
    val btnBorder = if (checked) palette.accentBorder else palette.borderMid
    val btnLip = if (checked) palette.chipShadow3d else palette.neutralShadow3d

    TactileButton(
        onClick = onClick,
        modifier = modifier,
        enabled = enabled,
        isPrimary = checked,
        backgroundColor = btnBg,
        pressedBackgroundColor = btnPressed,
        borderColor = btnBorder,
        lipColor = btnLip,
        lipHeight = 2.dp,
        cornerRadius = 11.dp,
        minHeight = minHeight,
        contentPadding = PaddingValues(
            start = if (compact) 10.dp else 13.dp,
            end = if (compact) 9.dp else 12.dp,
            top = 8.dp,
            bottom = 8.dp
        )
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Column(modifier = Modifier.weight(1f).padding(end = 10.dp)) {
                Text(
                    text = text,
                    color = when {
                        !enabled -> palette.disabledText
                        checked -> palette.accentText
                        else -> palette.textPrimary
                    },
                    fontFamily = fonts.mono,
                    fontWeight = FontWeight.Bold,
                    fontSize = if (compact) 10.sp else 11.sp,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis
                )
                if (!subtitle.isNullOrBlank()) {
                    Text(
                        text = subtitle,
                        color = palette.textMuted,
                        fontFamily = fonts.sans,
                        fontSize = 10.sp,
                        lineHeight = 13.sp,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }
            Box(
                modifier = Modifier
                    .size(width = trackW, height = trackH)
                    .clip(PillShape)
                    .background(trackColor, PillShape)
                    .border(BorderStroke(1.dp, trackBorder), PillShape),
                contentAlignment = Alignment.CenterStart
            ) {
                Box(
                    modifier = Modifier
                        .graphicsLayer { translationX = thumbOffset.toPx() }
                        .size(thumbSize)
                        .clip(CircleShape)
                        .background(thumbColor)
                )
            }
        }
    }
}

/**
 * CSS `overscroll-behavior: contain` equivalent for vertical scrollable containers inside a parent LazyColumn.
 * Consumes leftover vertical scroll and fling deltas so hitting top/bottom (or scrolling inside the box)
 * never propagates upward to scroll the main screen.
 */
@Composable
fun Modifier.consumeUnconsumedVerticalScroll(): Modifier {
    val connection = remember {
        object : NestedScrollConnection {
            override fun onPostScroll(
                consumed: Offset,
                available: Offset,
                source: NestedScrollSource
            ): Offset = Offset(0f, available.y)

            override suspend fun onPostFling(
                consumed: Velocity,
                available: Velocity
            ): Velocity = Velocity(0f, available.y)
        }
    }
    return this.nestedScroll(connection)
}

/**
 * Exact replica of .cselect-trigger + .cselect-popover from custom-select.js & modals-nav.css!
 * Anchored Popup (no dimmed scrim) positioned 6.dp below/above trigger, width-matched (min 180.dp),
 * max height 256.dp, auto-scrolled to selected option, respecting bottom navbar reserve.
 */
@Composable
fun TactileDropdownPicker(
    selectedLabel: String,
    options: List<Pair<String, String>>,
    onSelect: (String) -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    title: String? = null,
    insideModal: Boolean = false,
    selectedKey: String? = null,
    searchable: Boolean = options.size >= 15
) {
    val palette = Rutinitas.colors
    val fonts = Rutinitas.fonts
    val tapFeedback = LocalTapFeedback.current
    val density = LocalDensity.current
    var expanded by remember { mutableStateOf(false) }
    var openedAbove by remember { mutableStateOf(false) }
    var triggerWidthPx by remember { mutableIntStateOf(0) }
    var searchQuery by remember(expanded) { mutableStateOf("") }

    val sideGapPx = with(density) { 12.dp.roundToPx() }
    val minMenuWidthPx = with(density) { 188.dp.roundToPx() }
    val verticalGapPx = with(density) { 6.dp.roundToPx() }
    val maxMenuHeightDp = if (searchable) 304.dp else 264.dp
    val maxMenuHeightPx = with(density) { maxMenuHeightDp.roundToPx() }
    val topMarginPx = with(density) { 16.dp.roundToPx() }
    val bottomReservePx = with(density) { (if (insideModal) 16.dp else 88.dp).roundToPx() }

    val ringColor = palette.accentSoft
    val triggerBoxModifier = Modifier
        .fillMaxWidth()
        .onGloballyPositioned { coords ->
            triggerWidthPx = coords.size.width
        }
        .drawBehind {
            if (expanded && enabled) {
                val expand = 3.dp.toPx()
                val cr = 14.dp.toPx()
                drawRoundRect(
                    color = ringColor,
                    topLeft = Offset(-expand, -expand),
                    size = Size(size.width + expand * 2f, size.height + expand * 2f),
                    cornerRadius = CornerRadius(cr, cr)
                )
            }
        }

    Box(modifier = modifier) {
        TactileButton(
            onClick = { expanded = !expanded },
            enabled = enabled,
            isPrimary = false,
            backgroundColor = palette.bgSurface,
            borderColor = if (expanded) palette.accent else palette.borderMid,
            lipColor = palette.neutralShadow3d,
            lipHeight = 2.dp,
            cornerRadius = 11.dp,
            minHeight = 42.dp,
            contentPadding = PaddingValues(horizontal = 12.dp, vertical = 9.dp),
            modifier = triggerBoxModifier
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Text(
                    text = selectedLabel,
                    color = if (enabled) palette.textPrimary else palette.disabledText,
                    fontFamily = fonts.sans,
                    fontWeight = FontWeight.Medium,
                    fontSize = 13.sp,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f)
                )
                Spacer(Modifier.width(8.dp))
                NavIcon(
                    kind = if (expanded) "chevron_up" else "chevron_down",
                    tint = if (expanded) palette.accentText else palette.textMuted,
                    modifier = Modifier.size(16.dp)
                )
            }
        }

        if (expanded && options.isNotEmpty()) {
            val filteredOptions = remember(options, searchQuery, searchable) {
                val q = if (searchable) searchQuery.trim().lowercase() else ""
                if (q.isEmpty()) {
                    options
                } else {
                    options.filter { (key, label) ->
                        label.lowercase().contains(q) || key.lowercase().contains(q)
                    }
                }
            }
            val initialSelectedIndex = remember(options, selectedKey, selectedLabel) {
                options.indexOfFirst { (key, label) ->
                    if (selectedKey != null) key == selectedKey else label == selectedLabel
                }.coerceAtLeast(0)
            }
            val extraChromeDp = (if (!title.isNullOrBlank()) 34 else 0) + (if (searchable) 48 else 0)
            val estimatedMenuHeightPx = remember(options.size, extraChromeDp, density) {
                with(density) { (options.size * 44 + 14 + extraChromeDp).dp.roundToPx().coerceAtMost(maxMenuHeightPx) }
            }
            val positionProvider = remember(
                sideGapPx,
                verticalGapPx,
                topMarginPx,
                bottomReservePx,
                estimatedMenuHeightPx
            ) {
                object : PopupPositionProvider {
                    override fun calculatePosition(
                        anchorBounds: IntRect,
                        windowSize: IntSize,
                        layoutDirection: LayoutDirection,
                        popupContentSize: IntSize
                    ): IntOffset {
                        val availW = (windowSize.width - sideGapPx * 2).coerceAtLeast(1)
                        val popW = popupContentSize.width.coerceAtMost(availW)
                        val x = anchorBounds.left.coerceIn(
                            sideGapPx,
                            (windowSize.width - popW - sideGapPx).coerceAtLeast(sideGapPx)
                        )
                        val spaceBelow = (windowSize.height - anchorBounds.bottom - bottomReservePx).coerceAtLeast(0)
                        val spaceAbove = (anchorBounds.top - topMarginPx).coerceAtLeast(0)
                        val targetH = popupContentSize.height.coerceAtLeast(estimatedMenuHeightPx)
                        val openAbove = spaceBelow < targetH && spaceAbove > spaceBelow
                        openedAbove = openAbove
                        val y = if (openAbove) {
                            (anchorBounds.top - popupContentSize.height - verticalGapPx).coerceAtLeast(sideGapPx)
                        } else {
                            (anchorBounds.bottom + verticalGapPx).coerceAtMost(
                                (windowSize.height - popupContentSize.height - sideGapPx).coerceAtLeast(sideGapPx)
                            )
                        }
                        return IntOffset(x, y)
                    }
                }
            }

            val listState = rememberLazyListState(
                initialFirstVisibleItemIndex = (initialSelectedIndex - 1).coerceAtLeast(0)
            )
            val showTopFade by remember { derivedStateOf { listState.canScrollBackward } }
            val showBottomFade by remember { derivedStateOf { listState.canScrollForward } }

            val popProgress = remember { Animatable(0f) }
            LaunchedEffect(Unit) {
                popProgress.animateTo(1f, tween(durationMillis = 150, easing = SharedAxisEase))
            }

            val menuWidthDp = with(density) {
                triggerWidthPx.coerceAtLeast(minMenuWidthPx).toDp()
            }

            Popup(
                popupPositionProvider = positionProvider,
                onDismissRequest = { expanded = false },
                properties = PopupProperties(
                    focusable = true,
                    dismissOnBackPress = true,
                    dismissOnClickOutside = true
                )
            ) {
                val popShape = RoundedCornerShape(12.dp)
                Column(
                    modifier = Modifier
                        .widthIn(min = menuWidthDp, max = 360.dp)
                        .heightIn(max = maxMenuHeightDp)
                        .graphicsLayer {
                            val p = popProgress.value
                            val s = 0.94f + 0.06f * p
                            scaleX = s
                            scaleY = s
                            alpha = p
                            transformOrigin = TransformOrigin(0.5f, if (openedAbove) 1f else 0f)
                        }
                        .selectiveShadow(elevation = 10.dp, shape = popShape, palette = palette)
                        .clip(popShape)
                        .background(palette.bgSurface, popShape)
                        .border(
                            BorderStroke(1.dp, if (palette.isDark) palette.borderMid else palette.borderHairline),
                            popShape
                        )
                ) {
                    if (!title.isNullOrBlank()) {
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .background(palette.bgSubtle.copy(alpha = 0.55f))
                                .padding(horizontal = 12.dp, vertical = 8.dp)
                        ) {
                            Text(
                                text = title.uppercase(),
                                color = palette.textMuted,
                                fontFamily = fonts.mono,
                                fontWeight = FontWeight.Bold,
                                fontSize = 10.sp,
                                letterSpacing = 0.6.sp,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(1.dp)
                                .background(palette.borderHairline)
                        )
                    }

                    if (searchable) {
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(start = 6.dp, end = 6.dp, top = 6.dp, bottom = 2.dp)
                        ) {
                            RutinitasTextInput(
                                value = searchQuery,
                                onValueChange = { searchQuery = it },
                                placeholder = "Search / Cari...",
                                minHeight = 36.dp,
                                modifier = Modifier.fillMaxWidth()
                            )
                        }
                    }

                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .weight(1f, fill = false)
                    ) {
                        if (filteredOptions.isEmpty()) {
                            Box(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(vertical = 18.dp, horizontal = 12.dp),
                                contentAlignment = Alignment.Center
                            ) {
                                Text(
                                    text = "—",
                                    color = palette.textMuted,
                                    fontFamily = fonts.mono,
                                    fontSize = 13.sp
                                )
                            }
                        } else {
                            LazyColumn(
                                state = listState,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .consumeUnconsumedVerticalScroll(),
                                contentPadding = PaddingValues(6.dp),
                                verticalArrangement = Arrangement.spacedBy(4.dp)
                            ) {
                                itemsIndexed(
                                    items = filteredOptions,
                                    key = { idx, item -> "${idx}_${item.first}" }
                                ) { _, (key, label) ->
                                    val isSel = if (selectedKey != null) {
                                        key == selectedKey
                                    } else {
                                        label == selectedLabel
                                    }
                                    val optShape = RoundedCornerShape(8.dp)
                                    val (optPressed, optPressMod) = rememberTactilePressState()
                                    val optScale by animateFloatAsState(
                                        targetValue = if (optPressed) 0.98f else 1f,
                                        animationSpec = tween(
                                            if (optPressed) 65 else 160,
                                            easing = if (optPressed) TactilePressEase else TactileReleaseEase
                                        ),
                                        label = "opt_scale"
                                    )
                                    // Option A: muted recessed chips for inactive items; bordered accentSoft for active!
                                    val optBg = when {
                                        isSel && optPressed -> palette.accentBorder
                                        isSel -> palette.accentSoft
                                        optPressed -> palette.bgPress
                                        else -> palette.bgSubtle.copy(alpha = if (palette.isDark) 0.65f else 0.78f)
                                    }
                                    val optBorder = when {
                                        isSel -> palette.accentBorder
                                        optPressed -> palette.borderMid
                                        else -> palette.borderHairline.copy(alpha = 0.75f)
                                    }
                                    val optTextColor = when {
                                        isSel -> palette.accentText
                                        optPressed -> palette.textPrimary
                                        else -> palette.textMuted
                                    }

                                    Row(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .heightIn(min = 40.dp)
                                            .graphicsLayer {
                                                scaleX = optScale
                                                scaleY = optScale
                                            }
                                            .clip(optShape)
                                            .background(optBg, optShape)
                                            .border(BorderStroke(1.dp, optBorder), optShape)
                                            .then(optPressMod)
                                            .clickable(
                                                interactionSource = remember { MutableInteractionSource() },
                                                indication = null,
                                                onClick = {
                                                    tapFeedback(isSel)
                                                    expanded = false
                                                    onSelect(key)
                                                }
                                            )
                                            .padding(horizontal = 11.dp, vertical = 8.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.SpaceBetween
                                    ) {
                                        Text(
                                            text = label,
                                            color = optTextColor,
                                            fontFamily = fonts.sans,
                                            fontWeight = if (isSel) FontWeight.SemiBold else FontWeight.Medium,
                                            fontSize = 12.5.sp,
                                            lineHeight = 17.sp,
                                            modifier = Modifier.weight(1f)
                                        )
                                        if (isSel) {
                                            Spacer(Modifier.width(8.dp))
                                            NavIcon(
                                                kind = "check",
                                                tint = palette.accentText,
                                                modifier = Modifier.size(15.dp)
                                            )
                                        }
                                    }
                                }
                            }
                        }

                        if (showTopFade) {
                            Box(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .height(16.dp)
                                    .align(Alignment.TopCenter)
                                    .background(
                                        Brush.verticalGradient(
                                            listOf(palette.bgSurface, Color.Transparent)
                                        )
                                    )
                            )
                        }
                        if (showBottomFade) {
                            Box(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .height(16.dp)
                                    .align(Alignment.BottomCenter)
                                    .background(
                                        Brush.verticalGradient(
                                            listOf(Color.Transparent, palette.bgSurface)
                                        )
                                    )
                            )
                        }
                    }
                }
            }
        }
    }
}
/**
 * Exact replica of .text-input / .num-input / .prayer-time-input from tokens.css & settings.css!
 * Crisp rounded 8dp bordered input with zero-jump focus ring & aligned baseline/cursor metrics.
 * Avoids wrapping BasicTextField in .clip() so Android's cursor teardrop handle stays anchored below text.
 */
@Composable
fun RutinitasTextInput(
    value: String,
    onValueChange: (String) -> Unit,
    modifier: Modifier = Modifier,
    placeholder: String = "",
    enabled: Boolean = true,
    mono: Boolean = false,
    textAlign: TextAlign = TextAlign.Start,
    keyboardType: KeyboardType = KeyboardType.Text,
    minHeight: Dp = 38.dp,
    singleLine: Boolean = true
) {
    val palette = Rutinitas.colors
    val fonts = Rutinitas.fonts
    var focused by remember { mutableStateOf(false) }
    val shape = RoundedCornerShape(8.dp)
    val bg = if (!enabled) palette.disabledBg else palette.bgSurface
    val borderColor = when {
        !enabled -> palette.disabledBorder
        focused -> palette.accent
        else -> palette.borderMid
    }
    val textColor = if (!enabled) palette.disabledText else palette.textPrimary
    val ringColor = palette.accentSoft
    val fontFamily = if (mono) fonts.mono else fonts.sans
    val fontWeight = if (mono) FontWeight.SemiBold else FontWeight.Normal
    val resolvedStyle = TextStyle(
        color = textColor,
        fontFamily = fontFamily,
        fontWeight = fontWeight,
        fontSize = 13.sp,
        lineHeight = 18.sp,
        textAlign = textAlign,
        platformStyle = PlatformTextStyle(includeFontPadding = false),
        lineHeightStyle = LineHeightStyle(
            alignment = LineHeightStyle.Alignment.Center,
            trim = LineHeightStyle.Trim.None
        )
    )

    BasicTextField(
        value = value,
        onValueChange = onValueChange,
        enabled = enabled,
        singleLine = singleLine,
        textStyle = resolvedStyle,
        cursorBrush = SolidColor(palette.accent),
        keyboardOptions = KeyboardOptions(keyboardType = keyboardType),
        modifier = modifier
            .heightIn(min = minHeight)
            .onFocusChanged { focused = it.isFocused }
            .drawBehind {
                if (focused && enabled) {
                    val spread = 3.dp.toPx()
                    val cr = 11.dp.toPx()
                    drawRoundRect(
                        color = ringColor,
                        topLeft = Offset(-spread, -spread),
                        size = Size(size.width + spread * 2f, size.height + spread * 2f),
                        cornerRadius = CornerRadius(cr, cr)
                    )
                }
            }
            .background(bg, shape)
            .border(BorderStroke(1.dp, borderColor), shape)
            .padding(horizontal = if (textAlign == TextAlign.Center) 8.dp else 11.dp, vertical = 8.dp),
        decorationBox = { innerTextField ->
            Box(
                modifier = Modifier.fillMaxWidth(),
                contentAlignment = if (textAlign == TextAlign.Center) Alignment.Center else Alignment.CenterStart
            ) {
                if (value.isEmpty() && placeholder.isNotEmpty()) {
                    Text(
                        text = placeholder,
                        style = resolvedStyle.copy(color = palette.textMuted, fontWeight = FontWeight.Normal),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.fillMaxWidth()
                    )
                }
                innerTextField()
            }
        }
    )
}

@Composable
fun SurfaceCard(
    modifier: Modifier = Modifier,
    cornerRadius: Dp = 16.dp,
    backgroundColor: Color = Rutinitas.colors.bgSurface,
    borderColor: Color = Rutinitas.colors.borderHairline,
    contentPadding: PaddingValues = PaddingValues(14.dp),
    content: @Composable BoxScope.() -> Unit
) {
    val shape = RoundedCornerShape(cornerRadius)
    Box(
        modifier = modifier
            .fillMaxWidth()
            .clip(shape)
            .background(backgroundColor, shape)
            .border(BorderStroke(1.dp, borderColor), shape)
            .padding(contentPadding),
        content = content
    )
}

@Composable
fun SectionKicker(
    text: String,
    modifier: Modifier = Modifier,
    color: Color = Rutinitas.colors.textMuted
) {
    Text(
        text = text.uppercase(),
        color = color,
        fontFamily = Rutinitas.fonts.mono,
        fontWeight = FontWeight.Bold,
        fontSize = 10.sp,
        letterSpacing = 0.6.sp,
        maxLines = 1,
        overflow = TextOverflow.Ellipsis,
        modifier = modifier
    )
}

@Composable
fun ModalHeaderBar(
    title: String,
    subtitle: String? = null,
    onClose: () -> Unit,
    closeLabel: String = "✕"
) {
    val palette = Rutinitas.colors
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Column(modifier = Modifier.weight(1f)) {
            Text(
                text = title,
                color = palette.textPrimary,
                fontFamily = Rutinitas.fonts.sans,
                fontWeight = FontWeight.Bold,
                fontSize = 17.sp,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
            if (!subtitle.isNullOrBlank()) {
                Text(
                    text = subtitle,
                    color = palette.textMuted,
                    fontFamily = Rutinitas.fonts.sans,
                    fontSize = 12.sp,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }
        }
        Spacer(Modifier.width(10.dp))
        TactileButton(
            onClick = onClose,
            isPrimary = false,
            lipHeight = 2.dp,
            minHeight = 36.dp,
            cornerRadius = 999.dp,
            contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp),
            modifier = Modifier.size(36.dp)
        ) {
            Text(
                text = closeLabel,
                color = palette.textPrimary,
                fontFamily = Rutinitas.fonts.mono,
                fontWeight = FontWeight.Bold,
                fontSize = 13.sp
            )
        }
    }
}

@Composable
fun NavIcon(
    kind: String,
    tint: Color,
    modifier: Modifier = Modifier.size(21.dp)
) {
    Canvas(modifier = modifier) {
        val w = size.width
        val h = size.height
        val sw = w * 0.088f
        val stroke = Stroke(width = sw, cap = StrokeCap.Round, join = StrokeJoin.Round)
        when (kind) {
            "home" -> {
                val p = Path().apply {
                    moveTo(w * 0.14f, h * 0.45f)
                    lineTo(w * 0.5f, h * 0.14f)
                    lineTo(w * 0.86f, h * 0.45f)
                    moveTo(w * 0.24f, h * 0.42f)
                    lineTo(w * 0.24f, h * 0.84f)
                    lineTo(w * 0.76f, h * 0.84f)
                    lineTo(w * 0.76f, h * 0.42f)
                }
                drawPath(p, tint, style = stroke)
                drawLine(tint, Offset(w * 0.42f, h * 0.84f), Offset(w * 0.42f, h * 0.58f), sw, StrokeCap.Round)
                drawLine(tint, Offset(w * 0.58f, h * 0.84f), Offset(w * 0.58f, h * 0.58f), sw, StrokeCap.Round)
                drawLine(tint, Offset(w * 0.42f, h * 0.58f), Offset(w * 0.58f, h * 0.58f), sw, StrokeCap.Round)
            }
            "schedule" -> {
                drawRoundRect(
                    color = tint,
                    topLeft = Offset(w * 0.14f, h * 0.22f),
                    size = Size(w * 0.72f, h * 0.64f),
                    cornerRadius = CornerRadius(w * 0.12f, w * 0.12f),
                    style = stroke
                )
                drawLine(tint, Offset(w * 0.14f, h * 0.40f), Offset(w * 0.86f, h * 0.40f), sw, StrokeCap.Round)
                drawLine(tint, Offset(w * 0.34f, h * 0.13f), Offset(w * 0.34f, h * 0.29f), sw, StrokeCap.Round)
                drawLine(tint, Offset(w * 0.66f, h * 0.13f), Offset(w * 0.66f, h * 0.29f), sw, StrokeCap.Round)
                drawLine(tint, Offset(w * 0.30f, h * 0.58f), Offset(w * 0.70f, h * 0.58f), sw, StrokeCap.Round)
                drawLine(tint, Offset(w * 0.30f, h * 0.72f), Offset(w * 0.56f, h * 0.72f), sw, StrokeCap.Round)
            }
            "hifz" -> {
                val top = Path().apply {
                    moveTo(w * 0.5f, h * 0.14f)
                    lineTo(w * 0.86f, h * 0.34f)
                    lineTo(w * 0.5f, h * 0.54f)
                    lineTo(w * 0.14f, h * 0.34f)
                    close()
                }
                drawPath(top, tint, style = stroke)
                val mid = Path().apply {
                    moveTo(w * 0.14f, h * 0.53f)
                    lineTo(w * 0.5f, h * 0.72f)
                    lineTo(w * 0.86f, h * 0.53f)
                }
                drawPath(mid, tint, style = stroke)
                val bot = Path().apply {
                    moveTo(w * 0.14f, h * 0.70f)
                    lineTo(w * 0.5f, h * 0.88f)
                    lineTo(w * 0.86f, h * 0.70f)
                }
                drawPath(bot, tint, style = stroke)
            }
            "worship" -> {
                val p = Path().apply {
                    moveTo(w * 0.65f, h * 0.16f)
                    cubicTo(w * 0.42f, h * 0.20f, w * 0.26f, h * 0.42f, w * 0.31f, h * 0.66f)
                    cubicTo(w * 0.35f, h * 0.82f, w * 0.56f, h * 0.90f, w * 0.74f, h * 0.80f)
                    cubicTo(w * 0.53f, h * 0.80f, w * 0.42f, h * 0.63f, w * 0.47f, h * 0.43f)
                    cubicTo(w * 0.50f, h * 0.30f, w * 0.57f, h * 0.21f, w * 0.65f, h * 0.16f)
                }
                drawPath(p, tint, style = stroke)
                drawCircle(tint, radius = w * 0.05f, center = Offset(w * 0.73f, h * 0.33f))
            }
            "system" -> {
                drawLine(tint, Offset(w * 0.16f, h * 0.28f), Offset(w * 0.84f, h * 0.28f), sw, StrokeCap.Round)
                drawLine(tint, Offset(w * 0.16f, h * 0.52f), Offset(w * 0.84f, h * 0.52f), sw, StrokeCap.Round)
                drawLine(tint, Offset(w * 0.16f, h * 0.76f), Offset(w * 0.84f, h * 0.76f), sw, StrokeCap.Round)
                drawCircle(tint, radius = w * 0.09f, center = Offset(w * 0.34f, h * 0.28f))
                drawCircle(tint, radius = w * 0.09f, center = Offset(w * 0.66f, h * 0.52f))
                drawCircle(tint, radius = w * 0.09f, center = Offset(w * 0.42f, h * 0.76f))
            }
            "quran" -> {
                val p = Path().apply {
                    moveTo(w * 0.5f, h * 0.24f)
                    cubicTo(w * 0.38f, h * 0.16f, w * 0.22f, h * 0.16f, w * 0.12f, h * 0.22f)
                    lineTo(w * 0.12f, h * 0.78f)
                    cubicTo(w * 0.22f, h * 0.72f, w * 0.38f, h * 0.72f, w * 0.5f, h * 0.82f)
                    cubicTo(w * 0.62f, h * 0.72f, w * 0.78f, h * 0.72f, w * 0.88f, h * 0.78f)
                    lineTo(w * 0.88f, h * 0.22f)
                    cubicTo(w * 0.78f, h * 0.16f, w * 0.62f, h * 0.16f, w * 0.5f, h * 0.24f)
                }
                drawPath(p, tint, style = stroke)
                drawLine(tint, Offset(w * 0.5f, h * 0.24f), Offset(w * 0.5f, h * 0.82f), sw, StrokeCap.Round)
            }
            "launcher" -> {
                val r = w * 0.26f
                val cr = CornerRadius(w * 0.06f, w * 0.06f)
                drawRoundRect(tint, Offset(w * 0.15f, h * 0.15f), Size(r, r), cr, style = stroke)
                drawRoundRect(tint, Offset(w * 0.59f, h * 0.15f), Size(r, r), cr, style = stroke)
                drawRoundRect(tint, Offset(w * 0.15f, h * 0.59f), Size(r, r), cr, style = stroke)
                drawRoundRect(tint, Offset(w * 0.59f, h * 0.59f), Size(r, r), cr, style = stroke)
            }
            "chevron_down" -> {
                val p = Path().apply {
                    moveTo(w * 0.22f, h * 0.36f)
                    lineTo(w * 0.5f, h * 0.66f)
                    lineTo(w * 0.78f, h * 0.36f)
                }
                drawPath(p, tint, style = stroke)
            }
            "chevron_up" -> {
                val p = Path().apply {
                    moveTo(w * 0.22f, h * 0.64f)
                    lineTo(w * 0.5f, h * 0.34f)
                    lineTo(w * 0.78f, h * 0.64f)
                }
                drawPath(p, tint, style = stroke)
            }
            "check" -> {
                val p = Path().apply {
                    moveTo(w * 0.20f, h * 0.54f)
                    lineTo(w * 0.42f, h * 0.74f)
                    lineTo(w * 0.82f, h * 0.28f)
                }
                drawPath(p, tint, style = stroke)
            }
        }
    }
}
