package com.goldbell.fleetops.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable

// GBCR CRM Industrial-Luxury palette — gold primary on cream/charcoal.
// Matches web app's globals.css tokens. See DESIGN.md.
private val FleetOpsLightColors = lightColorScheme(
    primary = Gold,
    onPrimary = Charcoal,
    primaryContainer = GoldSoft,
    onPrimaryContainer = GoldAccessibleDark,
    secondary = Charcoal,
    onSecondary = Surface,
    tertiary = Amber800,
    onTertiary = Surface,
    background = Cream,
    onBackground = Charcoal,
    surface = Surface,
    onSurface = Charcoal,
    surfaceVariant = MutedBg,
    onSurfaceVariant = Slate600,
    outline = WarmBorder,
    error = Red600,
    onError = Surface,
)

@Composable
fun FleetOpsTheme(
    content: @Composable () -> Unit,
) {
    MaterialTheme(
        colorScheme = FleetOpsLightColors,
        typography = FleetOpsTypography,
        content = content,
    )
}
