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

// --- Assignments (placeholder — assignments agent owns final shape) -----

@Serializable
data class AssignmentDto(
    val id: String,
    val workOrderId: String? = null,
    val title: String,
    val status: String,
    val assignedAt: String? = null,
    @SerialName("dueAt") val dueAt: String? = null,
    val customerName: String? = null,
    val assetId: String? = null,
    val notes: String? = null,
)

// --- Breakdown report (placeholder — form agent owns final shape) -------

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

// --- Device registration (placeholder — push agent owns final shape) ----

@Serializable
data class DeviceRegisterRequest(
    val deviceId: String,
    val fcmToken: String,
    val platform: String = "android",
    val appVersion: String? = null,
)
