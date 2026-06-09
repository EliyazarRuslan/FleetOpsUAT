package com.goldbell.fleetops.ui.assignments

import androidx.compose.runtime.Composable
import androidx.compose.ui.tooling.preview.Preview
import com.goldbell.fleetops.ui.assignments.model.AssignmentUi
import com.goldbell.fleetops.ui.theme.FleetOpsTheme

/**
 * Hilt-free previews for [AssignmentsScreen]. Drive the stateless
 * [AssignmentsScreenContent] with the same [AssignmentsState] shape the runtime
 * ViewModel emits, using inline literal items so the preview is self-contained.
 */
private val PREVIEW_ASSIGNMENTS: List<AssignmentUi> = listOf(
    AssignmentUi(
        id = "asg-snu8247b",
        type = AssignmentUi.Type.BREAKDOWN,
        vehicleNumber = "SNU8247B",
        vehicleModel = "Hino 500 Series",
        severity = AssignmentUi.Severity.HIGH,
        urgency = AssignmentUi.Urgency.CRITICAL,
        summary = "Engine overheating — coolant warning lamp active on the expressway.",
        location = "PIE towards Tuas, after Clementi exit",
        reportedAt = "2026-06-08T08:42:00+08:00",
        status = "OPEN",
    ),
    AssignmentUi(
        id = "asg-gbl6522j",
        type = AssignmentUi.Type.BREAKDOWN,
        vehicleNumber = "GBL6522J",
        vehicleModel = "Volvo FH16",
        severity = AssignmentUi.Severity.MEDIUM,
        urgency = AssignmentUi.Urgency.URGENT,
        summary = "Flat tyre on trailer rear axle.",
        location = "Tuas South Ave 6",
        reportedAt = "2026-06-08T09:15:00+08:00",
        status = "OPEN",
    ),
    AssignmentUi(
        id = "asg-sla1234a",
        type = AssignmentUi.Type.DETAILING,
        vehicleNumber = "SLA1234A",
        vehicleModel = "Isuzu NQR",
        severity = AssignmentUi.Severity.UNKNOWN,
        urgency = AssignmentUi.Urgency.ROUTINE,
        summary = "Interior detailing • Pre-handover valet",
        location = "Ang Mo Kio Industrial Park 2",
        reportedAt = "2026-06-08T07:30:00+08:00",
        status = "SCHEDULED",
        detailing = AssignmentUi.DetailingInfo(
            dispatchId = "dsp-7781",
            detailNo = "DET-0420",
            addressOfDetail = "Ang Mo Kio Industrial Park 2",
            purposeOfDetail = "Pre-handover valet",
            jobPic = "Rahman",
            replacementVehicle = "SMW3697U",
            replacementVehicleModel = "Toyota Hiace",
            startTime = "09:00",
            timeSlot = "Morning",
            userName = "Lim Wei",
            contactNumber = "+65 9123 4567",
            obuNumber = "OBU-55120",
            fuelType = "Diesel",
            company = "Ang Mo Kio Industrial",
            jobScope = "Interior detailing",
            remarks = "Customer requests fragrance-free products.",
            detailDate = "2026-06-08",
            dispatchedAt = "2026-06-08T07:30:00+08:00",
        ),
    ),
)

@Preview(showBackground = true, widthDp = 390, heightDp = 844)
@Composable
private fun AssignmentsScreenPreview() {
    FleetOpsTheme {
        AssignmentsScreenContent(
            state = AssignmentsState(
                isLoading = false,
                assignments = PREVIEW_ASSIGNMENTS,
                error = null,
            ),
            onOpenAssignment = {},
            onRefresh = {},
            onTabSelect = {},
        )
    }
}

@Preview(
    showBackground = true,
    widthDp = 390,
    heightDp = 844,
    name = "Empty",
)
@Composable
private fun AssignmentsScreenEmptyPreview() {
    FleetOpsTheme {
        AssignmentsScreenContent(
            state = AssignmentsState(
                isLoading = false,
                assignments = emptyList(),
                error = null,
            ),
            onOpenAssignment = {},
            onRefresh = {},
            onTabSelect = {},
        )
    }
}

@Preview(
    showBackground = true,
    widthDp = 390,
    heightDp = 844,
    name = "Loading",
)
@Composable
private fun AssignmentsScreenLoadingPreview() {
    FleetOpsTheme {
        AssignmentsScreenContent(
            state = AssignmentsState(
                isLoading = true,
                assignments = emptyList(),
                error = null,
            ),
            onOpenAssignment = {},
            onRefresh = {},
            onTabSelect = {},
        )
    }
}
