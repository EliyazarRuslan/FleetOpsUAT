package com.goldbell.fleetops.ui.vouchers

import androidx.compose.runtime.Composable
import androidx.compose.ui.tooling.preview.Preview
import com.goldbell.fleetops.ui.theme.FleetOpsTheme
import com.goldbell.fleetops.ui.vouchers.model.VoucherStatus
import com.goldbell.fleetops.ui.vouchers.model.VoucherType
import com.goldbell.fleetops.ui.vouchers.model.VoucherUi

/**
 * Hilt-free preview for [VouchersScreen]. Uses inline literal rows so the
 * preview pane keeps working after mock-data deletion.
 */
private val PREVIEW_VOUCHERS: List<VoucherUi> = listOf(
    VoucherUi(
        id = "vch-26041a",
        ref = "VCH-26041A",
        customer = "JT International",
        type = VoucherType.RECOVERY,
        amountSgd = "S$ 250.00",
        status = VoucherStatus.REDEEMED,
        issuedAt = "08:42",
    ),
    VoucherUi(
        id = "vch-26041b",
        ref = "VCH-26041B",
        customer = "Teckwah Logistics",
        type = VoucherType.RECOVERY,
        amountSgd = "S$ 480.00",
        status = VoucherStatus.ISSUED,
        issuedAt = "09:15",
    ),
    VoucherUi(
        id = "vch-26041c",
        ref = "VCH-26041C",
        customer = "Samsung SDS Asia",
        type = VoucherType.EXCHANGE,
        amountSgd = "S$ 120.00",
        status = VoucherStatus.SENT,
        issuedAt = "09:48",
    ),
)

@Preview(showBackground = true, widthDp = 390, heightDp = 844)
@Composable
private fun VouchersScreenPreview() {
    FleetOpsTheme {
        VouchersScreenContent(
            state = VouchersViewModel.State(
                typeFilter = VoucherType.ALL,
                allItems = PREVIEW_VOUCHERS,
                issuedToday = 12,
                redeemedToday = 3,
            ),
            onTypeFilterChange = {},
            onRefresh = {},
            onIssueVoucher = {},
            onVoucherAction = { _, _, _ -> },
            onTabSelect = {},
        )
    }
}
