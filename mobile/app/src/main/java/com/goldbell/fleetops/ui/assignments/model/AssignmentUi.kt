package com.goldbell.fleetops.ui.assignments.model

import com.goldbell.fleetops.data.network.AssignmentDto

/**
 * Display model for an assignment row.
 *
 * The upstream [AssignmentDto] is owned by the networking agent and only exposes
 * a subset of fields today. We adapt here so the UI can evolve independently;
 * when the DTO gains `vehicleNumber`, `severity`, etc. this mapper is the only
 * place that needs to change.
 */
data class AssignmentUi(
    val id: String,
    val vehicleNumber: String,
    val vehicleModel: String,
    val severity: Severity,
    val urgency: Urgency,
    val summary: String,
    val location: String,
    val reportedAt: String?,
    val status: String,
) {
    enum class Severity { LOW, MEDIUM, HIGH, UNKNOWN }
    enum class Urgency { ROUTINE, URGENT, CRITICAL, UNKNOWN }
}

fun AssignmentDto.toUi(): AssignmentUi = AssignmentUi(
    id = id,
    vehicleNumber = assetId ?: workOrderId ?: "—",
    vehicleModel = "",
    severity = AssignmentUi.Severity.UNKNOWN,
    urgency = AssignmentUi.Urgency.UNKNOWN,
    summary = title,
    location = customerName ?: "",
    reportedAt = assignedAt,
    status = status,
)
