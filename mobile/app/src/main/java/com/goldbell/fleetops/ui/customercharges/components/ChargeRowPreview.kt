package com.goldbell.fleetops.ui.customercharges.components

import androidx.compose.runtime.Composable
import androidx.compose.ui.tooling.preview.Preview
import com.goldbell.fleetops.ui.customercharges.model.ChargeCategory
import com.goldbell.fleetops.ui.customercharges.model.ChargeStatus
import com.goldbell.fleetops.ui.customercharges.model.CustomerChargeUi
import com.goldbell.fleetops.ui.theme.FleetOpsTheme

/**
 * Hilt-free previews for [ChargeRow]. Inline literal models cover the action
 * variants driven by [ChargeStatus]: DRAFT (Send / Waive), SENT (Mark Paid /
 * Waive / Dispute), DISPUTED (Resend / Waive) and a terminal PAID row (no
 * actions). Callbacks are no-ops.
 */
private val PREVIEW_DRAFT = CustomerChargeUi(
    id = "chg-08891c",
    ref = "CHG-08891C",
    customer = "Samsung SDS Asia",
    category = ChargeCategory.CLAIM_THIRD_PARTY,
    amountSgd = "S$ 1,250.00",
    status = ChargeStatus.DRAFT,
    createdAt = "09:48",
)

private val PREVIEW_SENT = CustomerChargeUi(
    id = "chg-08891a",
    ref = "CHG-08891A",
    customer = "JT International",
    category = ChargeCategory.CLAIM_OWN_DAMAGE,
    amountSgd = "S$ 480.00",
    status = ChargeStatus.SENT,
    createdAt = "08:42",
)

private val PREVIEW_DISPUTED = CustomerChargeUi(
    id = "chg-08891d",
    ref = "CHG-08891D",
    customer = "Penta Ocean",
    category = ChargeCategory.TOW_PASSTHROUGH,
    amountSgd = "S$ 1,820.00",
    status = ChargeStatus.DISPUTED,
    createdAt = "10:02",
)

private val PREVIEW_PAID = CustomerChargeUi(
    id = "chg-08891b",
    ref = "CHG-08891B",
    customer = "Teckwah Logistics",
    category = ChargeCategory.WORKSHOP_PASSTHROUGH,
    amountSgd = "S$ 850.00",
    status = ChargeStatus.PAID,
    createdAt = "09:15",
)

@Preview(showBackground = true, widthDp = 390)
@Composable
private fun ChargeRowDraftPreview() {
    FleetOpsTheme {
        ChargeRow(charge = PREVIEW_DRAFT, onAction = {})
    }
}

@Preview(showBackground = true, widthDp = 390)
@Composable
private fun ChargeRowSentPreview() {
    FleetOpsTheme {
        ChargeRow(charge = PREVIEW_SENT, onAction = {})
    }
}

@Preview(showBackground = true, widthDp = 390)
@Composable
private fun ChargeRowDisputedPreview() {
    FleetOpsTheme {
        ChargeRow(charge = PREVIEW_DISPUTED, onAction = {})
    }
}

@Preview(showBackground = true, widthDp = 390)
@Composable
private fun ChargeRowPaidPreview() {
    FleetOpsTheme {
        ChargeRow(charge = PREVIEW_PAID, onAction = {})
    }
}
