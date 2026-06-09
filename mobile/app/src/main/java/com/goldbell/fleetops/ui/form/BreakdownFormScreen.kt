package com.goldbell.fleetops.ui.form

import android.net.Uri
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.goldbell.fleetops.ui.form.components.CheckboxRow
import com.goldbell.fleetops.ui.form.components.DateFieldButton
import com.goldbell.fleetops.ui.form.components.DropdownField
import com.goldbell.fleetops.ui.form.components.LabeledTextField
import com.goldbell.fleetops.ui.form.components.PhotosSection
import com.goldbell.fleetops.ui.form.components.TimeFieldButton
import com.goldbell.fleetops.ui.form.components.YesNoRadioRow
import java.time.LocalDate
import java.time.LocalTime

/**
 * Breakdown / accident form, mirroring the 27-field Jotform flow.
 *
 * Sections:
 *  - Breakdown / Accident: activation metadata, caller details, narrative.
 *  - Workshop Information: post-dispatch logistics.
 *  - Service Info: registration + ownership + device metadata.
 *  - Photos: camera + gallery capture.
 *
 * The submit action validates required fields, persists the draft via
 * [BreakdownFormViewModel.submit] (which forwards to `LocalReportRepository`
 * and enqueues sync) and pops back to the assignments list on success.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun BreakdownFormScreen(
    assignmentId: String?,
    onBack: () -> Unit,
    onSuccess: () -> Unit,
    viewModel: BreakdownFormViewModel = hiltViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val scrollState = rememberScrollState()
    val snackbarHostState = remember { SnackbarHostState() }

    // Kept just for call-site clarity — the actual id comes from SavedStateHandle.
    @Suppress("UNUSED_EXPRESSION") assignmentId

    LaunchedEffect(Unit) {
        viewModel.submitEvents.collect { event ->
            when (event) {
                is SubmitEvent.Success -> onSuccess()
                is SubmitEvent.Failure -> snackbarHostState.showSnackbar(event.message)
            }
        }
    }

    LaunchedEffect(state.error) {
        val message = state.error
        if (!message.isNullOrBlank()) {
            snackbarHostState.showSnackbar(message)
            viewModel.dismissError()
        }
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Report Breakdown") },
                navigationIcon = {
                    IconButton(onClick = onBack, enabled = !state.submitting) {
                        Icon(
                            imageVector = Icons.AutoMirrored.Filled.ArrowBack,
                            contentDescription = "Back",
                        )
                    }
                },
            )
        },
        bottomBar = {
            SubmitBar(
                submitting = state.submitting,
                onSubmit = viewModel::submit,
            )
        },
        snackbarHost = { SnackbarHost(snackbarHostState) },
    ) { innerPadding ->
        BreakdownFormScreenContent(
            state = state,
            modifier = Modifier.padding(innerPadding),
            scrollState = scrollState,
            onActivationDateChange = viewModel::onActivationDateChange,
            onActivationTimeChange = viewModel::onActivationTimeChange,
            onCallTakenByChange = viewModel::onCallTakenByChange,
            onJobTypeChange = viewModel::onJobTypeChange,
            onVehicleNumberChange = viewModel::onVehicleNumberChange,
            onModelChange = viewModel::onModelChange,
            onCompanyChange = viewModel::onCompanyChange,
            onCallerNameChange = viewModel::onCallerNameChange,
            onCallerPhoneChange = viewModel::onCallerPhoneChange,
            onLocationChange = viewModel::onLocationChange,
            onBreakdownDetailsChange = viewModel::onBreakdownDetailsChange,
            onRemarksChange = viewModel::onRemarksChange,
            onReplacementNeededChange = viewModel::onReplacementNeededChange,
            onWorkshopChange = viewModel::onWorkshopChange,
            onAccidentToChange = viewModel::onAccidentToChange,
            onTowingVendorChange = viewModel::onTowingVendorChange,
            onTowPhoneChange = viewModel::onTowPhoneChange,
            onRegDateChange = viewModel::onRegDateChange,
            onKeyPressRemoteOnlyChange = viewModel::onKeyPressRemoteOnlyChange,
            onKeyPressManualOnlyChange = viewModel::onKeyPressManualOnlyChange,
            onCceCustomerChange = viewModel::onCceCustomerChange,
            onDfsFmpChange = viewModel::onDfsFmpChange,
            onNextServicingMileageChange = viewModel::onNextServicingMileageChange,
            onObuInstallByChange = viewModel::onObuInstallByChange,
            onObuNumberChange = viewModel::onObuNumberChange,
            onVepChange = viewModel::onVepChange,
            onNoReplClauseChange = viewModel::onNoReplClauseChange,
            onAddPhotos = viewModel::onAddPhotos,
            onRemovePhoto = viewModel::onRemovePhoto,
        )
    }
}

/**
 * Stateless body of the breakdown / accident form. Holds no ViewModel
 * reference so it can be exercised from `@Preview` with literal sample state
 * and `{}` callbacks. [BreakdownFormScreen] supplies `viewModel::` method
 * references to drive the real form.
 */
