package com.goldbell.fleetops.ui.recoveries

import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.runtime.Composable
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import com.goldbell.fleetops.data.network.ActiveTowDispatchDto
import com.goldbell.fleetops.data.network.RecoveryDetailDto
import com.goldbell.fleetops.data.network.RecoveryPhotoDto
import com.goldbell.fleetops.ui.theme.FleetOpsTheme

/**
 * Hilt-free preview for [RecoveryDetailScreen]. Drives the stateless
 * [RecoveryDetailBody] with the same [RecoveryDetailViewModel.State] shape the
 * runtime ViewModel emits, so the success layout and the stale-data error
 * banner can both be inspected without an Android SDK / network round-trip.
 */
private val PREVIEW_RECOVERY_DETAIL: RecoveryDetailDto = RecoveryDetailDto(
    id = "rec-snu8247b",
    vehicleNumber = "SNU8247B",
    vehicleModel = "Hino 500 Series FC",
    vehicleClass = "Heavy Rigid",
    vehiclePlate = "SNU8247B",
    customerName = "Teckwah Logistics",
    customerPhone = "+65 6273 8888",
    summary = "Engine overheating — coolant warning lamp active and steam from bonnet.",
    location = "Tampines Loop, Block 50",
    incidentType = "BREAKDOWN",
    urgency = "URGENT",
    severity = "HIGH",
    status = "IN_PROGRESS",
    towRequired = true,
    reportedAt = "2026-06-08T08:42:00Z",
    appointmentAt = "2026-06-08T09:30:00Z",
    resolvedAt = null,
    reportedByName = "Driver — Rahman B.",
    assignedToName = "Recovery Desk — Lina T.",
    assignedCce = "CCE-204",
    claimType = "OWN_DAMAGE",
    recoveryStatus = "TOW_DISPATCHED",
    recoveryTeam = "East Zone Recovery",
    towVendor = "SwiftTow Pte Ltd",
    onsiteVendor = "RapidFix Mobile Mechanics",
    activeTowDispatch = ActiveTowDispatchDto(
        id = "tow-3391",
        vendorName = "SwiftTow Pte Ltd",
        status = "EN_ROUTE",
        requestedAt = "2026-06-08T08:55:00Z",
        arrivedAt = null,
    ),
    vouchersIssued = 1,
    photos = listOf(
        RecoveryPhotoDto(
            id = "ph-1",
            url = "https://example.com/recovery/snu8247b/engine.jpg",
            capturedAt = "2026-06-08T08:45:00Z",
        ),
        RecoveryPhotoDto(
            id = "ph-2",
            url = "https://example.com/recovery/snu8247b/coolant.jpg",
            capturedAt = "2026-06-08T08:46:00Z",
        ),
    ),
)

@Preview(showBackground = true, widthDp = 390, heightDp = 844)
@Composable
private fun RecoveryDetailScreenPreview() {
    FleetOpsTheme {
        RecoveryDetailBody(
            padding = PaddingValues(0.dp),
            state = RecoveryDetailViewModel.State(
                detail = PREVIEW_RECOVERY_DETAIL,
                isLoading = false,
                error = null,
            ),
            onRetry = {},
            onCallPhone = {},
            onComingSoon = {},
            onBack = {},
        )
    }
}

@Preview(
    showBackground = true,
    widthDp = 390,
    heightDp = 844,
    name = "Stale data with refresh error",
)
@Composable
private fun RecoveryDetailScreenStaleErrorPreview() {
    FleetOpsTheme {
        RecoveryDetailBody(
            padding = PaddingValues(0.dp),
            state = RecoveryDetailViewModel.State(
                detail = PREVIEW_RECOVERY_DETAIL,
                isLoading = false,
                error = "Couldn't refresh — showing last known details.",
            ),
            onRetry = {},
            onCallPhone = {},
            onComingSoon = {},
            onBack = {},
        )
    }
}
