package com.goldbell.fleetops.ui.vouchers.components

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
import com.goldbell.fleetops.ui.theme.PillTone
import com.goldbell.fleetops.ui.vouchers.model.VoucherAction
import com.goldbell.fleetops.ui.vouchers.model.VoucherStatus
import com.goldbell.fleetops.ui.vouchers.model.VoucherUi

/**
 * Voucher row card.
 *
 * Layout:
 *  - Top row: monospace ref (left) | [StatusChip] (right)
 *  - Customer line (semibold)
 *  - Amount line (right-aligned, semibold, large)
 *  - Action row: contextual `TextButton`s — SEND / VOID for ISSUED, REDEEM /
 *    VOID for SENT. REDEEMED / VOID rows replace actions with a timestamp
 *    caption.
 */
@Composable
fun VoucherRow(
    voucher: VoucherUi,
    onAction: (VoucherAction) -> Unit,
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
                    text = voucher.ref,
                    fontFamily = FontFamily.Monospace,
                    style = MaterialTheme.typography.labelSmall.copy(
                        fontSize = 11.sp,
                        letterSpacing = 0.5.sp,
                    ),
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                StatusChip(text = voucher.status.label(), tone = voucher.status.tone())
            }
            Spacer(Modifier.height(6.dp))
            Text(
                text = voucher.customer,
                style = MaterialTheme.typography.titleMedium.copy(
                    fontWeight = FontWeight.SemiBold,
                ),
                color = MaterialTheme.colorScheme.onSurface,
                maxLines = 1,
            )
            Spacer(Modifier.height(2.dp))
            Text(
                text = voucher.amountSgd,
                style = MaterialTheme.typography.titleLarge.copy(
                    fontWeight = FontWeight.SemiBold,
                ),
                color = MaterialTheme.colorScheme.onSurface,
                modifier = Modifier.fillMaxWidth(),
            )
            Spacer(Modifier.height(4.dp))
            ActionRow(status = voucher.status, issuedAt = voucher.issuedAt, onAction = onAction)
        }
    }
}

@Composable
private fun ActionRow(
    status: VoucherStatus,
    issuedAt: String,
    onAction: (VoucherAction) -> Unit,
) {
    when (status) {
        VoucherStatus.ISSUED -> Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            TextButton(onClick = { onAction(VoucherAction.SEND) }) { Text("Send") }
            TextButton(onClick = { onAction(VoucherAction.VOID) }) { Text("Void") }
        }
        VoucherStatus.SENT -> Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            TextButton(onClick = { onAction(VoucherAction.REDEEM) }) { Text("Redeem") }
            TextButton(onClick = { onAction(VoucherAction.VOID) }) { Text("Void") }
        }
        VoucherStatus.REDEEMED, VoucherStatus.VOID -> Text(
            text = issuedAt,
            style = MaterialTheme.typography.labelSmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

private fun VoucherStatus.label(): String = when (this) {
    VoucherStatus.ISSUED -> "Issued"
    VoucherStatus.SENT -> "Sent"
    VoucherStatus.REDEEMED -> "Redeemed"
    VoucherStatus.VOID -> "Void"
}

private fun VoucherStatus.tone(): PillTone = when (this) {
    VoucherStatus.ISSUED -> PillTone.Slate
    VoucherStatus.SENT -> PillTone.Blue
    VoucherStatus.REDEEMED -> PillTone.Green
    VoucherStatus.VOID -> PillTone.Rose
}
