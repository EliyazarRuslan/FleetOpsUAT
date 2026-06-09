package com.goldbell.fleetops.ui.assignments

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import com.goldbell.fleetops.ui.assignments.model.AssignmentUi
import com.goldbell.fleetops.ui.theme.FleetOpsTheme
import java.time.OffsetDateTime

/**
 * Hilt-free previews for [AssignmentCard]. Each sample is a literal
 * [AssignmentUi] so the previews stay self-contained — no ViewModel, no
 * repository. Covers the two [AssignmentUi.Type] branches plus the
 * [AssignmentUi.Severity] pill variants the card renders for breakdowns.
 *
 * [reportedAt] uses real ISO-8601 strings so the card's relative-time
 * formatter ("2h ago") exercises its happy path during preview rendering.
 */
private val PREVIEW_BREAKDOWN_HIGH = AssignmentUi(
    id = "asg-snu8247b",
    type = AssignmentUi.Type.BREAKDOWN,
    vehicleNumber = "SNU8247B",
    vehicleModel = "Hino 500 Series",
    severity = AssignmentUi.Severity.HIGH,
    urgency = AssignmentUi.Urgency.CRITICAL,
    summary = "Engine overheating — coolant warning lamp active, vehicle stopped on shoulder.",
    location = "Tampines Expressway, Exit 6",
    reportedAt = OffsetDateTime.now().minusHours(2).toString(),
    status = "OPEN",
)

private val PREVIEW_BREAKDOWN_MEDIUM = AssignmentUi(
    id = "asg-gbl6522j",
    type = AssignmentUi.Type.BREAKDOWN,
    vehicleNumber = "GBL6522J",
    vehicleModel = "Isuzu N-Series",
    severity = AssignmentUi.Severity.MEDIUM,
    urgency = AssignmentUi.Urgency.URGENT,
    summary = "Flat tyre on trailer rear axle.",
    location = "Tuas South Ave 6",
    reportedAt = OffsetDateTime.now().minusMinutes(35).toString(),
    status = "ASSIGNED",
)

private val PREVIEW_DETAILING = AssignmentUi(
    id = "asg-smw3697u",
    type = AssignmentUi.Type.DETAILING,
    vehicleNumber = "SMW3697U",
    vehicleModel = "Mercedes-Benz Actros",
    severity = AssignmentUi.Severity.UNKNOWN,
    urgency = AssignmentUi.Urgency.ROUTINE,
    summary = "Interior + exterior detailing • full polish",
    location = "Pasir Panjang Terminal, Bay 12",
    reportedAt = OffsetDateTime.now().minusDays(1).toString(),
    status = "SCHEDULED",
    detailing = AssignmentUi.DetailingInfo(
        dispatchId = "dsp-44821",
        detailNo = "DTL-2026-0612",
        addressOfDetail = "Pasir Panjang Terminal, Bay 12",
        purposeOfDetail = "Interior + exterior detailing",
        jobPic = "Faizal R.",
        replacementVehicle = "SLA1234A",
        replacementVehicleModel = "Isuzu N-Series",
        startTime = "09:00",
        timeSlot = "Morning",
        userName = "Satomas Pte Ltd",
        contactNumber = "+65 6123 4567",
        obuNumber = "OBU-99213",
        fuelType = "Diesel",
        company = "Satomas Pte Ltd",
        jobScope = "Full polish",
        remarks = "Customer requests completion before noon.",
        detailDate = "2026-06-08",
        dispatchedAt = OffsetDateTime.now().minusDays(1).toString(),
    ),
)

@Preview(showBackground = true, widthDp = 390, name = "Breakdown — High")
@Composable
private fun AssignmentCardBreakdownHighPreview() {
    FleetOpsTheme {
        AssignmentCard(
            assignment = PREVIEW_BREAKDOWN_HIGH,
            onClick = {},
            modifier = Modifier.padding(16.dp),
        )
    }
}

@Preview(showBackground = true, widthDp = 390, name = "Breakdown — Medium")
@Composable
private fun AssignmentCardBreakdownMediumPreview() {
    FleetOpsTheme {
        AssignmentCard(
            assignment = PREVIEW_BREAKDOWN_MEDIUM,
            onClick = {},
            modifier = Modifier.padding(16.dp),
        )
    }
}

@Preview(showBackground = true, widthDp = 390, name = "Detailing")
@Composable
private fun AssignmentCardDetailingPreview() {
    FleetOpsTheme {
        AssignmentCard(
            assignment = PREVIEW_DETAILING,
            onClick = {},
            modifier = Modifier.padding(16.dp),
        )
    }
}

@Preview(showBackground = true, widthDp = 390, name = "List")
@Composable
private fun AssignmentCardListPreview() {
    FleetOpsTheme {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            AssignmentCard(assignment = PREVIEW_BREAKDOWN_HIGH, onClick = {})
            AssignmentCard(assignment = PREVIEW_BREAKDOWN_MEDIUM, onClick = {})
            AssignmentCard(assignment = PREVIEW_DETAILING, onClick = {})
        }
    }
}
