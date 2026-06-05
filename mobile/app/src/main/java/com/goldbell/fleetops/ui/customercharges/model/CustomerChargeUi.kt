package com.goldbell.fleetops.ui.customercharges.model

/**
 * Segmented-control filter for the Charges screen. `ALL` is the default.
 *
 * Note: v1 of the segmented control surfaces only ALL / DRAFT / SENT / PAID
 * because six tabs overflow at 390dp. WAIVED and DISPUTED are kept in the
 * enum so rows still render their pills correctly and the filter can be
 * expanded later without an API break.
 */
enum class ChargeStatus { ALL, DRAFT, SENT, PAID, WAIVED, DISPUTED }

/**
 * Category of a customer charge. Used for the small uppercase gold label on
 * each row.
 */
enum class ChargeCategory {
    CLAIM_OWN_DAMAGE,
    CLAIM_THIRD_PARTY,
    WORKSHOP_PASSTHROUGH,
    TOW_PASSTHROUGH,
    MISC,
}

/**
 * Human-readable label for a [ChargeCategory]. Kept out of the enum body so
 * translations (or backend-supplied labels) can replace it without churning
 * the enum values themselves.
 */
fun ChargeCategory.label(): String = when (this) {
    ChargeCategory.CLAIM_OWN_DAMAGE -> "Claim · Own Damage"
    ChargeCategory.CLAIM_THIRD_PARTY -> "Claim · Third Party"
    ChargeCategory.WORKSHOP_PASSTHROUGH -> "Workshop · Passthrough"
    ChargeCategory.TOW_PASSTHROUGH -> "Tow · Passthrough"
    ChargeCategory.MISC -> "Misc"
}

/**
 * Display-only model for a row on the Charges screen. Amount is pre-formatted
 * (e.g. "S$ 1,250.00"); the UI does not need to know locale or currency.
 */
data class CustomerChargeUi(
    val id: String,
    val ref: String,
    val customer: String,
    val category: ChargeCategory,
    val amountSgd: String,
    val status: ChargeStatus,
    val createdAt: String,
)
