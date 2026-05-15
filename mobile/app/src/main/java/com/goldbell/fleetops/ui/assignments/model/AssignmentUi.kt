package com.goldbell.fleetops.ui.assignments.model

import com.goldbell.fleetops.data.network.AssignmentDto

/**
 * Display model for an assignment row. Carries a [type] discriminator so the
 * card UI + navigation can branch between Breakdown and Detailing flows
 * without re-parsing DTO booleans everywhere.
 *
 * Fields irrelevant to the type are simply left null/empty.
 */
data class AssignmentUi(
    val id: String,
    val type: Type,
    val vehicleNumber: String,
    val vehicleModel: String,
    val severity: Severity,
    val urgency: Urgency,
    val summary: String,
    val location: String,
    val reportedAt: String?,
    val status: String,
    // Detailing-only
    val detailing: DetailingInfo? = null,
) {
    enum class Type { BREAKDOWN, DETAILING }
    enum class Severity { LOW, MEDIUM, HIGH, UNKNOWN }
    enum class Urgency { ROUTINE, URGENT, CRITICAL, UNKNOWN }

    /** Subset of fields used only by detailing assignments; kept null otherwise. */
    data class DetailingInfo(
        val dispatchId: String?,
        val detailNo: String?,
        val addressOfDetail: String?,
        val purposeOfDetail: String?,
        val jobPic: String?,
        val replacementVehicle: String?,
        val replacementVehicleModel: String?,
        val startTime: String?,
        val timeSlot: String?,
        val userName: String?,
        val contactNumber: String?,
        val obuNumber: String?,
        val fuelType: String?,
        val company: String?,
        val jobScope: String?,
        val remarks: String?,
        val detailDate: String?,
        val dispatchedAt: String?,
    )
}

fun AssignmentDto.toUi(): AssignmentUi {
    val parsedType = when (type.uppercase()) {
        "DETAILING" -> AssignmentUi.Type.DETAILING
        else -> AssignmentUi.Type.BREAKDOWN
    }

    val severity = when (severity?.uppercase()) {
        "LOW" -> AssignmentUi.Severity.LOW
        "NORMAL", "MEDIUM" -> AssignmentUi.Severity.MEDIUM
        "HIGH", "CRITICAL" -> AssignmentUi.Severity.HIGH
        else -> AssignmentUi.Severity.UNKNOWN
    }
    val urgency = when (urgency?.uppercase()) {
        "ROUTINE", "NON_URGENT" -> AssignmentUi.Urgency.ROUTINE
        "URGENT" -> AssignmentUi.Urgency.URGENT
        "CRITICAL" -> AssignmentUi.Urgency.CRITICAL
        else -> AssignmentUi.Urgency.UNKNOWN
    }

    val isDetailing = parsedType == AssignmentUi.Type.DETAILING
    val summaryText = when {
        !summary.isNullOrBlank() -> summary
        isDetailing -> listOfNotNull(purposeOfDetail, jobScope).joinToString(" • ").ifBlank {
            "Detailing job"
        }
        else -> "Breakdown"
    }
    val locationText = when {
        !location.isNullOrBlank() -> location
        isDetailing && !addressOfDetail.isNullOrBlank() -> addressOfDetail
        else -> ""
    }
    val reportedAtText = when {
        !reportedAt.isNullOrBlank() -> reportedAt
        isDetailing -> dispatchedAt
        else -> null
    }

    val detailing = if (isDetailing) {
        AssignmentUi.DetailingInfo(
            dispatchId = dispatchId,
            detailNo = detailNo,
            addressOfDetail = addressOfDetail,
            purposeOfDetail = purposeOfDetail,
            jobPic = jobPic,
            replacementVehicle = replacementVehicle,
            replacementVehicleModel = replacementVehicleModel,
            startTime = startTime,
            timeSlot = timeSlot,
            userName = userName,
            contactNumber = contactNumber,
            obuNumber = obuNumber,
            fuelType = fuelType,
            company = company,
            jobScope = jobScope,
            remarks = remarks,
            detailDate = detailDate,
            dispatchedAt = dispatchedAt,
        )
    } else null

    return AssignmentUi(
        id = id,
        type = parsedType,
        vehicleNumber = vehicleNumber.orEmpty().ifBlank { "—" },
        vehicleModel = vehicleModel.orEmpty(),
        severity = severity,
        urgency = urgency,
        summary = summaryText,
        location = locationText,
        reportedAt = reportedAtText,
        status = status.orEmpty(),
        detailing = detailing,
    )
}
