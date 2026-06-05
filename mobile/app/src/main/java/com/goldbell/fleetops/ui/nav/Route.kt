package com.goldbell.fleetops.ui.nav

/**
 * Typed route identifiers for the Compose navigation graph.
 *
 * Kept deliberately string-based (rather than kotlinx-serialization typed nav)
 * so additive agents can merge routes without depending on extra libraries.
 *
 * Other agents (auth, push, sync, ...) should add entries here as they land
 * rather than redeclaring route strings inline.
 */
object Route {
    /** Assignments list — top of the authenticated graph. */
    const val Assignments: String = "assignments"

    /** Breakdown / accident form. `assignmentId` is a required path arg. */
    private const val FormBase: String = "form"
    const val FormArgAssignmentId: String = "assignmentId"
    const val FormPattern: String = "$FormBase/{$FormArgAssignmentId}"

    /** Build a concrete form route for a given assignment id. */
    fun form(assignmentId: String): String = "$FormBase/$assignmentId"

    /** Detailing inspection form. `assignmentId` is the fc_detailing_jobs row id. */
    private const val DetailingBase: String = "detailing"
    const val DetailingArgAssignmentId: String = "assignmentId"
    const val DetailingPattern: String = "$DetailingBase/{$DetailingArgAssignmentId}"

    fun detailing(assignmentId: String): String = "$DetailingBase/$assignmentId"

    /** Recoveries / breakdown queue (Variant C glass redesign). */
    const val Recoveries: String = "recoveries"

    /** Recovery detail — opened from a row in [Recoveries]. */
    const val RecoveryArgId: String = "recoveryId"
    const val RecoveryDetailPattern: String = "recovery/{$RecoveryArgId}"

    /** Build a concrete recovery-detail route for a given id. */
    fun recoveryDetail(id: String): String = "recovery/$id"

    /** Vouchers list (issued recovery + exchange vouchers). */
    const val Vouchers: String = "vouchers"

    /** Customer charges ledger. */
    const val CustomerCharges: String = "customer-charges"
}
