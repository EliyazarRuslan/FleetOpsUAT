package com.goldbell.fleetops.ui.customercharges.model

import com.goldbell.fleetops.data.network.CustomerChargeDto
import java.util.Locale

/**
 * Maps a [CustomerChargeDto] into the display [CustomerChargeUi].
 *
 * Status / category are mapped from string enums with safe defaults so a
 * server-side rename doesn't crash the screen.
 *
 * Amount is rendered locked to SGD: `S$ 1,250.00`.
 */
internal fun CustomerChargeDto.toUi(): CustomerChargeUi = CustomerChargeUi(
    id = id,
    ref = ref,
    customer = customerName,
    category = category.toChargeCategory(),
    amountSgd = formatAmount(amount),
    status = status.toChargeStatus(),
    createdAt = createdAt.take(16).substringAfter('T').ifBlank { createdAt },
)

private fun String?.toChargeStatus(): ChargeStatus = when (this?.uppercase()) {
    "DRAFT" -> ChargeStatus.DRAFT
    "SENT" -> ChargeStatus.SENT
    "PAID" -> ChargeStatus.PAID
    "WAIVED" -> ChargeStatus.WAIVED
    "DISPUTED" -> ChargeStatus.DISPUTED
    else -> ChargeStatus.DRAFT
}

private fun String?.toChargeCategory(): ChargeCategory = when (this?.uppercase()) {
    "CLAIM_OWN_DAMAGE" -> ChargeCategory.CLAIM_OWN_DAMAGE
    "CLAIM_THIRD_PARTY" -> ChargeCategory.CLAIM_THIRD_PARTY
    "WORKSHOP_PASSTHROUGH" -> ChargeCategory.WORKSHOP_PASSTHROUGH
    "TOW_PASSTHROUGH" -> ChargeCategory.TOW_PASSTHROUGH
    else -> ChargeCategory.MISC
}

private fun formatAmount(value: Double): String =
    "S$ " + String.format(Locale.US, "%,.2f", value)
