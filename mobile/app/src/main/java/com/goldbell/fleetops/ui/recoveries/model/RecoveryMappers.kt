package com.goldbell.fleetops.ui.recoveries.model

import com.goldbell.fleetops.data.network.RecoveryDto

/**
 * Maps a [RecoveryDto] from the backend into the row-friendly [RecoveryUi]
 * model.
 *
 * Urgency rules:
 *  - `urgency == "URGENT"` → [RecoveryUrgency.URGENT]
 *  - `status == "RESOLVED"` → [RecoveryUrgency.RESOLVED] (status wins because a
 *    resolved recovery is no longer actionable regardless of original urgency)
 *  - everything else → [RecoveryUrgency.OPEN]
 *
 * The `time` field is rendered verbatim from `reportedAt`; we do not parse the
 * ISO timestamp here — the UI layer pre-formats already and trimming to HH:mm
 * happens at the source. If a future requirement needs locale-aware time
 * formatting do it here, not in the row composable.
 */
internal fun RecoveryDto.toUi(): RecoveryUi = RecoveryUi(
    id = id,
    plate = vehicleNumber,
    customer = customerName ?: "—",
    location = location ?: "—",
    time = reportedAt.take(16).substringAfter('T').ifBlank { reportedAt },
    urgency = resolveUrgency(),
    incident = summary,
    incidentType = incidentType,
)

private fun RecoveryDto.resolveUrgency(): RecoveryUrgency = when {
    status.equals("RESOLVED", ignoreCase = true) -> RecoveryUrgency.RESOLVED
    urgency.equals("URGENT", ignoreCase = true) -> RecoveryUrgency.URGENT
    else -> RecoveryUrgency.OPEN
}
