package com.goldbell.fleetops.ui.detailing

import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import com.goldbell.fleetops.ui.theme.FleetOpsTheme

/**
 * Hilt-free preview for [DetailingFormScreen]. Drives the stateless
 * [DetailingFormBody] with the same [DetailingFormState] shape the runtime
 * ViewModel emits, so the form renders without an Android SDK / Hilt graph.
 * Interactive edits are backed by a local [mutableStateOf] so the preview's
 * interactive mode behaves like the real screen.
 */
private val PREVIEW_FILLED_STATE: DetailingFormState = DetailingFormState(
    detailNo = "DTL-20457",
    vehicleNumber = "SNU8247B",
    vehicleModel = "Hino 300 Series",
    addressOfDetail = "Tampines Loop, Block 50",
    purposeOfDetail = "Servicing",
    jobPic = "Daniel Ong",
    replacementVehicle = "GBL6522J",
    replacementVehicleModel = "Isuzu NPR",
    detailDate = "2026-06-08",
    startTime = "09:30",
    timeSlot = "0930",
    reference = "REF-8841",
    userName = "Teckwah Logistics",
    contactNumber = "91234567",
    obuNumber = "100012345678",
    fuelType = "DIESEL",
    company = "Teckwah Logistics Pte Ltd",
    numberOfDetail = 2,
    claim12 = true,
    claim40 = true,
    totalTripAllowance = "65",
    remarks = "Vehicle returned with minor scuff on rear bumper — noted for inspection.",
)

@Preview(showBackground = true, widthDp = 390, heightDp = 844)
@Composable
private fun DetailingFormScreenPreview() {
    var state by remember { mutableStateOf(PREVIEW_FILLED_STATE) }
    FleetOpsTheme {
        DetailingFormBody(
            state = state,
            padding = PaddingValues(0.dp),
            onField = { update -> state = update(state) },
            onSubmit = {},
        )
    }
}

@Preview(
    showBackground = true,
    widthDp = 390,
    heightDp = 844,
    name = "Submitting",
)
@Composable
private fun DetailingFormScreenSubmittingPreview() {
    var state by remember {
        mutableStateOf(PREVIEW_FILLED_STATE.copy(submitting = true))
    }
    FleetOpsTheme {
        DetailingFormBody(
            state = state,
            padding = PaddingValues(0.dp),
            onField = { update -> state = update(state) },
            onSubmit = {},
        )
    }
}
