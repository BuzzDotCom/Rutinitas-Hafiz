package com.rutinitas.hafiz.ui.compose

import android.content.Context
import android.graphics.Typeface
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.sp

@Immutable
data class RutinitasPalette(
    val isDark: Boolean,
    val bgPure: Color,
    val bgSurface: Color,
    val bgSubtle: Color,
    val bgHover: Color,
    val bgPress: Color,
    val borderHairline: Color,
    val borderMid: Color,
    val borderStrong: Color,
    val textPrimary: Color,
    val textSecondary: Color,
    val textMuted: Color,
    val accent: Color,
    val accentText: Color,
    val accentHover: Color,
    val accentInk: Color,
    val accentSoft: Color,
    val accentBorder: Color,
    val accentPressBg: Color,
    val accentShadow3d: Color,
    val neutralShadow3d: Color,
    val chipShadow3d: Color,
    val accentShadowGlow: Color,
    val neutralShadowGlow: Color,
    val pressedInsetPrimary: Color,
    val pressedInsetNeutral: Color,
    val disabledBg: Color,
    val disabledBorder: Color,
    val disabledText: Color,
    val scrim: Color,
    val logWell: Color,
    val logHead: Color,
    val warnBg: Color,
    val warnBorder: Color,
    val warnText: Color,
    val dangerText: Color,
    val ibadahOnTime: Color,
    val ibadahOnTimeSoft: Color,
    val ibadahOnTimeBorder: Color,
    val ibadahOnTimeShadow: Color,
    val ibadahEndTime: Color,
    val ibadahEndTimeSoft: Color,
    val ibadahEndTimeShadow: Color,
    val ibadahUnrecorded: Color,
    val sleepZoneBg: Color,
    val fastingBg: Color,
    val fastingBorder: Color
)

val LightRutinitasPalette = RutinitasPalette(
    isDark = false,
    bgPure = Color(0xFFF5F7F3),
    bgSurface = Color(0xFFFFFFFF),
    bgSubtle = Color(0xFFEFF3EF),
    bgHover = Color(0xFFE7ECE8),
    bgPress = Color(0xFFDEE6E0),
    borderHairline = Color(0xFFE3E9E3),
    borderMid = Color(0xFFC9D4CA),
    borderStrong = Color(0xFF94A596),
    textPrimary = Color(0xFF17231D),
    textSecondary = Color(0xFF44574C),
    textMuted = Color(0xFF6B7E72),
    accent = Color(0xFF15745A),
    accentText = Color(0xFF15745A),
    accentHover = Color(0xFF105F49),
    accentInk = Color(0xFFFFFFFF),
    accentSoft = Color(0xFFE8F4ED),
    accentBorder = Color(0xFFCDE7D9),
    accentPressBg = Color(0xFF08392B),
    accentShadow3d = Color(0xFF0B4937),
    neutralShadow3d = Color(0xFFB5C3B7),
    chipShadow3d = Color(0xFF15745A),
    accentShadowGlow = Color(0x2915745A),    // rgba(21, 116, 90, 0.16)
    neutralShadowGlow = Color(0x14183022),   // rgba(24, 48, 34, 0.08)
    pressedInsetPrimary = Color(0x40000000), // rgba(0, 0, 0, 0.25)
    pressedInsetNeutral = Color(0x1F17231D), // rgba(23, 35, 29, 0.12)
    disabledBg = Color(0xFFE9EEEA),
    disabledBorder = Color(0xFFD3DDD5),
    disabledText = Color(0xFF6B7E72),
    scrim = Color(0x6117231D),
    logWell = Color(0xFFEAEFE9),
    logHead = Color(0xFFE2E9E1),
    warnBg = Color(0xFFFFF6E5),
    warnBorder = Color(0xFFE4C585),
    warnText = Color(0xFF7A4E00),
    dangerText = Color(0xFFB42318),
    ibadahOnTime = Color(0xFF43A07C),
    ibadahOnTimeSoft = Color(0xFFEBF7F1),
    ibadahOnTimeBorder = Color(0xFFBEE3D1),
    ibadahOnTimeShadow = Color(0xFF2C7358),
    ibadahEndTime = Color(0xFF7D9082),
    ibadahEndTimeSoft = Color(0xFFECEFEA),
    ibadahEndTimeShadow = Color(0xFF6B7E70),
    ibadahUnrecorded = Color(0xFFD7E0D8),
    sleepZoneBg = Color(0xFFE4EAE4),
    fastingBg = Color(0xFFF6F1DE),
    fastingBorder = Color(0xFFD6C48A)
)