@Composable
internal fun BreakdownFormScreenContent(
    state: BreakdownFormState,
    modifier: Modifier = Modifier,
    scrollState: ScrollState = rememberScrollState(),
    onActivationDateChange: (LocalDate?) -> Unit = {},
    onActivationTimeChange: (LocalTime?) -> Unit = {},
    onCallTakenByChange: (String) -> Unit = {},
    onJobTypeChange: (String) -> Unit = {},
    onVehicleNumberChange: (String) -> Unit = {},
    onModelChange: (String) -> Unit = {},
    onCompanyChange: (String) -> Unit = {},
    onCallerNameChange: (String) -> Unit = {},
    onCallerPhoneChange: (String) -> Unit = {},
    onLocationChange: (String) -> Unit = {},
    onBreakdownDetailsChange: (String) -> Unit = {},
    onRemarksChange: (String) -> Unit = {},
    onReplacementNeededChange: (Boolean) -> Unit = {},
    onWorkshopChange: (String) -> Unit = {},
    onAccidentToChange: (String) -> Unit = {},
    onTowingVendorChange: (String) -> Unit = {},
    onTowPhoneChange: (String) -> Unit = {},
    onRegDateChange: (LocalDate?) -> Unit = {},
    onKeyPressRemoteOnlyChange: (Boolean) -> Unit = {},
    onKeyPressManualOnlyChange: (Boolean) -> Unit = {},
    onCceCustomerChange: (Boolean) -> Unit = {},
    onDfsFmpChange: (Boolean) -> Unit = {},
    onNextServicingMileageChange: (String) -> Unit = {},
    onObuInstallByChange: (String) -> Unit = {},
    onObuNumberChange: (String) -> Unit = {},
    onVepChange: (Boolean) -> Unit = {},
    onNoReplClauseChange: (Boolean) -> Unit = {},
    onAddPhotos: (List<Uri>) -> Unit = {},
    onRemovePhoto: (Uri) -> Unit = {},
) {
    Box(modifier = modifier.fillMaxSize()) {
        if (state.vehicleLookupLoading) {
            LinearProgressIndicator(
                modifier = Modifier
                    .fillMaxWidth()
                    .align(Alignment.TopCenter),
            )
        }
        Column(
            modifier = Modifier
                .fillMaxSize()
                .verticalScroll(scrollState)
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            SectionHeader("Breakdown / Accident")
            BreakdownSection(
                state = state,
                onActivationDateChange = onActivationDateChange,
                onActivationTimeChange = onActivationTimeChange,
                onCallTakenByChange = onCallTakenByChange,
                onJobTypeChange = onJobTypeChange,
                onVehicleNumberChange = onVehicleNumberChange,
                onModelChange = onModelChange,
                onCompanyChange = onCompanyChange,
                onCallerNameChange = onCallerNameChange,
                onCallerPhoneChange = onCallerPhoneChange,
                onLocationChange = onLocationChange,
                onBreakdownDetailsChange = onBreakdownDetailsChange,
                onRemarksChange = onRemarksChange,
                onReplacementNeededChange = onReplacementNeededChange,
            )

            SectionHeader("Workshop Information")
            WorkshopSection(
                state = state,
                onWorkshopChange = onWorkshopChange,
                onAccidentToChange = onAccidentToChange,
                onTowingVendorChange = onTowingVendorChange,
                onTowPhoneChange = onTowPhoneChange,
            )

            SectionHeader("Service Info")
            ServiceInfoSection(
                state = state,
                onRegDateChange = onRegDateChange,
                onKeyPressRemoteOnlyChange = onKeyPressRemoteOnlyChange,
                onKeyPressManualOnlyChange = onKeyPressManualOnlyChange,
                onCceCustomerChange = onCceCustomerChange,
                onDfsFmpChange = onDfsFmpChange,
                onNextServicingMileageChange = onNextServicingMileageChange,
                onObuInstallByChange = onObuInstallByChange,
                onObuNumberChange = onObuNumberChange,
                onVepChange = onVepChange,
                onNoReplClauseChange = onNoReplClauseChange,
            )

            PhotosSection(
                photos = state.photoUris,
                onAddPhotos = onAddPhotos,
                onRemovePhoto = onRemovePhoto,
            )
        }
    }
}

