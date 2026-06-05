package com.goldbell.fleetops.ui.recoveries.model

/**
 * Closed set of recovery urgency states. Drives both the segmented filter pill
 * at the top of [com.goldbell.fleetops.ui.recoveries.RecoveriesScreen] and the
 * trailing gradient status pill on each row.
 *
 * Mirrors the `'URGENT' | 'OPEN' | 'RESOLVED'` union from
 * `src/app/design-preview/mobile/_variants/VariantC.tsx` (`RecoveriesScreen`).
 */
enum class RecoveryUrgency { URGENT, OPEN, RESOLVED }

/**
 * Display model for a single row on the Recoveries screen.
 *
 * @property id Stable key for list diffing — distinct from [plate] because the
 *   same vehicle could theoretically appear twice in a session (e.g. a repeat
 *   recovery). Today the mock data uses `plate` as the id.
 * @property plate Vehicle plate number (e.g. "SNU8247B"). Rendered semibold.
 * @property customer Customer / account name (e.g. "Teckwah Logistics").
 * @property location Pickup or breakdown location (e.g. "Tampines Loop").
 * @property time Wall-clock time of the call-in, rendered in a monospace font.
 * @property urgency Drives the trailing pill colour and the filter buckets.
 * @property incident Short free-text description of what happened — kept on
 *   the model so the detail screen (separate task) can read it without
 *   another fetch.
 * @property incidentType Backend category tag (`ACCIDENT` / `BREAKDOWN` / null).
 *   Drives the small category chip rendered next to the plate. Nullable
 *   because legacy rows may not carry one yet.
 */
data class RecoveryUi(
    val id: String,
    val plate: String,
    val customer: String,
    val location: String,
    val time: String,
    val urgency: RecoveryUrgency,
    val incident: String,
    val incidentType: String? = null,
)
