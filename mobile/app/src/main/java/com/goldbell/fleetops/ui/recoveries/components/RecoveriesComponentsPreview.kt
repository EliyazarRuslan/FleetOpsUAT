package com.goldbell.fleetops.ui.recoveries.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import com.goldbell.fleetops.data.network.ActiveTowDispatchDto
import com.goldbell.fleetops.data.network.RecoveryDetailDto
import com.goldbell.fleetops.data.network.RecoveryPhotoDto
import com.goldbell.fleetops.ui.recoveries.model.RecoveryUi
import com.goldbell.fleetops.ui.recoveries.model.RecoveryUrgency
import com.goldbell.fleetops.ui.theme.FleetOpsTheme

/**
 * Hilt-free previews for the Recoveries leaf components in this package.
 *
 * Mirrors the style of [com.goldbell.fleetops.ui.recoveries.RecoveriesScreenPreview]:
 * same-package file, private sample data, each preview wrapping the component in
 * [FleetOpsTheme]. Sample [RecoveryUi] / [RecoveryDetailDto] values reuse the same
 * shape as the screen-level preview so the two stay visually consistent.
 *
 * NOTE on the bottom sheets: [DispatchTowSheet] and [IssueRecoveryVoucherSheet]
 * both wrap their body directly in a Material3 `ModalBottomSheet` driven by
 * `rememberModalBottomSheetState`. Neither exposes a separately-renderable inner
 * content composable, and a `ModalBottomSheet` does not lay out / render in a
 * static `@Preview` (it requires a live window + animation host). They are
 * therefore intentionally omitted here — see the report for details.
 */

private val PREVIEW_RECOVERY_URGENT = RecoveryUi(
    id = "rec-snu8247b",
    plate = "SNU8247B",
    customer = "Teckwah Logistics",
    location = "Tampines Loop, Block 50",
    time = "08:42",
    urgency = RecoveryUrgency.URGENT,
    incident = "Engine overheating — coolant warning lamp active.",
    incidentType = "ACCIDENT",
)

private val PREVIEW_RECOVERY_OPEN = RecoveryUi(
    id = "rec-sla1234a",
    plate = "SLA1234A",
    customer = "Ang Mo Kio Industrial",
    location = "Ang Mo Kio Industrial Park 2",
    time = "09:48",
    urgency = RecoveryUrgency.OPEN,
    incident = "Won't start after delivery — suspected battery.",
    incidentType = "BREAKDOWN",
)

private val PREVIEW_DETAIL = RecoveryDetailDto(
    id = "rec-snu8247b",
    vehicleNumber = "SNU8247B",
    vehicleModel = "Hino 500 Series",
    vehicleClass = "Prime Mover",
    vehiclePlate = "SNU8247B",
    customerName = "Teckwah Logistics",
    customerPhone = "+65 6123 4567",
    summary = "Engine overheating — coolant warning lamp active during morning run.",
    location = "Tampines Loop, Block 50",
    incidentType = "BREAKDOWN",
    urgency = "URGENT",
    severity = "High",
    status = "IN_PROGRESS",
    towRequired = true,
    reportedAt = "2026-06-08 08:42",
    appointmentAt = "2026-06-08 10:30",
    reportedByName = "Driver — Tan Wei Ming",
    assignedToName = "Recovery Desk — Lim",
    assignedCce = "CCE-204",
    claimType = "Workshop",
    recoveryStatus = "Awaiting tow",
    recoveryTeam = "North Ops",
    towVendor = "Goldbell Recovery (preferred)",
    onsiteVendor = "QuickTow SG",
    activeTowDispatch = ActiveTowDispatchDto(
        id = "tow-001",
        vendorName = "Goldbell Recovery",
        status = "DISPATCHED",
        requestedAt = "08:50",
        arrivedAt = null,
    ),
    vouchersIssued = 2,
    photos = listOf(
        RecoveryPhotoDto(id = "p1", url = "https://cdn.example/recoveries/coolant_a12f.jpg"),
        RecoveryPhotoDto(id = "p2", url = "https://cdn.example/recoveries/engine_b934.jpg"),
    ),
)

@Preview(showBackground = true, widthDp = 390, name = "RecoveryRow · urgent")
@Composable
private fun RecoveryRowUrgentPreview() {
    FleetOpsTheme {
        Surface {
            RecoveryRow(
                item = PREVIEW_RECOVERY_URGENT,
                onClick = {},
                onDispatchTow = {},
                onIssueVoucher = {},
                modifier = Modifier.padding(16.dp),
            )
        }
    }
}

@Preview(showBackground = true, widthDp = 390, name = "RecoveryRow · open")
@Composable
private fun RecoveryRowOpenPreview() {
    FleetOpsTheme {
        Surface {
            RecoveryRow(
                item = PREVIEW_RECOVERY_OPEN,
                onClick = {},
                onDispatchTow = {},
                onIssueVoucher = {},
                modifier = Modifier.padding(16.dp),
            )
        }
    }
}

@Preview(showBackground = true, widthDp = 390, name = "Detail · HeaderCard")
@Composable
private fun HeaderCardPreview() {
    FleetOpsTheme {
        Surface {
            HeaderCard(detail = PREVIEW_DETAIL)
        }
    }
}

@Preview(showBackground = true, widthDp = 390, name = "Detail · CustomerCard")
@Composable
private fun CustomerCardPreview() {
    FleetOpsTheme {
        Surface {
            CustomerCard(detail = PREVIEW_DETAIL, onCallPhone = {})
        }
    }
}

@Preview(showBackground = true, widthDp = 390, name = "Detail · IncidentCard")
@Composable
private fun IncidentCardPreview() {
    FleetOpsTheme {
        Surface {
            IncidentCard(detail = PREVIEW_DETAIL)
        }
    }
}

@Preview(showBackground = true, widthDp = 390, name = "Detail · AssignmentCard")
@Composable
private fun AssignmentCardPreview() {
    FleetOpsTheme {
        Surface {
            AssignmentCard(detail = PREVIEW_DETAIL)
        }
    }
}

@Preview(showBackground = true, widthDp = 390, name = "Detail · TowCard")
@Composable
private fun TowCardPreview() {
    FleetOpsTheme {
        Surface {
            TowCard(detail = PREVIEW_DETAIL)
        }
    }
}

@Preview(showBackground = true, widthDp = 390, name = "Detail · sections stack")
@Composable
private fun DetailSectionsStackPreview() {
    FleetOpsTheme {
        Surface {
            Column(
                modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp),
                verticalArrangement = Arrangement.spacedBy(0.dp),
            ) {
                HeaderCard(detail = PREVIEW_DETAIL)
                CustomerCard(detail = PREVIEW_DETAIL, onCallPhone = {})
                IncidentCard(detail = PREVIEW_DETAIL)
                AssignmentCard(detail = PREVIEW_DETAIL)
                TowCard(detail = PREVIEW_DETAIL)
                VouchersBadge(count = PREVIEW_DETAIL.vouchersIssued)
                PhotosRow(photos = PREVIEW_DETAIL.photos)
            }
        }
    }
}