@Composable
private fun SectionHeader(text: String) {
    Text(
        text = text,
        style = MaterialTheme.typography.titleMedium,
        fontWeight = FontWeight.SemiBold,
        modifier = Modifier.padding(top = 4.dp),
    )
}

@Composable
private fun BreakdownSection(
    state: BreakdownFormState,
    onActivationDateChange: (LocalDate?) -> Unit,
    onActivationTimeChange: (LocalTime?) -> Unit,
    onCallTakenByChange: (String) -> Unit,
    onJobTypeChange: (String) -> Unit,
    onVehicleNumberChange: (String) -> Unit,
    onModelChange: (String) -> Unit,
    onCompanyChange: (String) -> Unit,
    onCallerNameChange: (String) -> Unit,
    onCallerPhoneChange: (String) -> Unit,
    onLocationChange: (String) -> Unit,
    onBreakdownDetailsChange: (String) -> Unit,
    onRemarksChange: (String) -> Unit,
    onReplacementNeededChange: (Boolean) -> Unit,
) {
    DateFieldButton(
        label = "Activation Date",
        value = state.activationDate,
        onDateSelected = onActivationDateChange,
    )
    TimeFieldButton(
        label = "Activation Time",
        value = state.activationTime,
        onTimeSelected = onActivationTimeChange,
    )
    LabeledTextField(
        label = "Call Taken By",
        value = state.callTakenBy,
        onValueChange = onCallTakenByChange,
        required = true,
        errorMessage = state.validationErrors["callTakenBy"],
    )
    DropdownField(
        label = "Job Type",
        value = state.jobType,
        options = listOf(
            "BREAKDOWN" to "Breakdown",
            "ACCIDENT" to "Accident",
        ),
        onOptionSelected = onJobTypeChange,
        required = true,
        errorMessage = state.validationErrors["jobType"],
    )
    LabeledTextField(
        label = "Vehicle Number",
        value = state.vehicleNumber,
        onValueChange = onVehicleNumberChange,
        supportingText = if (state.vehicleLookupLoading) "Looking up…" else null,
    )
    LabeledTextField(
        label = "Model",
        value = state.model,
        onValueChange = onModelChange,
        required = true,
        errorMessage = state.validationErrors["model"],
    )
    LabeledTextField(
        label = "Company",
        value = state.company,
        onValueChange = onCompanyChange,
        required = true,
        errorMessage = state.validationErrors["company"],
    )
    LabeledTextField(
        label = "Caller Name",
        value = state.callerName,
        onValueChange = onCallerNameChange,
        required = true,
        errorMessage = state.validationErrors["callerName"],
    )
    LabeledTextField(
        label = "Caller Phone",
        value = state.callerPhone,
        onValueChange = onCallerPhoneChange,
        required = true,
        errorMessage = state.validationErrors["callerPhone"],
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
    )
    LabeledTextField(
        label = "Location",
        value = state.location,
        onValueChange = onLocationChange,
        required = true,
        errorMessage = state.validationErrors["location"],
        singleLine = false,
        minLines = 2,
    )
    LabeledTextField(
        label = "Breakdown Details",
        value = state.breakdownDetails,
        onValueChange = onBreakdownDetailsChange,
        required = true,
        errorMessage = state.validationErrors["breakdownDetails"],
        singleLine = false,
        minLines = 3,
    )
    LabeledTextField(
        label = "Remarks",
        value = state.remarks,
        onValueChange = onRemarksChange,
        required = true,
        errorMessage = state.validationErrors["remarks"],
        singleLine = false,
        minLines = 2,
    )
    YesNoRadioRow(
        label = "Replacement Needed",
        value = state.replacementNeeded,
        onValueChange = onReplacementNeededChange,
        required = true,
        errorMessage = state.validationErrors["replacementNeeded"],
    )
}