val DarkRutinitasPalette = RutinitasPalette(
    isDark = true,
    bgPure = Color(0xFF0F1612),
    bgSurface = Color(0xFF17211B),
    bgSubtle = Color(0xFF1D2A22),
    bgHover = Color(0xFF25342B),
    bgPress = Color(0xFF2C3D32),
    borderHairline = Color(0xFF26372D),
    borderMid = Color(0xFF3A5142),
    borderStrong = Color(0xFF718A78),
    textPrimary = Color(0xFFEEF4EF),
    textSecondary = Color(0xFFC6D3C8),
    textMuted = Color(0xFF95A899),
    accent = Color(0xFF63C69A),
    accentText = Color(0xFF63C69A),
    accentHover = Color(0xFF7BD2AA),
    accentInk = Color(0xFF0B2619),
    accentSoft = Color(0xFF1A3829),
    accentBorder = Color(0xFF315B43),
    accentPressBg = Color(0xFFA3E7C9),
    accentShadow3d = Color(0xFF378D66),
    neutralShadow3d = Color(0xFF3A5142),
    chipShadow3d = Color(0xFF3B936B),
    accentShadowGlow = Color(0x3863C69A),    // rgba(99, 198, 154, 0.22)
    neutralShadowGlow = Color(0x66000000),   // rgba(0, 0, 0, 0.40)
    pressedInsetPrimary = Color(0x2E0B2619), // rgba(11, 38, 25, 0.18)
    pressedInsetNeutral = Color(0x47000000), // rgba(0, 0, 0, 0.28)
    disabledBg = Color(0xFF1D2A22),
    disabledBorder = Color(0xFF2E4236),
    disabledText = Color(0xFF95A899),
    scrim = Color(0x9E000000),
    logWell = Color(0xFF1A251E),
    logHead = Color(0xFF202D25),
    warnBg = Color(0xFF2D2516),
    warnBorder = Color(0xFF6E5523),
    warnText = Color(0xFFF3C86A),
    dangerText = Color(0xFFF28B82),
    ibadahOnTime = Color(0xFF429D76),
    ibadahOnTimeSoft = Color(0xFF183024),
    ibadahOnTimeBorder = Color(0xFF2C5340),
    ibadahOnTimeShadow = Color(0xFF286A4E),
    ibadahEndTime = Color(0xFF6F8476),
    ibadahEndTimeSoft = Color(0xFF252E28),
    ibadahEndTimeShadow = Color(0xFF485C4E),
    ibadahUnrecorded = Color(0xFF24332A),
    sleepZoneBg = Color(0xFF1A241E),
    fastingBg = Color(0xFF2A2618),
    fastingBorder = Color(0xFF6B5B2A)
)

@Immutable
data class RutinitasFonts(
    val sans: FontFamily,
    val mono: FontFamily
)

val LocalRutinitasPalette = staticCompositionLocalOf { LightRutinitasPalette }
val LocalRutinitasFonts = staticCompositionLocalOf {
    RutinitasFonts(sans = FontFamily.SansSerif, mono = FontFamily.Monospace)
}
val LocalTapFeedback = staticCompositionLocalOf<(Boolean) -> Unit> { {} }

