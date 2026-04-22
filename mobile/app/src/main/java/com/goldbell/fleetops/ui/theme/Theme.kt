package com.goldbell.fleetops.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable

// Light-only color scheme for v1. A dark scheme can be added once design is ready.
private val FleetOpsLightColors = lightColorScheme(
    primary = FleetRed,
    onPrimary = Surface,
    primaryContainer = FleetRedContainer,
    onPrimaryContainer = OnFleetRedContainer,
    secondary = Ink700,
    onSecondary = Surface,
    tertiary = StatusAmber,
    onTertiary = Surface,
    background = SurfaceVariant,
    onBackground = Ink900,
    surface = Surface,
    onSurface = Ink900,
    surfaceVariant = Ink100,
    onSurfaceVariant = Ink700,
    outline = Ink500,
    error = FleetRedDark,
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