@Composable
private fun WorkshopSection(
    state: BreakdownFormState,
    onWorkshopChange: (String) -> Unit,
    onAccidentToChange: (String) -> Unit,
    onTowingVendorChange: (String) -> Unit,
    onTowPhoneChange: (String) -> Unit,
) {
    LabeledTextField(
        label = "Workshop",
        value = state.workshop,
        onValueChange = onWorkshopChange,
    )
    LabeledTextField(
        label = "Accident To",
        value = state.accidentTo,
        onValueChange = onAccidentToChange,
    )
    LabeledTextField(
        label = "Towing Vendor",
        value = state.towingVendor,
        onValueChange = onTowingVendorChange,
    )
    LabeledTextField(
        label = "Tow Phone",
        value = state.towPhone,
        onValueChange = onTowPhoneChange,
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
    )
}

@Composable
private fun ServiceInfoSection(
    state: BreakdownFormState,
    onRegDateChange: (LocalDate?) -> Unit,
    onKeyPressRemoteOnlyChange: (Boolean) -> Unit,
    onKeyPressManualOnlyChange: (Boolean) -> Unit,
    onCceCustomerChange: (Boolean) -> Unit,
    onDfsFmpChange: (Boolean) -> Unit,
    onNextServicingMileageChange: (String) -> Unit,
    onObuInstallByChange: (String) -> Unit,
    onObuNumberChange: (String) -> Unit,
    onVepChange: (Boolean) -> Unit,
    onNoReplClauseChange: (Boolean) -> Unit,
) {
    DateFieldButton(
        label = "Registration Date",
        value = state.regDate,
        onDateSelected = onRegDateChange,
    )
    CheckboxRow(
        label = "Key Press — Remote Only",
        checked = state.keyPressRemoteOnly,
        onCheckedChange = onKeyPressRemoteOnlyChange,
    )
    CheckboxRow(
        label = "Key Press — Manual Key Only",
        checked = state.keyPressManualOnly,
        onCheckedChange = onKeyPressManualOnlyChange,
    )
    CheckboxRow(
        label = "CCE Customer",
        checked = state.cceCustomer,
        onCheckedChange = onCceCustomerChange,
    )
    CheckboxRow(
        label = "DFS / FMP",
        checked = state.dfsFmp,
        onCheckedChange = onDfsFmpChange,
    )
    LabeledTextField(
        label = "Next Servicing Mileage",
        value = state.nextServicingMileage,
        onValueChange = onNextServicingMileageChange,
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
    )
    LabeledTextField(
        label = "OBU Install By",
        value = state.obuInstallBy,
        onValueChange = onObuInstallByChange,
    )
    LabeledTextField(
        label = "OBU Number",
        value = state.obuNumber,
        onValueChange = onObuNumberChange,
    )
    CheckboxRow(
        label = "VEP",
        checked = state.vep,
        onCheckedChange = onVepChange,
    )
    CheckboxRow(
        label = "No Replacement Clause — C&D Termination",
        checked = state.noReplClause,
        onCheckedChange = onNoReplClauseChange,
    )
}

@Composable
private fun SubmitBar(
    submitting: Boolean,
    onSubmit: () -> Unit,
) {
    Surface(
        tonalElevation = 3.dp,
        color = MaterialTheme.colorScheme.surface,
    ) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .padding(PaddingValues(horizontal = 16.dp, vertical = 12.dp)),
        ) {
            Button(
                onClick = onSubmit,
                enabled = !submitting,
                modifier = Modifier
                    .fillMaxWidth()
                    .height(48.dp),
            ) {
                if (submitting) {
                    CircularProgressIndicator(
                        modifier = Modifier.height(18.dp),
                        strokeWidth = 2.dp,
                        color = MaterialTheme.colorScheme.onPrimary,
                    )
                } else {
                    Text(text = "Submit Report", fontWeight = FontWeight.Medium)
                }
            }
        }
    }
}
