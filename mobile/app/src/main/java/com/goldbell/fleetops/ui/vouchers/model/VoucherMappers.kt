package com.goldbell.fleetops.ui.vouchers.model

import com.goldbell.fleetops.data.network.VoucherDto
import java.util.Locale

/**
 * Maps a [VoucherDto] from the backend into the row-friendly [VoucherUi].
 *
 * Amount is formatted as `S$ 1,250.00` so the UI never has to know currency
 * or locale. Null / missing amount renders as `S$ 0.00`.
 *
 * Unknown `type` defaults to [VoucherType.RECOVERY]; unknown `status` defaults
 * to [VoucherStatus.ISSUED] so we never crash on a server-side enum churn.
 */
internal fun VoucherDto.toUi(): VoucherUi = VoucherUi(
    id = id,
    ref = ref,
    customer = customerName ?: customerCode ?: "—",
    type = type.toVoucherType(),
    amountSgd = formatAmount(amount),
    status = status.toVoucherStatus(),
    issuedAt = issuedAt.take(16).substringAfter('T').ifBlank { issuedAt },
)

private fun String?.toVoucherType(): VoucherType = when (this?.uppercase()) {
    "RECOVERY" -> VoucherType.RECOVERY
    "EXCHANGE" -> VoucherType.EXCHANGE
    else -> VoucherType.RECOVERY
}

private fun String?.toVoucherStatus(): VoucherStatus = when (this?.uppercase()) {
    "ISSUED" -> VoucherStatus.ISSUED
    "SENT" -> VoucherStatus.SENT
    "REDEEMED" -> VoucherStatus.REDEEMED
    "VOID", "VOIDED" -> VoucherStatus.VOID
    else -> VoucherStatus.ISSUED
}

private fun formatAmount(value: Double?): String =
    "S$ " + String.format(Locale.US, "%,.2f", value ?: 0.0)
