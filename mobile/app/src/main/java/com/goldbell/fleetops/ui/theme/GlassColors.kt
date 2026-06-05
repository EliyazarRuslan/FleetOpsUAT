package com.goldbell.fleetops.ui.theme

import androidx.compose.ui.graphics.Color

/**
 * Liquid Glass / iOS 26 palette — port of `src/app/design-preview/mobile/_variants/VariantC.tsx`.
 *
 * This is a parallel palette that lives alongside the existing industrial-luxury
 * tokens in [Color.kt]. It is consumed by composables under
 * `com.goldbell.fleetops.ui.glass.*` to render the frosted-glass screen variant.
 *
 * Translucency notes:
 *  - alpha 0x73 ≈ 45% (used for primary glass fill)
 *  - alpha 0x99 ≈ 60% (used for the 1dp glass border)
 *  - alpha 0x14 ≈ 8%  (used for soft drop shadows)
 *
 * On API < 31 we cannot do a real backdrop blur, so the surfaces rely on this
 * tinted fill + light border + soft elevation to read as "frosted".
 */
object GlassPalette {
    // Ambient page-background gradient (top-left → bottom-right).
    val BgGradientStart = Color(0xFFFEF3C7)
    val BgGradientMid = Color(0xFFFFE4E6)
    val BgGradientEnd = Color(0xFFDBEAFE)

    // Decorative blurred radial blobs sitting behind the glass surfaces.
    val BlobGold = Color(0xFFF8B324)
    val BlobRose = Color(0xFFF472B6)
    val BlobBlue = Color(0xFF3B82F6)

    // Foreground ink ramp.
    val Ink = Color(0xFF111213)
    val InkSoft = Color(0xFF46474A)
    val InkMuted = Color(0xFF6B6F75)

    // Primary accent (gold gradient used on active controls + FABs).
    val AccentGold = Color(0xFFF8B324)
    val AccentGoldPressed = Color(0xFFDCAE2C)

    // Semantic tones.
    val Success = Color(0xFF1F9D55)
    val SuccessSoft = Color(0xFFD1FAE5)
    val Alert = Color(0xFFE03A3A)
    val AlertSoft = Color(0xFFFEE2E2)
    val Info = Color(0xFF3B82F6)
    val InfoSoft = Color(0xFFDBEAFE)

    // Glass surface tokens — translucent white over the ambient gradient.
    val GlassFill = Color(0x73FFFFFF)
    val GlassStroke = Color(0x99FFFFFF)
    val GlassShadow = Color(0x14000000)

    // Gradient endpoints for the status pills (start = light end, end = dark end).
    val PillRedStart = Color(0xFFEF4444)
    val PillRedEnd = Color(0xFFB91C1C)
    val PillGoldStart = Color(0xFFF59E0B)
    val PillGoldEnd = Color(0xFFB45309)
    val PillBlueStart = Color(0xFF3B82F6)
    val PillBlueEnd = Color(0xFF1D4ED8)
    val PillGreenStart = Color(0xFF10B981)
    val PillGreenEnd = Color(0xFF047857)
    val PillRoseStart = Color(0xFFEC4899)
    val PillRoseEnd = Color(0xFFBE185D)
    val PillSlateStart = Color(0xFF64748B)
    val PillSlateEnd = Color(0xFF334155)
}

/**
 * Closed set of gradient tones used by status pills, stat-tile halos, and the
 * active tab-bar indicator. Each tone resolves to a pair of [Color]s that get
 * passed to `Brush.linearGradient`.
 */
sealed class PillTone(val start: Color, val end: Color) {
    data object Red : PillTone(GlassPalette.PillRedStart, GlassPalette.PillRedEnd)
    data object Gold : PillTone(GlassPalette.PillGoldStart, GlassPalette.PillGoldEnd)
    data object Blue : PillTone(GlassPalette.PillBlueStart, GlassPalette.PillBlueEnd)
    data object Green : PillTone(GlassPalette.PillGreenStart, GlassPalette.PillGreenEnd)
    data object Rose : PillTone(GlassPalette.PillRoseStart, GlassPalette.PillRoseEnd)
    data object Slate : PillTone(GlassPalette.PillSlateStart, GlassPalette.PillSlateEnd)
}
