package com.goldbell.fleetops.ui.vouchers.components

import androidx.compose.runtime.Composable
import androidx.compose.ui.tooling.preview.Preview
import com.goldbell.fleetops.ui.theme.FleetOpsTheme
import com.goldbell.fleetops.ui.vouchers.model.VoucherStatus
import com.goldbell.fleetops.ui.vouchers.model.VoucherType
import com.goldbell.fleetops.ui.vouchers.model.VoucherUi

/**
 * Hilt-free previews for [VoucherRow]. Inline literal models cover the action
 * variants driven by [VoucherStatus]: ISSUED (Send / Void), SENT (Redeem /
 * Void) and a terminal REDEEMED row (actions replaced by the issued-at
 * timestamp caption). Callbacks are no-ops.
 */
private val PREVIEW_ISSUED = VoucherUi(
    id = "vch-26041b",
    ref = "VCH-26041B",
    customer = "Teckwah Logistics",
    type = VoucherType.RECOVERY,
    amountSgd = "S$ 480.00",
    status = VoucherStatus.ISSUED,
    issuedAt = "09:15",
)

private val PREVIEW_SENT = VoucherUi(
    id = "vch-26041c",
    ref = "VCH-26041C",
    customer = "Samsung SDS Asia",
    type = VoucherType.EXCHANGE,
    amountSgd = "S$ 120.00",
    status = VoucherStatus.SENT,
    issuedAt = "09:48",
)

private val PREVIEW_REDEEMED = VoucherUi(
    id = "vch-26041a",
    ref = "VCH-26041A",
    customer = "JT International",
    type = VoucherType.RECOVERY,
    amountSgd = "S$ 250.00",
    status = VoucherStatus.REDEEMED,
    issuedAt = "08:42",
)

@Preview(showBackground = true, widthDp = 390)
@Composable
private fun VoucherRowIssuedPreview() {
    FleetOpsTheme {
        VoucherRow(voucher = PREVIEW_ISSUED, onAction = {})
    }
}

@Preview(showBackground = true, widthDp = 390)
@Composable
private fun VoucherRowSentPreview() {
    FleetOpsTheme {
        VoucherRow(voucher = PREVIEW_SENT, onAction = {})
    }
}

@Preview(showBackground = true, widthDp = 390)
@Composable
private fun VoucherRowRedeemedPreview() {
    FleetOpsTheme {
        VoucherRow(voucher = PREVIEW_REDEEMED, onAction = {})
    }
}
