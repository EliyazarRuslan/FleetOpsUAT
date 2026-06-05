package com.goldbell.fleetops.ui.customercharges

import androidx.compose.runtime.Composable
import androidx.compose.ui.tooling.preview.Preview
import com.goldbell.fleetops.ui.customercharges.model.ChargeCategory
import com.goldbell.fleetops.ui.customercharges.model.ChargeStatus
import com.goldbell.fleetops.ui.customercharges.model.CustomerChargeUi
import com.goldbell.fleetops.ui.theme.FleetOpsTheme

/**
 * Hilt-free preview for [CustomerChargesScreen]. Uses inline literal rows so
 * the preview survives after mock-data deletion.
 */
private val PREVIEW_CHARGES: List<CustomerChargeUi> = listOf(
    CustomerChargeUi(
        id = "chg-08891a",
        ref = "CHG-08891A",
        customer = "JT International",
        category = ChargeCategory.CLAIM_OWN_DAMAGE,
        amountSgd = "S$ 480.00",
        status = ChargeStatus.SENT,
        createdAt = "08:42",
    ),
    CustomerChargeUi(
        id = "chg-08891b",
        ref = "CHG-08891B",
        customer = "Teckwah Logistics",
        category = ChargeCategory.WORKSHOP_PASSTHROUGH,
        amountSgd = "S$ 850.00",
        status = ChargeStatus.PAID,
        createdAt = "09:15",
    ),
    CustomerChargeUi(
        id = "chg-08891c",
        ref = "CHG-08891C",
        customer = "Samsung SDS Asia",
        category = ChargeCategory.CLAIM_THIRD_PARTY,
        amountSgd = "S$ 1,250.00",
        status = ChargeStatus.DRAFT,
        createdAt = "09:48",
    ),
    CustomerChargeUi(
        id = "chg-08891d",
        ref = "CHG-08891D",
        customer = "Penta Ocean",
        category = ChargeCategory.TOW_PASSTHROUGH,
        amountSgd = "S$ 1,820.00",
        status = ChargeStatus.SENT,
        createdAt = "10:02",
    ),
)

@Preview(showBackground = true, widthDp = 390, heightDp = 844)
@Composable
private fun CustomerChargesScreenPreview() {
    FleetOpsTheme {
        CustomerChargesScreenContent(
            state = CustomerChargesViewModel.State(
                statusFilter = ChargeStatus.ALL,
                allItems = PREVIEW_CHARGES,
                trends = mapOf(
                    ChargeStatus.DRAFT to ("12%" to true),
                    ChargeStatus.SENT to ("3%" to true),
                    ChargeStatus.PAID to ("18%" to true),
                    ChargeStatus.WAIVED to ("2%" to false),
                ),
            ),
            onStatusFilterChange = {},
            onRefresh = {},
            onChargeAction = { _, _, _ -> },
            onTabSelect = {},
        )
    }
}
