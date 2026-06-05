package com.goldbell.fleetops.ui.recoveries.components

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.LocalShipping
import androidx.compose.material.icons.outlined.Place
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.goldbell.fleetops.ui.components.StatusChip
import com.goldbell.fleetops.ui.recoveries.model.RecoveryUi
import com.goldbell.fleetops.ui.recoveries.model.RecoveryUrgency
import com.goldbell.fleetops.ui.theme.PillTone

/**
 * One row on the Recoveries screen.
 *
 * Stock M3 [Card] with:
 *  - Leading 36dp gold-tint avatar with a truck glyph
 *  - Plate / customer / location stack
 *  - Trailing [StatusChip] coloured by urgency (Red = URGENT, Gold = OPEN,
 *    Green = RESOLVED)
 *  - Action row (Dispatch Tow / Issue Voucher) only visible while the
 *    recovery is actionable (URGENT or OPEN). Resolved rows hide it.
 */
@Composable
fun RecoveryRow(
    item: RecoveryUi,
    onClick: () -> Unit,
    onDispatchTow: () -> Unit = {},
    onIssueVoucher: () -> Unit = {},
    modifier: Modifier = Modifier,
) {
    val showActions = item.urgency == RecoveryUrgency.URGENT ||
        item.urgency == RecoveryUrgency.OPEN
    Card(
        modifier = modifier
            .fillMaxWidth()
            .clickable(onClick = onClick),
        colors = CardDefaults.cardColors(
            containerColor = MaterialTheme.colorScheme.surface,
        ),
        elevation = CardDefaults.cardElevation(defaultElevation = 1.dp),
        shape = RoundedCornerShape(12.dp),
    ) {
        Column(modifier = Modifier.padding(16.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                LeadingAvatar()
                Spacer(Modifier.width(12.dp))
                MiddleColumn(
                    plate = item.plate,
                    customer = item.customer,
                    location = item.location,
                    time = item.time,
                    incidentType = item.incidentType,
                    modifier = Modifier.weight(1f),
                )
                Spacer(Modifier.width(8.dp))
                StatusChip(
                    text = item.urgency.name,
                    tone = item.urgency.tone(),
                )
            }
            if (showActions) {
                Spacer(Modifier.size(8.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    TextButton(onClick = onDispatchTow) { Text("Dispatch Tow") }
                    TextButton(onClick = onIssueVoucher) { Text("Issue Voucher") }
                }
            }
        }
    }
}

@Composable
private fun LeadingAvatar() {
    Box(
        modifier = Modifier
            .size(36.dp)
            .background(
                color = MaterialTheme.colorScheme.primary.copy(alpha = 0.18f),
                shape = CircleShape,
            ),
        contentAlignment = Alignment.Center,
    ) {
        Icon(
            imageVector = Icons.Outlined.LocalShipping,
            contentDescription = null,
            tint = MaterialTheme.colorScheme.primary,
            modifier = Modifier.size(18.dp),
        )
    }
}

@Composable
private fun MiddleColumn(
    plate: String,
    customer: String,
    location: String,
    time: String,
    incidentType: String?,
    modifier: Modifier = Modifier,
) {
    Column(modifier = modifier) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Text(
                text = plate,
                style = MaterialTheme.typography.titleMedium.copy(
                    fontWeight = FontWeight.SemiBold,
                ),
                color = MaterialTheme.colorScheme.onSurface,
                maxLines = 1,
            )
            incidentType?.categoryTone()?.let { tone ->
                StatusChip(text = incidentType.uppercase(), tone = tone)
            }
        }
        Text(
            text = customer,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurface,
            maxLines = 1,
        )
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            Icon(
                imageVector = Icons.Outlined.Place,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.size(12.dp),
            )
            Text(
                text = location,
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
                modifier = Modifier.weight(1f, fill = false),
            )
            Spacer(Modifier.width(8.dp))
            Text(
                text = time,
                style = MaterialTheme.typography.labelSmall.copy(
                    fontFamily = FontFamily.Monospace,
                    fontSize = 11.sp,
                ),
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
}

private fun RecoveryUrgency.tone(): PillTone = when (this) {
    RecoveryUrgency.URGENT -> PillTone.Red
    RecoveryUrgency.OPEN -> PillTone.Gold
    RecoveryUrgency.RESOLVED -> PillTone.Green
}

/**
 * Map the backend incident-type tag onto a [PillTone].
 *
 * - `ACCIDENT` → red (high-severity collisions)
 * - `BREAKDOWN` → gold (operationally degraded but not critical)
 * - anything else → null so the chip is omitted entirely
 */
private fun String.categoryTone(): PillTone? = when (trim().uppercase()) {
    "ACCIDENT" -> PillTone.Red
    "BREAKDOWN" -> PillTone.Gold
    else -> null
}
