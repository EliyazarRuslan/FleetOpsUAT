package com.goldbell.fleetops.ui.vouchers.model

/**
 * Filter discriminator for the Vouchers screen segmented control. `ALL` is the
 * default and includes every voucher regardless of [VoucherType].
 */
enum class VoucherType { ALL, RECOVERY, EXCHANGE }

/**
 * Lifecycle state of a voucher. Maps 1:1 onto the trailing status pill on each
 * row: ISSUED → Slate, SENT → Blue, REDEEMED → Green, VOID → Rose.
 */
enum class VoucherStatus { ISSUED, SENT, REDEEMED, VOID }

/**
 * Display-only model for a row on the Vouchers screen. Amounts are pre-formatted
 * (e.g. "S$ 250.00") so the UI does not need to know about locale or currency.
 */
data class VoucherUi(
    val id: String,
    val ref: String,
    val customer: String,
    val type: VoucherType,
    val amountSgd: String,
    val status: VoucherStatus,
    val issuedAt: String,
)
