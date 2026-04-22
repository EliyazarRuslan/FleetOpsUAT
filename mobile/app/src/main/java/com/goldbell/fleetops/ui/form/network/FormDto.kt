package com.goldbell.fleetops.ui.form.network

import kotlinx.serialization.Serializable

/**
 * Wire-level payload for the 27-field breakdown/accident form.
 *
 * Field names mirror the Jotform source so the backend importer can parse
 * payloads without a label mapping step. New fields should be additive only.
 *
 * This DTO lives under `ui/form/network/` rather than the shared `data/network/`
 * package because the form agent owns its own wire shape; `data/network/` is
 * owned by the scaffolding agent.
 */
@Serializable
data class MobileBreakdownReportRequest(
    val assignmentId: String,
    val activationDate: String? = null,
    val activationTime: String? = null,
    val callTakenBy: String,
    val jobType: String,
    val vehicleNo: String? = null,
    val model: String,
    val company: String,
    val callerName: String,
    val callerHp: String,
    val location: String,
    val breakdownDetails: String,
    val remarks: String,
    val needReplacementVehicle: Boolean,
    val workshop: String? = null,
    val accidentTo: String? = null,
    val towingVendor: String? = null,
    val towPhone: String? = null,
    val regDate: String? = null,
    val keyPressRemoteOnly: Boolean = false,
    val keyPressManualKeyOnly: Boolean = false,
    val cceCustomer: Boolean = false,
    val dfsFmp: Boolean = false,
    val nextServicingMileage: Int? = null,
    val obuInstallBy: String? = null,
    val obuNumber: String? = null,
    val vep: Boolean = false,
    val noReplCndTerminationClause: Boolean = false,
    val photoCount: Int = 0,
)

@Serializable
data class MobileBreakdownReportResponse(
    val id: String,
    val assignmentId: String,
    val status: String,
)

/**
 * Mirrors the web `/api/fleet/vehicle-lookup` response. The mobile form only
 * needs a subset of the fields (model, customer, CCE) for auto-population.
 */
@Serializable
data class VehicleLookupDto(
    val vehicleNumber: String? = null,
    val model: String? = null,
    val customer: String? = null,
    val customerCode: String? = null,
    val salesperson: String? = null,
    val cce: String? = null,
)
