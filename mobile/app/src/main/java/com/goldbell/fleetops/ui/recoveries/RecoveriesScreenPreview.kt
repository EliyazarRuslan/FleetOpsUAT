package com.goldbell.fleetops.ui.recoveries

import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.tooling.preview.Preview
import com.goldbell.fleetops.ui.recoveries.model.RecoveryUi
import com.goldbell.fleetops.ui.recoveries.model.RecoveryUrgency
import com.goldbell.fleetops.ui.theme.FleetOpsTheme

/**
 * Hilt-free preview for [RecoveriesScreen]. Drives the stateless content
 * via the same [RecoveriesViewModel.State] shape the runtime ViewModel
 * emits. Uses inline literal rows so the preview stays self-contained after
 * the mock-data file was deleted in the data-layer wiring pass.
 */
private val PREVIEW_RECOVERIES: List<RecoveryUi> = listOf(
    RecoveryUi(
        id = "rec-snu8247b",
        plate = "SNU8247B",
        customer = "Teckwah Logistics",
        location = "Tampines Loop, Block 50",
        time = "08:42",
        urgency = RecoveryUrgency.URGENT,
        incident = "Engine overheating — coolant warning lamp active.",
        incidentType = "BREAKDOWN",
    ),
    RecoveryUi(
        id = "rec-gbl6522j",
        plate = "GBL6522J",
        customer = "JT International",
        location = "Tuas South Ave 6",
        time = "09:15",
        urgency = RecoveryUrgency.URGENT,
        incident = "Flat tyre on trailer rear axle.",
        incidentType = "ACCIDENT",
    ),
    RecoveryUi(
        id = "rec-sla1234a",
        plate = "SLA1234A",
        customer = "Ang Mo Kio Industrial",
        location = "Ang Mo Kio Industrial Park 2",
        time = "09:48",
        urgency = RecoveryUrgency.OPEN,
        incident = "Won't start after delivery — suspected battery.",
        incidentType = "BREAKDOWN",
    ),
    RecoveryUi(
        id = "rec-smw3697u",
        plate = "SMW3697U",
        customer = "Satomas Pte Ltd",
        location = "Pasir Panjang Terminal",
        time = "10:02",
        urgency = RecoveryUrgency.OPEN,
        incident = "Air brake leak detected during pre-trip.",
    ),
)

@Preview(showBackground = true, widthDp = 390, heightDp = 844)
@Composable
private fun RecoveriesScreenPreview() {
    var filter by remember { mutableStateOf(RecoveryUrgency.OPEN) }
    FleetOpsTheme {
        RecoveriesScreenContent(
            state = RecoveriesViewModel.State(
                filter = filter,
                items = PREVIEW_RECOVERIES,
                counts = countsFor(PREVIEW_RECOVERIES),
            ),
            onFilterChange = { filter = it },
            onRefresh = {},
            onOpenRecovery = {},
            onDispatchTow = {},
            onIssueVoucher = {},
            onTabSelect = {},
        )
    }
}

@Preview(
    showBackground = true,
    widthDp = 390,
    heightDp = 844,
    name = "Urgent filter",
)
@Composable
private fun RecoveriesScreenUrgentPreview() {
    FleetOpsTheme {
        RecoveriesScreenContent(
            state = RecoveriesViewModel.State(
                filter = RecoveryUrgency.URGENT,
                items = PREVIEW_RECOVERIES,
                counts = countsFor(PREVIEW_RECOVERIES),
            ),
            onFilterChange = {},
            onRefresh = {},
            onOpenRecovery = {},
            onDispatchTow = {},
            onIssueVoucher = {},
            onTabSelect = {},
        )
    }
}
