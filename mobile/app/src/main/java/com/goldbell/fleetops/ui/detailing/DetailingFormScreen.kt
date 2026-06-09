package com.goldbell.fleetops.ui.detailing

import androidx.compose.foundation.clickable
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
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Checkbox
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.ExposedDropdownMenuBox
import androidx.compose.material3.ExposedDropdownMenuDefaults
import androidx.compose.material3.MenuAnchorType
import androidx.compose.material3.TextButton
import androidx.compose.material3.TimePicker
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.material3.rememberTimePickerState
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel

private val FUEL_TYPES: List<String> = listOf(
    "PETROL", "DIESEL", "PETROL_HYBRID", "DIESEL_HYBRID", "ELECTRIC", "OTHER",
)

private val JOB_TYPES: List<String> = listOf(
    "Open Rental", "Replacement", "Long Term Rental", "Servicing", "Detail Only", "Other",
)

private val TIME_SLOTS: List<String> = listOf(
    "0930", "1130", "1330", "RETURNS", "WAITLIST",
)

/**
 * Detailing inspection form mirroring the JotForm "Detailing Sheet" used by
 * coordinators today. Fields are pre-populated from the dispatched job and
 * fully editable by the driver on-site.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DetailingFormScreen(
    assignmentId: String?,
    onBack: () -> Unit,
    onSuccess: () -> Unit,
    viewModel: DetailingFormViewModel = hiltViewModel(),
) {
    @Suppress("UNUSED_EXPRESSION") assignmentId

    val state by viewModel.state.collectAsState()
    val snackbarHostState = remember { SnackbarHostState() }

    LaunchedEffect(state.error) {
        state.error?.let { snackbarHostState.showSnackbar(it) }
    }
    LaunchedEffect(state.submitted) {
        if (state.submitted) onSuccess()
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Detailing Form") },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                    }
                },
            )
        },
        snackbarHost = { SnackbarHost(snackbarHostState) },
    ) { padding ->
        if (state.loading) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(padding),
                contentAlignment = Alignment.Center,
            ) {
                CircularProgressIndicator()
            }
            return@Scaffold
        }

        DetailingFormBody(
            state = state,
            padding = padding,
            onField = viewModel::onField,
            onSubmit = { viewModel.submit(onDone = onSuccess) },
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun DetailingFormBody(
    state: DetailingFormState,
    padding: PaddingValues,
    onField: ((DetailingFormState) -> DetailingFormState) -> Unit,
    onSubmit: () -> Unit,
) {
    val scrollState = rememberScrollState()
    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(padding)
            .verticalScroll(scrollState)
            .padding(horizontal = 16.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        SectionTitle("Job")
        TextField("Detail No.", state.detailNo) { v -> onField { it.copy(detailNo = v) } }
        SimpleDropdown(
            label = "Job Type",
            value = state.purposeOfDetail,
            options = JOB_TYPES,
            onValueChange = { v -> onField { it.copy(purposeOfDetail = v) } },
        )
        TextField("Job PIC", state.jobPic) { v -> onField { it.copy(jobPic = v) } }
        TextField("Reference", state.reference) { v -> onField { it.copy(reference = v) } }

        SectionTitle("Vehicle")
        TextField("Vehicle No.", state.vehicleNumber) { v ->
            onField { it.copy(vehicleNumber = v) }
        }
        TextField("Vehicle Model", state.vehicleModel) { v ->
            onField { it.copy(vehicleModel = v) }
        }
        TextField("Replacement Vehicle", state.replacementVehicle) { v ->
            onField { it.copy(replacementVehicle = v) }
        }
        TextField("Replacement Model", state.replacementVehicleModel) { v ->
            onField { it.copy(replacementVehicleModel = v) }
        }
        TextField("OBU Number", state.obuNumber, KeyboardType.Number) { v ->
            onField { it.copy(obuNumber = v) }
        }
        FuelTypeDropdown(
            value = state.fuelType,
            onValueChange = { v -> onField { it.copy(fuelType = v) } },
        )

        SectionTitle("Customer")
        TextField("Company", state.company) { v -> onField { it.copy(company = v) } }
        TextField("User Name", state.userName) { v -> onField { it.copy(userName = v) } }
        TextField(
            "Contact Number",
            state.contactNumber,
            KeyboardType.Phone,
        ) { v -> onField { it.copy(contactNumber = v) } }

        SectionTitle("Schedule")
        DateField(
            label = "Detail Date",
            value = state.detailDate,
            onValueChange = { v -> onField { it.copy(detailDate = v) } },
        )
        TimeField(
            label = "Start Time",
            value = state.startTime,
            onValueChange = { v -> onField { it.copy(startTime = v) } },
        )
        SimpleDropdown(
            label = "Time Slot",
            value = state.timeSlot,
            options = TIME_SLOTS,
            onValueChange = { v -> onField { it.copy(timeSlot = v) } },
        )
        TextField("Address of Detail", state.addressOfDetail) { v ->
            onField { it.copy(addressOfDetail = v) }
        }

        SectionTitle("Claim / Allowance")
        SimpleDropdown(
            label = "No. Of Detail ($2)",
            value = state.numberOfDetail.toString(),
            options = (1..20).map { it.toString() },
            onValueChange = { v ->
                onField { it.copy(numberOfDetail = v.toIntOrNull() ?: 1) }
            },
        )
        Text(
            text = "Additional Major Job Claim",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        androidx.compose.foundation.layout.Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            ClaimCheckbox("\$12", state.claim12) { v -> onField { it.copy(claim12 = v) } }
            ClaimCheckbox("\$25", state.claim25) { v -> onField { it.copy(claim25 = v) } }
            ClaimCheckbox("\$40", state.claim40) { v -> onField { it.copy(claim40 = v) } }
        }
        TextField(
            "Total Trip Allowance",
            state.totalTripAllowance,
            KeyboardType.Number,
        ) { v -> onField { it.copy(totalTripAllowance = v.filter(Char::isDigit)) } }

        SectionTitle("Notes")
        OutlinedTextField(
            value = state.remarks,
            onValueChange = { v -> onField { it.copy(remarks = v) } },
            label = { Text("Remarks") },
            modifier = Modifier
                .fillMaxWidth()
                .height(120.dp),
        )

        Button(
            onClick = onSubmit,
            enabled = !state.submitting,
            modifier = Modifier
                .fillMaxWidth()
                .height(52.dp),
        ) {
            Text(
                text = if (state.submitting) "Submitting…" else "Submit",
                fontWeight = FontWeight.SemiBold,
            )
        }
    }
}

@Composable
private fun ClaimCheckbox(label: String, checked: Boolean, onChange: (Boolean) -> Unit) {
    androidx.compose.foundation.layout.Row(
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Checkbox(checked = checked, onCheckedChange = onChange)
        Text(label, style = MaterialTheme.typography.bodyMedium)
    }
}

@Composable
private fun SectionTitle(text: String) {
    Text(
        text = text.uppercase(),
        style = MaterialTheme.typography.labelMedium,
        color = MaterialTheme.colorScheme.primary,
        fontWeight = FontWeight.SemiBold,
    )
}

@Composable
private fun TextField(
    label: String,
    value: String,
    keyboardType: KeyboardType = KeyboardType.Text,
    onValueChange: (String) -> Unit,
) {
    OutlinedTextField(
        value = value,
        onValueChange = onValueChange,
        label = { Text(label) },
        singleLine = true,
        keyboardOptions = KeyboardOptions(keyboardType = keyboardType),
        modifier = Modifier.fillMaxWidth(),
    )
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun SimpleDropdown(
    label: String,
    value: String,
    options: List<String>,
    onValueChange: (String) -> Unit,
) {
    var expanded by remember { mutableStateOf(false) }
    ExposedDropdownMenuBox(
        expanded = expanded,
        onExpandedChange = { expanded = !expanded },
    ) {
        OutlinedTextField(
            value = value,
            onValueChange = {},
            readOnly = true,
            label = { Text(label) },
            trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(expanded = expanded) },
            modifier = Modifier
                .fillMaxWidth()
                .menuAnchor(MenuAnchorType.PrimaryNotEditable),
        )
        DropdownMenu(
            expanded = expanded,
            onDismissRequest = { expanded = false },
        ) {
            options.forEach { option ->
                DropdownMenuItem(
                    text = { Text(option) },
                    onClick = {
                        onValueChange(option)
                        expanded = false
                    },
                )
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun DateField(
    label: String,
    value: String,
    onValueChange: (String) -> Unit,
) {
    var showPicker by remember { mutableStateOf(false) }
    val today = java.time.LocalDate.now()
    val initialMillis = remember(value) {
        runCatching { java.time.LocalDate.parse(value) }.getOrNull()
            ?.atStartOfDay(java.time.ZoneOffset.UTC)
            ?.toInstant()
            ?.toEpochMilli()
            ?: today.atStartOfDay(java.time.ZoneOffset.UTC).toInstant().toEpochMilli()
    }
    val datePickerState = rememberDatePickerState(initialSelectedDateMillis = initialMillis)

    OutlinedTextField(
        value = value.ifBlank { today.toString() },
        onValueChange = {},
        readOnly = true,
        label = { Text(label) },
        modifier = Modifier
            .fillMaxWidth()
            .clickable { showPicker = true },
        enabled = false,
        colors = androidx.compose.material3.OutlinedTextFieldDefaults.colors(
            disabledTextColor = MaterialTheme.colorScheme.onSurface,
            disabledBorderColor = MaterialTheme.colorScheme.outline,
            disabledLabelColor = MaterialTheme.colorScheme.onSurfaceVariant,
        ),
    )

    if (showPicker) {
        DatePickerDialog(
            onDismissRequest = { showPicker = false },
            confirmButton = {
                TextButton(onClick = {
                    val millis = datePickerState.selectedDateMillis
                    if (millis != null) {
                        val picked = java.time.Instant.ofEpochMilli(millis)
                            .atZone(java.time.ZoneOffset.UTC)
                            .toLocalDate()
                        onValueChange(picked.toString())
                    }
                    showPicker = false
                }) { Text("OK") }
            },
            dismissButton = {
                TextButton(onClick = { showPicker = false }) { Text("Cancel") }
            },
        ) {
            DatePicker(state = datePickerState)
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun TimeField(
    label: String,
    value: String,
    onValueChange: (String) -> Unit,
) {
    var showPicker by remember { mutableStateOf(false) }
    val parsedHour = remember(value) {
        runCatching { value.split(":")[0].toInt() }.getOrNull() ?: 9
    }
    val parsedMinute = remember(value) {
        runCatching { value.split(":")[1].toInt() }.getOrNull() ?: 0
    }
    val timeState = rememberTimePickerState(
        initialHour = parsedHour,
        initialMinute = parsedMinute,
        is24Hour = true,
    )

    OutlinedTextField(
        value = value,
        onValueChange = {},
        readOnly = true,
        label = { Text(label) },
        placeholder = { Text("HH:mm") },
        modifier = Modifier
            .fillMaxWidth()
            .clickable { showPicker = true },
        enabled = false,
        colors = androidx.compose.material3.OutlinedTextFieldDefaults.colors(
            disabledTextColor = MaterialTheme.colorScheme.onSurface,
            disabledBorderColor = MaterialTheme.colorScheme.outline,
            disabledLabelColor = MaterialTheme.colorScheme.onSurfaceVariant,
        ),
    )

    if (showPicker) {
        androidx.compose.ui.window.Dialog(onDismissRequest = { showPicker = false }) {
            androidx.compose.material3.Surface(
                shape = androidx.compose.material3.MaterialTheme.shapes.large,
                tonalElevation = 6.dp,
                modifier = Modifier.padding(16.dp),
            ) {
                Column(
                    modifier = Modifier.padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    TimePicker(state = timeState)
                    androidx.compose.foundation.layout.Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.End,
                    ) {
                        TextButton(onClick = { showPicker = false }) { Text("Cancel") }
                        TextButton(onClick = {
                            val hh = timeState.hour.toString().padStart(2, '0')
                            val mm = timeState.minute.toString().padStart(2, '0')
                            onValueChange("$hh:$mm")
                            showPicker = false
                        }) { Text("OK") }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun FuelTypeDropdown(
    value: String,
    onValueChange: (String) -> Unit,
) {
    var expanded by remember { mutableStateOf(false) }
    ExposedDropdownMenuBox(
        expanded = expanded,
        onExpandedChange = { expanded = !expanded },
    ) {
        OutlinedTextField(
            value = value,
            onValueChange = {},
            readOnly = true,
            label = { Text("Fuel Type") },
            trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(expanded = expanded) },
            modifier = Modifier
                .fillMaxWidth()

                .menuAnchor(MenuAnchorType.PrimaryNotEditable),
        )
        DropdownMenu(
            expanded = expanded,
            onDismissRequest = { expanded = false },
        ) {
            FUEL_TYPES.forEach { option ->
                DropdownMenuItem(
                    text = { Text(option) },
                    onClick = {
                        onValueChange(option)
                        expanded = false
                    },
                )
            }
        }
    }
}
