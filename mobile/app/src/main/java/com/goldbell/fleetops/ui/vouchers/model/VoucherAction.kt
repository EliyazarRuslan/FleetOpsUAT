package com.goldbell.fleetops.ui.vouchers.model

/**
 * Closed set of in-row actions exposed by a voucher card.
 *
 * The screen surfaces only the subset that is meaningful for the current
 * [VoucherStatus] — e.g. SEND is only offered on `ISSUED`; REDEEM only on
 * `SENT`. VOID is offered until the voucher reaches a terminal state.
 *
 * Wiring (sheet, navigation, API call) is the responsibility of the host;
 * the screen merely emits `(voucher, action)` pairs.
 */
enum class VoucherAction { SEND, REDEEM, VOID }
