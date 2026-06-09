package com.goldbell.fleetops.ui.form

import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.tooling.preview.Preview
import com.goldbell.fleetops.ui.theme.FleetOpsTheme
import java.time.LocalDate
import java.time.LocalTime

/**
 * Hilt-free previews for [BreakdownFormScreen]. Drive the stateless
 * [BreakdownFormScreenContent] with literal [BreakdownFormState] values so the
 * 27-field form can be rendered in Android Studio without a ViewModel.
 *
 * Editable text/checkbox/dropdown fields are wired through
 * `remember { mutableStateOf(...) }` so the interactive preview reflects edits;
 * the validation-error variant uses a fixed state to showcase the inline error
 * styling.
 */
private val PREVIEW_FILLED_STATE = BreakdownFormState(
    activationDate = LocalDate.of(2026, 6, 8),
    activationTime = LocalTime.of(8, 42),
    callTakenBy = "Rahim",
    jobType = "BREAKDOWN",
    vehicleNumber = "SNU8247B",
    model = "Volvo FH16",
    company = "Teckwah Logistics",
    callerName = "Daniel Tan",
    callerPhone = "+65 9123 4567",
    location = "Tampines Loop, Block 50",
    breakdownDetails = "Engine overheating — coolant warning lamp active on the dash.",
    remarks = "Driver pulled over safely; awaiting recovery.",
    replacementNeeded = true,
    workshop = "Goldbell Workshop — Tuas",
    accidentTo = "Front bumper",
    towingVendor = "ABC Towing",
    towPhone = "+65 6555 1234",
    regDate = LocalDate.of(2021, 3, 15),
    keyPressRemoteOnly = true,
    keyPressManualOnly = false,
    cceCustomer = true,
    dfsFmp = false,
    nextServicingMileage = "180000",
    obuInstallBy = "Goldbell",
    obuNumber = "OBU-99231",
    vep = true,
    noReplClause = false,
)

@Preview(showBackground = true, widthDp = 390, heightDp = 844)
@Composable
private fun BreakdownFormScreenPreview() {
    var state by remember { mutableStateOf(PREVIEW_FILLED_STATE) }
    FleetOpsTheme {
        BreakdownFormScreenContent(
            state = state,
            onCallTakenByChange = { state = state.copy(callTakenBy = it) },
            onJobTypeChange = { state = state.copy(jobType = it) },
            onVehicleNumberChange = { state = state.copy(vehicleNumber = it) },
            onModelChange = { state = state.copy(model = it) },
            onCompanyChange = { state = state.copy(company = it) },
            onCallerNameChange = { state = state.copy(callerName = it) },
            onCallerPhoneChange = { state = state.copy(callerPhone = it) },
            onLocationChange = { state = state.copy(location = it) },
            onBreakdownDetailsChange = { state = state.copy(breakdownDetails = it) },
            onRemarksChange = { state = state.copy(remarks = it) },
            onReplacementNeededChange = { state = state.copy(replacementNeeded = it) },
            onWorkshopChange = { state = state.copy(workshop = it) },
            onAccidentToChange = { state = state.copy(accidentTo = it) },
            onTowingVendorChange = { state = state.copy(towingVendor = it) },
            onTowPhoneChange = { state = state.copy(towPhone = it) },
            onActivationDateChange = { state = state.copy(activationDate = it) },
            onActivationTimeChange = { state = state.copy(activationTime = it) },
            onRegDateChange = { state = state.copy(regDate = it) },
            onKeyPressRemoteOnlyChange = { state = state.copy(keyPressRemoteOnly = it) },
            onKeyPressManualOnlyChange = { state = state.copy(keyPressManualOnly = it) },
            onCceCustomerChange = { state = state.copy(cceCustomer = it) },
            onDfsFmpChange = { state = state.copy(dfsFmp = it) },
            onNextServicingMileageChange = { state = state.copy(nextServicingMileage = it) },
            onObuInstallByChange = { state = state.copy(obuInstallBy = it) },
            onObuNumberChange = { state = state.copy(obuNumber = it) },
            onVepChange = { state = state.copy(vep = it) },
            onNoReplClauseChange = { state = state.copy(noReplClause = it) },
        )
    }
}

@Preview(
    showBackground = true,
    widthDp = 390,
    heightDp = 844,
    name = "Validation errors",
)
@Composable
private fun BreakdownFormScreenValidationPreview() {
    FleetOpsTheme {
        BreakdownFormScreenContent(
            state = BreakdownFormState(
                jobType = "ACCIDENT",
                vehicleNumber = "GBL6522J",
                vehicleLookupLoading = true,
                validationErrors = mapOf(
                    "callTakenBy" to "Required",
                    "model" to "Required",
                    "company" to "Required",
                    "callerName" to "Required",
                    "callerPhone" to "Required",
                    "location" to "Required",
                    "breakdownDetails" to "Required",
                    "remarks" to "Required",
                    "replacementNeeded" to "Required",
                ),
            ),
        )
    }
}