private fun loadFontFamily(context: Context, regularPath: String, boldPath: String, fallback: FontFamily): FontFamily {
    return try {
        val am = context.assets
        FontFamily(
            Font(regularPath, am, FontWeight.Normal),
            Font(regularPath, am, FontWeight.Medium),
            Font(boldPath, am, FontWeight.SemiBold),
            Font(boldPath, am, FontWeight.Bold)
        )
    } catch (_: Exception) {
        fallback
    }
}

@Composable
fun RutinitasTheme(
    themePreference: String,
    isRtl: Boolean = false,
    onTapFeedback: (isPrimary: Boolean) -> Unit = {},
    content: @Composable () -> Unit
) {
    val systemDark = isSystemInDarkTheme()
    val useDark = when (themePreference) {
        "dark" -> true
        "light" -> false
        else -> systemDark
    }
    val palette = if (useDark) DarkRutinitasPalette else LightRutinitasPalette
    val context = LocalContext.current
    val fonts = remember(context) {
        RutinitasFonts(
            sans = loadFontFamily(
                context,
                "fonts/Inter-Regular.otf",
                "fonts/Inter-SemiBold.otf",
                FontFamily.SansSerif
            ),
            mono = loadFontFamily(
                context,
                "fonts/JetBrainsMono-Regular.ttf",
                "fonts/JetBrainsMono-Bold.ttf",
                FontFamily.Monospace
            )
        )
    }
    val colorScheme = if (useDark) {
        darkColorScheme(
            primary = palette.accent,
            onPrimary = palette.accentInk,
            primaryContainer = palette.accentSoft,
            onPrimaryContainer = palette.accentText,
            background = palette.bgPure,
            onBackground = palette.textPrimary,
            surface = palette.bgSurface,
            onSurface = palette.textPrimary,
            surfaceVariant = palette.bgSubtle,
            onSurfaceVariant = palette.textSecondary,
            outline = palette.borderMid
        )
    } else {
        lightColorScheme(
            primary = palette.accent,
            onPrimary = palette.accentInk,
            primaryContainer = palette.accentSoft,
            onPrimaryContainer = palette.accentText,
            background = palette.bgPure,
            onBackground = palette.textPrimary,
            surface = palette.bgSurface,
            onSurface = palette.textPrimary,
            surfaceVariant = palette.bgSubtle,
            onSurfaceVariant = palette.textSecondary,
            outline = palette.borderMid
        )
    }
    val typography = remember(fonts) {
        Typography(
            titleLarge = TextStyle(fontFamily = fonts.sans, fontWeight = FontWeight.Bold, fontSize = 20.sp),
            titleMedium = TextStyle(fontFamily = fonts.sans, fontWeight = FontWeight.SemiBold, fontSize = 16.sp),
            bodyLarge = TextStyle(fontFamily = fonts.sans, fontWeight = FontWeight.Normal, fontSize = 15.sp),
            bodyMedium = TextStyle(fontFamily = fonts.sans, fontWeight = FontWeight.Normal, fontSize = 13.sp),
            labelLarge = TextStyle(fontFamily = fonts.mono, fontWeight = FontWeight.Bold, fontSize = 13.sp),
            labelSmall = TextStyle(fontFamily = fonts.mono, fontWeight = FontWeight.Normal, fontSize = 11.sp)
        )
    }
    val layoutDir = if (isRtl) LayoutDirection.Rtl else LayoutDirection.Ltr

    CompositionLocalProvider(
        LocalRutinitasPalette provides palette,
        LocalRutinitasFonts provides fonts,
        LocalTapFeedback provides onTapFeedback,
        LocalLayoutDirection provides layoutDir
    ) {
        MaterialTheme(
            colorScheme = colorScheme,
            typography = typography,
            content = content
        )
    }
}

object Rutinitas {
    val colors: RutinitasPalette
        @Composable get() = LocalRutinitasPalette.current
    val fonts: RutinitasFonts
        @Composable get() = LocalRutinitasFonts.current
}
