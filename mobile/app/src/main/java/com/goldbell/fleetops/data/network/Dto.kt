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

// --- Recoveries ---------------------------------------------------------

@Serializable
data class RecoveryDto(
    val id: String,
    val vehicleNumber: String,
    val vehicleModel: String,
    val customerName: String? = null,
    val customerPhone: String? = null,
    val summary: String,
    val location: String? = null,
    val incidentType: String? = null,    // ACCIDENT / BREAKDOWN
    val urgency: String? = null,         // URGENT / NON_URGENT
    val severity: String,
    val status: String,                  // OPEN / IN_PROGRESS / RESOLVED
    val towRequired: Boolean,
    val reportedAt: String,
)

@Serializable
data class TowVendorDto(
    val id: String,
    val name: String,
    val phone: String? = null,
    val coverageArea: String? = null,
)

/**
 * Rich detail DTO for a single recovery, fetched on demand when the user
 * opens the detail screen. Every field added on top of [RecoveryDto] is
 * nullable so the screen stays resilient if the backend has not yet been
 * patched to populate the richer shape.
 */
@Serializable
data class RecoveryDetailDto(
    val id: String,
    val vehicleNumber: String,
    val vehicleModel: String,
    val vehicleClass: String? = null,
    val vehiclePlate: String? = null,
    val customerName: String? = null,
    val customerPhone: String? = null,
    val summary: String,
    val location: String? = null,
    val incidentType: String? = null,
    val urgency: String? = null,
    val severity: String,
    val status: String,
    val towRequired: Boolean,
    val reportedAt: String,
    val appointmentAt: String? = null,
    val resolvedAt: String? = null,
    val reportedByName: String? = null,
    val assignedToName: String? = null,
    val assignedCce: String? = null,
    val claimType: String? = null,
    val recoveryStatus: String? = null,
    val recoveryTeam: String? = null,
    val towVendor: String? = null,
    val onsiteVendor: String? = null,
    val activeTowDispatch: ActiveTowDispatchDto? = null,
    val vouchersIssued: Int = 0,
    val photos: List<RecoveryPhotoDto> = emptyList(),
)

@Serializable
data class ActiveTowDispatchDto(
    val id: String,
    val vendorName: String,
    val status: String,
    val requestedAt: String,
    val arrivedAt: String? = null,
)

@Serializable
data class RecoveryPhotoDto(
    val id: String,
    val url: String,
    val capturedAt: String? = null,
)

@Serializable
data class TowDispatchDto(
    val id: String,
    val breakdownId: String,
    val vendorId: String,
    val vendorName: String,
    val status: String,
    val requestedAt: String,
)

@Serializable
data class TowDispatchRequest(
    val vendorId: String,
    val destination: String? = null,
    val notes: String? = null,
)

@Serializable
data class IssueRecoveryVoucherRequest(
    val amount: Double? = null,
    val customerName: String? = null,
    val customerCode: String? = null,
    val vehicleId: String? = null,
    val validUntil: String? = null,
    val notes: String? = null,
)

// --- Vouchers -----------------------------------------------------------

@Serializable
data class VoucherDto(
    val id: String,
    val ref: String,
    val type: String,
    val status: String,
    val breakdownId: String? = null,
    val customerCode: String? = null,
    val customerName: String? = null,
    val vehicleId: String? = null,
    val amount: Double? = null,
    val validUntil: String? = null,
    val issuedAt: String,
    val sentAt: String? = null,
    val redeemedAt: String? = null,
    val notes: String? = null,
)

@Serializable
data class VoidRequest(
    val reason: String,
)

// --- Customer charges ---------------------------------------------------

@Serializable
data class CustomerChargeDto(
    val id: String,
    val ref: String,
    val sourceType: String,
    val breakdownId: String? = null,
    val jobId: String? = null,
    val quotationId: Int? = null,
    val customerCode: String,
    val customerName: String,
    val vehicleId: String? = null,
    val category: String,
    val amount: Double,
    val taxAmount: Double? = null,
    val status: String,
    val description: String? = null,
    val createdAt: String,
    val sentAt: String? = null,
    val paidAt: String? = null,
)

@Serializable
data class MarkPaidRequest(
    val paidAt: String? = null,
)

@Serializable
data class ReasonRequest(
    val reason: String,
)
