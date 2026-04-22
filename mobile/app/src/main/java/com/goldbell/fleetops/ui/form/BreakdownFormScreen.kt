package com.goldbell.fleetops.ui.form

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
        Box(modifier = Modifier.fillMaxSize().padding(innerPadding)) {
            if (state.vehicleLookupLoading) {
                LinearProgressIndicator(
                    modifier = Modifier
                        .fillMaxWidth()
                        .align(Alignment.TopCenter),
                )
            }
            FormBody(
                state = state,
                viewModel = viewModel,
                scrollState = scrollState,
            )
        }
    }
}

@Composable
private fun FormBody(
    state: BreakdownFormState,
    viewModel: BreakdownFormViewModel,
    scrollState: androidx.compose.foundation.ScrollState,
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(scrollState)
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        SectionHeader("Breakdown / Accident")
        BreakdownSection(state = state, viewModel = viewModel)

        SectionHeader("Workshop Information")
        WorkshopSection(state = state, viewModel = viewModel)

        SectionHeader("Service Info")
        ServiceInfoSection(state = state, viewModel = viewModel)

        PhotosSection(
            photos = state.photoUris,
            onAddPhotos = viewModel::onAddPhotos,
            onRemovePhoto = viewModel::onRemovePhoto,
        )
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
    viewModel: BreakdownFormViewModel,
) {
    DateFieldButton(
        label = "Activation Date",
        value = state.activationDate,
        onDateSelected = viewModel::onActivationDateChange,
    )
    TimeFieldButton(
        label = "Activation Time",
        value = state.activationTime,
        onTimeSelected = viewModel::onActivationTimeChange,
    )
    LabeledTextField(
        label = "Call Taken By",
        value = state.callTakenBy,
        onValueChange = viewModel::onCallTakenByChange,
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
        onOptionSelected = viewModel::onJobTypeChange,
        required = true,
        errorMessage = state.validationErrors["jobType"],
    )
    LabeledTextField(
        label = "Vehicle Number",
        value = state.vehicleNumber,
        onValueChange = viewModel::onVehicleNumberChange,
        supportingText = if (state.vehicleLookupLoading) "Looking up…" else null,
    )
    LabeledTextField(
        label = "Model",
        value = state.model,
        onValueChange = viewModel::onModelChange,
        required = true,
        errorMessage = state.validationErrors["model"],
    )
    LabeledTextField(
        label = "Company",
        value = state.company,
        onValueChange = viewModel::onCompanyChange,
        required = true,
        errorMessage = state.validationErrors["company"],
    )
    LabeledTextField(
        label = "Caller Name",
        value = state.callerName,
        onValueChange = viewModel::onCallerNameChange,
        required = true,
        errorMessage = state.validationErrors["callerName"],
    )
    LabeledTextField(
        label = "Caller Phone",
        value = state.callerPhone,
        onValueChange = viewModel::onCallerPhoneChange,
        required = true,
        errorMessage = state.validationErrors["callerPhone"],
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
    )
    LabeledTextField(
        label = "Location",
        value = state.location,
        onValueChange = viewModel::onLocationChange,
        required = true,
        errorMessage = state.validationErrors["location"],
        singleLine = false,
        minLines = 2,
    )
    LabeledTextField(
        label = "Breakdown Details",
        value = state.breakdownDetails,
        onValueChange = viewModel::onBreakdownDetailsChange,
        required = true,
        errorMessage = state.validationErrors["breakdownDetails"],
        singleLine = false,
        minLines = 3,
    )
    LabeledTextField(
        label = "Remarks",
        value = state.remarks,
        onValueChange = viewModel::onRemarksChange,
        required = true,
        errorMessage = state.validationErrors["remarks"],
        singleLine = false,
        minLines = 2,
    )
    YesNoRadioRow(
        label = "Replacement Needed",
        value = state.replacementNeeded,
        onValueChange = viewModel::onReplacementNeededChange,
        required = true,
        errorMessage = state.validationErrors["replacementNeeded"],
    )
}

@Composable
private fun WorkshopSection(
    state: BreakdownFormState,
    viewModel: BreakdownFormViewModel,
) {
    LabeledTextField(
        label = "Workshop",
        value = state.workshop,
        onValueChange = viewModel::onWorkshopChange,
    )
    LabeledTextField(
        label = "Accident To",
        value = state.accidentTo,
        onValueChange = viewModel::onAccidentToChange,
    )
    LabeledTextField(
        label = "Towing Vendor",
        value = state.towingVendor,
        onValueChange = viewModel::onTowingVendorChange,
    )
    LabeledTextField(
        label = "Tow Phone",
        value = state.towPhone,
        onValueChange = viewModel::onTowPhoneChange,
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
    )
}

@Composable
private fun ServiceInfoSection(
    state: BreakdownFormState,
    viewModel: BreakdownFormViewModel,
) {
    DateFieldButton(
        label = "Registration Date",
        value = state.regDate,
        onDateSelected = viewModel::onRegDateChange,
    )
    CheckboxRow(
        label = "Key Press — Remote Only",
        checked = state.keyPressRemoteOnly,
        onCheckedChange = viewModel::onKeyPressRemoteOnlyChange,
    )
    CheckboxRow(
        label = "Key Press — Manual Key Only",
        checked = state.keyPressManualOnly,
        onCheckedChange = viewModel::onKeyPressManualOnlyChange,
    )
    CheckboxRow(
        label = "CCE Customer",
        checked = state.cceCustomer,
        onCheckedChange = viewModel::onCceCustomerChange,
    )
    CheckboxRow(
        label = "DFS / FMP",
        checked = state.dfsFmp,
        onCheckedChange = viewModel::onDfsFmpChange,
    )
    LabeledTextField(
        label = "Next Servicing Mileage",
        value = state.nextServicingMileage,
        onValueChange = viewModel::onNextServicingMileageChange,
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
    )
    LabeledTextField(
        label = "OBU Install By",
        value = state.obuInstallBy,
        onValueChange = viewModel::onObuInstallByChange,
    )
    LabeledTextField(
        label = "OBU Number",
        value = state.obuNumber,
        onValueChange = viewModel::onObuNumberChange,
    )
    CheckboxRow(
        label = "VEP",
        checked = state.vep,
        onCheckedChange = viewModel::onVepChange,
    )
    CheckboxRow(
        label = "No Replacement Clause — C&D Termination",
        checked = state.noReplClause,
        onCheckedChange = viewModel::onNoReplClauseChange,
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
