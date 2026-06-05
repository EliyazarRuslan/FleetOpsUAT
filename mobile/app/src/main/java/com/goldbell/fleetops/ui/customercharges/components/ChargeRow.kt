package com.goldbell.fleetops.ui.customercharges.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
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
import com.goldbell.fleetops.ui.customercharges.model.ChargeAction
import com.goldbell.fleetops.ui.customercharges.model.ChargeStatus
import com.goldbell.fleetops.ui.customercharges.model.CustomerChargeUi
import com.goldbell.fleetops.ui.customercharges.model.label
import com.goldbell.fleetops.ui.theme.PillTone

/**
 * Customer-charge row card.
 *
 * Layout:
 *  - Top row: monospace ref (left) | [StatusChip] (right)
 *  - Customer line (semibold)
 *  - Small uppercase category caption (`onSurfaceVariant`)
 *  - Amount (right-aligned, semibold, large)
 *  - Action row driven by [ChargeStatus]:
 *    - DRAFT → Send / Waive
 *    - SENT → Mark Paid / Waive / Dispute
 *    - DISPUTED → Resend / Waive
 *    - PAID / WAIVED → no actions
 */
@Composable
fun ChargeRow(
    charge: CustomerChargeUi,
    onAction: (ChargeAction) -> Unit,
    modifier: Modifier = Modifier,
) {
    Card(
        modifier = modifier.fillMaxWidth(),
        colors = CardDefaults.cardColors(
            containerColor = MaterialTheme.colorScheme.surface,
        ),
        elevation = CardDefaults.cardElevation(defaultElevation = 1.dp),
        shape = RoundedCornerShape(12.dp),
    ) {
        Column(modifier = Modifier.padding(16.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Text(
                    text = charge.ref,
                    fontFamily = FontFamily.Monospace,
                    style = MaterialTheme.typography.labelSmall.copy(
                        fontSize = 11.sp,
                        letterSpacing = 0.5.sp,
                    ),
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                StatusChip(text = charge.status.label(), tone = charge.status.tone())
            }
            Spacer(Modifier.height(6.dp))
            Text(
                text = charge.customer,
                style = MaterialTheme.typography.titleMedium.copy(
                    fontWeight = FontWeight.SemiBold,
                ),
                color = MaterialTheme.colorScheme.onSurface,
                maxLines = 1,
            )
            Spacer(Modifier.height(2.dp))
            Text(
                text = charge.category.label().uppercase(),
                style = MaterialTheme.typography.labelSmall.copy(
                    letterSpacing = 0.8.sp,
                    fontWeight = FontWeight.SemiBold,
                ),
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
            )
            Spacer(Modifier.height(4.dp))
            Text(
                text = charge.amountSgd,
                style = MaterialTheme.typography.titleLarge.copy(
                    fontWeight = FontWeight.SemiBold,
                ),
                color = MaterialTheme.colorScheme.onSurface,
                modifier = Modifier.fillMaxWidth(),
            )
            Spacer(Modifier.height(4.dp))
            ActionRow(status = charge.status, onAction = onAction)
        }
    }
}

@Composable
private fun ActionRow(status: ChargeStatus, onAction: (ChargeAction) -> Unit) {
    when (status) {
        ChargeStatus.DRAFT -> Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            TextButton(onClick = { onAction(ChargeAction.SEND) }) { Text("Send") }
            TextButton(onClick = { onAction(ChargeAction.WAIVE) }) { Text("Waive") }
        }
        ChargeStatus.SENT -> Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            TextButton(onClick = { onAction(ChargeAction.MARK_PAID) }) { Text("Mark Paid") }
            TextButton(onClick = { onAction(ChargeAction.WAIVE) }) { Text("Waive") }
            TextButton(onClick = { onAction(ChargeAction.DISPUTE) }) { Text("Dispute") }
        }
        ChargeStatus.DISPUTED -> Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            TextButton(onClick = { onAction(ChargeAction.SEND) }) { Text("Resend") }
            TextButton(onClick = { onAction(ChargeAction.WAIVE) }) { Text("Waive") }
        }
        ChargeStatus.PAID, ChargeStatus.WAIVED, ChargeStatus.ALL -> Unit
    }
}

private fun ChargeStatus.label(): String = when (this) {
    ChargeStatus.ALL -> "All"
    ChargeStatus.DRAFT -> "Draft"
    ChargeStatus.SENT -> "Sent"
    ChargeStatus.PAID -> "Paid"
    ChargeStatus.WAIVED -> "Waived"
    ChargeStatus.DISPUTED -> "Disputed"
}

private fun ChargeStatus.tone(): PillTone = when (this) {
    ChargeStatus.DRAFT -> PillTone.Slate
    ChargeStatus.SENT -> PillTone.Blue
    ChargeStatus.PAID -> PillTone.Green
    ChargeStatus.WAIVED -> PillTone.Rose
    ChargeStatus.DISPUTED -> PillTone.Red
    ChargeStatus.ALL -> PillTone.Slate
}
