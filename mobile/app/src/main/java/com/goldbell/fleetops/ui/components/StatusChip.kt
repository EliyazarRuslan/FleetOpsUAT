package com.goldbell.fleetops.ui.components

import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.goldbell.fleetops.ui.theme.PillTone

/**
 * Flat status chip — soft-tinted background + semantic foreground text.
 * Replaces the gradient-filled `GradientStatusPill` to avoid expensive draws
 * on low-end devices (Redmi Note 9 Pro reported scroll stutter).
 *
 * Background/foreground colour pairs are derived from Tailwind's 100/700 ramp
 * so each chip stays legible on the white surface used by row cards.
 */
@Composable
fun StatusChip(
    text: String,
    tone: PillTone,
    modifier: Modifier = Modifier,
) {
    val (bg, fg) = tone.flatColors()
    Surface(
        modifier = modifier,
        color = bg,
        shape = RoundedCornerShape(50),
    ) {
        Text(
            text = text,
            color = fg,
            fontSize = 11.sp,
            fontWeight = FontWeight.SemiBold,
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 3.dp),
        )
    }
}

/**
 * Closed map from a [PillTone] to the flat (background, foreground) pair
 * the chip renders with. Kept private so callers cannot accidentally pull
 * the half-built mapping for anything else — go through [StatusChip].
 */
private fun PillTone.flatColors(): Pair<Color, Color> = when (this) {
    PillTone.Red -> Color(0xFFFEE2E2) to Color(0xFFB91C1C)
    PillTone.Gold -> Color(0xFFFEF3C7) to Color(0xFF92400E)
    PillTone.Blue -> Color(0xFFDBEAFE) to Color(0xFF1D4ED8)
    PillTone.Green -> Color(0xFFD1FAE5) to Color(0xFF047857)
    PillTone.Rose -> Color(0xFFFCE7F3) to Color(0xFFBE185D)
    PillTone.Slate -> Color(0xFFE2E8F0) to Color(0xFF334155)
}
