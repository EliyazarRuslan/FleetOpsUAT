package com.goldbell.fleetops.ui.theme

import androidx.compose.ui.graphics.Color

// ============================================================================
// GBCR CRM — Industrial-Luxury palette.
// Source: DESIGN.md. Keep in sync with web app's globals.css.
// ============================================================================

// Gold — primary action + value signal.
val Gold = Color(0xFFF5A623)
val GoldLight = Color(0xFFF6B243)       // gradient top
val GoldDark = Color(0xFFD48E1A)        // hover / active
val GoldSoft = Color(0xFFFAF7F4)        // pill/badge bg
val GoldAccessible = Color(0xFF8A5A00)  // small text on light bg
val GoldAccessibleDark = Color(0xFF6F4800)

// Neutrals — charcoal / cream / warm borders.
val Charcoal = Color(0xFF1C1C1E)
val CharcoalLight = Color(0xFF2A2A2C)
val Cream = Color(0xFFF5F0EB)       // page background
val WarmBorder = Color(0xFFE8E0D8)
val MutedBg = Color(0xFFFCFAF7)     // card hover / alt row

// Slate ramp — captions + body.
val Slate400 = Color(0xFF94A3B8)
val Slate500 = Color(0xFF64748B)
val Slate600 = Color(0xFF475569)
val Slate700 = Color(0xFF334155)

// Semantic tones.
val Emerald700 = Color(0xFF047857)
val Emerald100 = Color(0xFFD1FAE5)
val Amber800 = Color(0xFF92400E)
val Amber100 = Color(0xFFFEF3C7)
val Red600 = Color(0xFFDC2626)
val Red100 = Color(0xFFFEE2E2)
val Blue700 = Color(0xFF1D4ED8)
val Blue100 = Color(0xFFDBEAFE)

// Legacy aliases — retained so existing composables don't break mid-migration.
val FleetRed = Red600
val FleetRedDark = Color(0xFFB91C1C)
val FleetRedContainer = Red100
val OnFleetRedContainer = Color(0xFF7F1D1D)
val Ink900 = Charcoal
val Ink700 = Slate700
val Ink500 = Slate500
val Ink100 = Cream
val Surface = Color(0xFFFFFFFF)
val SurfaceVariant = MutedBg
val StatusAmber = Amber800
val StatusGreen = Emerald700
val StatusSlate = Slate600
