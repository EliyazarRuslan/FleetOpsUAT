package com.goldbell.fleetops.ui.customercharges.model

/**
 * Closed set of in-row actions exposed by a customer-charge card.
 *
 * Per the current design only a subset is meaningful per [ChargeStatus]:
 *  - DRAFT → SEND / WAIVE
 *  - SENT → MARK_PAID / WAIVE / DISPUTE
 *  - DISPUTED → SEND (resend) / WAIVE
 *  - PAID / WAIVED → no actions
 *
 * The screen emits `(charge, action)` pairs; routing and side-effects live
 * with the host.
 */
enum class ChargeAction { SEND, MARK_PAID, WAIVE, DISPUTE }
