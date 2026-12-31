package com.rutinitas.hafiz.ui.compose

import android.os.Build
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.CubicBezierEasing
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
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

val TactileReleaseEase = CubicBezierEasing(0.22f, 1f, 0.36f, 1f)
val TactilePressEase = CubicBezierEasing(0.2f, 0.8f, 0.3f, 1f)
val SharedAxisEase = CubicBezierEasing(0.22f, 1f, 0.36f, 1f)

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

    val animDuration = if (pressed) 65 else 180
    val animEasing = if (pressed) TactilePressEase else TactileReleaseEase
    val shiftY by animateDpAsState(
        targetValue = if (pressed && enabled) lipHeight else 0.dp,
        animationSpec = tween(animDuration, easing = animEasing),
        label = "tactile_y"
    )
    val scale by animateFloatAsState(
        targetValue = if (pressed && enabled) 0.962f else 1f,
        animationSpec = tween(animDuration, easing = animEasing),
        label = "tactile_scale"
    )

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
                scaleX = scale
                scaleY = scale
            }
            .drawBehind {
                if (enabled) {
                    val lipPx = (lipHeight - shiftY).coerceAtLeast(0.dp).toPx()
                    if (lipPx > 0.25f) {
                        val rPx = cornerRadius.toPx()
                        drawRoundRect(
                            color = lipColor,
                            topLeft = Offset(0f, lipPx + shiftY.toPx()),
                            size = Size(size.width, size.height),
                            cornerRadius = CornerRadius(rPx, rPx)
                        )
                    }
                }
            }
            .graphicsLayer {
                translationY = shiftY.toPx()
            }
            .heightIn(min = minHeight)
            .clip(shape)
            .background(effBg, shape)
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
        cornerRadius = cornerRadius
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
                    .clip(RoundedCornerShape(999.dp))
                    .background(trackColor, RoundedCornerShape(999.dp))
                    .border(BorderStroke(1.dp, trackBorder), RoundedCornerShape(999.dp)),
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
 * Exact replica of .cselect-trigger + .cselect-popover from modals-nav.css!
 * Uses a clean custom rounded modal popover with accentSoft active row + checkmark.
 */
@Composable
fun TactileDropdownPicker(
    selectedLabel: String,
    options: List<Pair<String, String>>,
    onSelect: (String) -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    title: String? = null
) {
    val palette = Rutinitas.colors
    val fonts = Rutinitas.fonts
    val tapFeedback = LocalTapFeedback.current
    var expanded by remember { mutableStateOf(false) }

    TactileButton(
        onClick = { expanded = true },
        enabled = enabled,
        isPrimary = false,
        backgroundColor = palette.bgSurface,
        borderColor = if (expanded) palette.accent else palette.borderMid,
        lipColor = palette.neutralShadow3d,
        lipHeight = 2.dp,
        cornerRadius = 11.dp,
        minHeight = 42.dp,
        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 9.dp),
        modifier = modifier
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

    if (expanded) {
        Dialog(
            onDismissRequest = { expanded = false },
            properties = DialogProperties(usePlatformDefaultWidth = false)
        ) {
            ModalTransitionContainer(
                scrimColor = palette.scrim,
                contentAlignment = Alignment.Center,
                onScrimClick = { expanded = false }
            ) {
                val popShape = RoundedCornerShape(14.dp)
                Column(
                    modifier = Modifier
                        .padding(20.dp)
                        .widthIn(max = 360.dp)
                        .fillMaxWidth()
                        .selectiveShadow(elevation = 14.dp, shape = popShape, palette = palette)
                        .clip(popShape)
                        .background(palette.bgSurface, popShape)
                        .border(BorderStroke(1.dp, if (palette.isDark) palette.borderMid else palette.borderHairline), popShape)
                        .clickable(
                            interactionSource = remember { MutableInteractionSource() },
                            indication = null,
                            onClick = {}
                        )
                        .padding(7.dp),
                    verticalArrangement = Arrangement.spacedBy(3.dp)
                ) {
                    if (!title.isNullOrBlank()) {
                        Text(
                            text = title,
                            color = palette.textMuted,
                            fontFamily = fonts.mono,
                            fontWeight = FontWeight.Bold,
                            fontSize = 10.sp,
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp)
                        )
                    }
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .heightIn(max = 320.dp)
                            .verticalScroll(rememberScrollState()),
                        verticalArrangement = Arrangement.spacedBy(3.dp)
                    ) {
                        options.forEach { (key, label) ->
                            val isSel = label == selectedLabel
                            val optShape = RoundedCornerShape(8.dp)
                            TactileSurfaceTap(
                                onClick = {
                                    tapFeedback(isSel)
                                    expanded = false
                                    onSelect(key)
                                },
                                isPrimary = isSel,
                                pressedScale = 0.975f,
                                pressedShiftY = 1.dp,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .heightIn(min = 42.dp)
                                    .clip(optShape)
                                    .background(if (isSel) palette.accentSoft else Color.Transparent, optShape)
                                    .padding(horizontal = 11.dp, vertical = 9.dp)
                            ) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.SpaceBetween
                                ) {
                                    Text(
                                        text = label,
                                        color = if (isSel) palette.accentText else palette.textSecondary,
                                        fontFamily = fonts.sans,
                                        fontWeight = if (isSel) FontWeight.SemiBold else FontWeight.Medium,
                                        fontSize = 13.sp,
                                        modifier = Modifier.weight(1f)
                                    )
                                    if (isSel) {
                                        Spacer(Modifier.width(8.dp))
                                        NavIcon(kind = "check", tint = palette.accentText, modifier = Modifier.size(15.dp))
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

/**
 * Exact replica of .text-input / .num-input / .prayer-time-input from tokens.css & settings.css!
 * Crisp rounded 8dp bordered input with subtle accent focus ring — NO bulky M3 floating label.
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

    Box(
        modifier = modifier
            .heightIn(min = minHeight)
            .then(
                if (focused && enabled) {
                    Modifier.border(BorderStroke(3.dp, palette.accentSoft), RoundedCornerShape(10.dp))
                        .padding(2.dp)
                } else {
                    Modifier
                }
            )
            .clip(shape)
            .background(bg, shape)
            .border(BorderStroke(1.dp, borderColor), shape)
            .padding(horizontal = if (textAlign == TextAlign.Center) 8.dp else 11.dp, vertical = 8.dp),
        contentAlignment = if (textAlign == TextAlign.Center) Alignment.Center else Alignment.CenterStart
    ) {
        if (value.isEmpty() && placeholder.isNotEmpty()) {
            Text(
                text = placeholder,
                color = palette.textMuted,
                fontFamily = if (mono) fonts.mono else fonts.sans,
                fontSize = 13.sp,
                textAlign = textAlign,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.fillMaxWidth()
            )
        }
        BasicTextField(
            value = value,
            onValueChange = onValueChange,
            enabled = enabled,
            singleLine = singleLine,
            textStyle = TextStyle(
                color = textColor,
                fontFamily = if (mono) fonts.mono else fonts.sans,
                fontWeight = if (mono) FontWeight.SemiBold else FontWeight.Normal,
                fontSize = 13.sp,
                textAlign = textAlign
            ),
            cursorBrush = SolidColor(palette.accent),
            keyboardOptions = KeyboardOptions(keyboardType = keyboardType),
            modifier = Modifier
                .fillMaxWidth()
                .onFocusChanged { focused = it.isFocused }
        )
    }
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
