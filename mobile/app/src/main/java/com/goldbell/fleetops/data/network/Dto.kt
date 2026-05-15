package com.goldbell.fleetops.data.network

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/**
 * Generic API envelope matching the backend response shape:
 * `{ success: boolean, data: T | null, error: string | null }`.
 */
@Serializable
data class ApiEnvelope<T>(
    val success: Boolean,
    val data: T? = null,
    val error: String? = null,
)

// --- Auth ---------------------------------------------------------------

@Serializable
data class LoginRequest(
    val email: String,
    val password: String,
)

@Serializable
data class SsoLoginRequest(
    val idToken: String,
)

@Serializable
data class LoginResponse(
    val success: Boolean,
    val data: LoginData? = null,
    val error: String? = null,
)

@Serializable
data class LoginData(
    val token: String,
    val user: UserDto,
)

@Serializable
data class UserDto(
    val id: String,
    val email: String,
    val fullName: String,
    val role: String,
)

// --- Assignments --------------------------------------------------------

/**
 * Flat polymorphic shape — every backend assignment carries a [type] tag and
 * only the fields relevant to that tag are populated. Keeping it flat avoids
 * kotlinx-serialization's sealed-class ceremony while staying readable.
 *
 * Consumers branch on [type] to decide which screen to open and which fields
 * to render.
 */
@Serializable
data class AssignmentDto(
    val type: String, // "BREAKDOWN" | "DETAILING"
    val id: String,

    // Common
    val vehicleNumber: String? = null,
    val vehicleModel: String? = null,
    val status: String? = null,
    val remarks: String? = null,

    // Breakdown
    val severity: String? = null,
    val urgency: String? = null,
    val summary: String? = null,
    val location: String? = null,
    val customerName: String? = null,
    val customerPhone: String? = null,
    val incidentType: String? = null,
    val towRequired: Boolean = false,
    val reportedAt: String? = null,
    val appointmentAt: String? = null,

    // Detailing
    val dispatchId: String? = null,
    val detailNo: String? = null,
    val addressOfDetail: String? = null,
    val purposeOfDetail: String? = null,
    val jobPic: String? = null,
    val replacementVehicle: String? = null,
    val replacementVehicleModel: String? = null,
    val startTime: String? = null,
    val timeSlot: String? = null,
    val userName: String? = null,
    val contactNumber: String? = null,
    val obuNumber: String? = null,
    val fuelType: String? = null,
    val company: String? = null,
    val jobScope: String? = null,
    val detailDate: String? = null,
    val dispatchedAt: String? = null,
)

// --- Breakdown report ---------------------------------------------------

@Serializable
data class BreakdownReportRequest(
    val assignmentId: String,
    val summary: String,
    val severity: String,
    val reportedAt: String,
    val photoIds: List<String> = emptyList(),
    val meterReading: Int? = null,
    val notes: String? = null,
)

@Serializable
data class BreakdownReportResponse(
    val id: String,
    val assignmentId: String,
    val status: String,
    val createdAt: String,
)

// --- Detailing report (matches /api/mobile/detailing-reports body) -----

@Serializable
data class DetailingReportRequest(
    val detailingJobId: String? = null,
    val dispatchId: String? = null,
    val clientReportId: String? = null,

    val detailNo: String? = null,
    val vehicleNumber: String? = null,
    val vehicleModel: String? = null,
    val addressOfDetail: String? = null,
    val purposeOfDetail: String? = null,
    val jobPic: String? = null,
    val replacementVehicle: String? = null,
    val replacementVehicleModel: String? = null,

    val detailDate: String? = null,
    val startTime: String? = null,
    val timeSlot: String? = null,

    val reference: String? = null,
    val userName: String? = null,
    val contactNumber: String? = null,

    val obuNumber: String? = null,
    val fuelType: String? = null,
    val company: String? = null,

    val numberOfDetail: Int? = null,
    val majorJobClaim: String? = null,
    val totalTripAllowance: Int? = null,

    val signatureUrl: String? = null,
    val remarks: String? = null,
    val photoUrls: List<String> = emptyList(),
)

@Serializable
data class DetailingReportResponse(
    val id: String,
    val deduped: Boolean = false,
)

// --- Device registration ------------------------------------------------

@Serializable
data class DeviceRegisterRequest(
    val deviceId: String,
    val fcmToken: String,
    val platform: String = "android",
    val appVersion: String? = null,
)
