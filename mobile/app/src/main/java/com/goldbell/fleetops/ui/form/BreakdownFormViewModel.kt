package com.goldbell.fleetops.ui.form

import android.net.Uri
import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.goldbell.fleetops.data.auth.AuthRepository
import com.goldbell.fleetops.data.local.LocalReportRepository
import com.goldbell.fleetops.data.network.ApiClient
import com.goldbell.fleetops.data.network.ApiService
import com.goldbell.fleetops.data.network.BreakdownReportRequest
import com.goldbell.fleetops.sync.SyncManager
import com.goldbell.fleetops.ui.form.network.FormApiService
import com.goldbell.fleetops.ui.form.network.MobileBreakdownReportRequest
import com.goldbell.fleetops.ui.nav.Route
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.FlowPreview
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.debounce
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.serialization.encodeToString
import java.time.LocalDate
import java.time.LocalTime
import java.time.OffsetDateTime
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.util.UUID
import javax.inject.Inject

/**
 * State object for the breakdown / accident form.
 *
 * Mirrors the 27 Jotform fields plus photo URIs and transient flags. Dates
 * and times are kept as typed values here; serialization to ISO strings is
 * handled on submit so the wire shape stays stable regardless of how users
 * pick dates.
 */
data class BreakdownFormState(
    val activationDate: LocalDate? = null,
    val activationTime: LocalTime? = null,
    val callTakenBy: String = "",
    val jobType: String = "BREAKDOWN",
    val vehicleNumber: String = "",
    val model: String = "",
    val company: String = "",
    val callerName: String = "",
    val callerPhone: String = "",
    val location: String = "",
    val breakdownDetails: String = "",
    val remarks: String = "",
    val replacementNeeded: Boolean? = null,
    val workshop: String = "",
    val accidentTo: String = "",
    val towingVendor: String = "",
    val towPhone: String = "",
    val regDate: LocalDate? = null,
    val keyPressRemoteOnly: Boolean = false,
    val keyPressManualOnly: Boolean = false,
    val cceCustomer: Boolean = false,
    val dfsFmp: Boolean = false,
    val nextServicingMileage: String = "",
    val obuInstallBy: String = "",
    val obuNumber: String = "",
    val vep: Boolean = false,
    val noReplClause: Boolean = false,
    val photoUris: List<Uri> = emptyList(),
    val submitting: Boolean = false,
    val error: String? = null,
    val vehicleLookupLoading: Boolean = false,
    val validationErrors: Map<String, String> = emptyMap(),
)

/** One-shot events emitted by the submit flow. */
sealed interface SubmitEvent {
    data class Success(val localId: UUID) : SubmitEvent
    data class Failure(val message: String) : SubmitEvent
}

@OptIn(FlowPreview::class)
@HiltViewModel
class BreakdownFormViewModel @Inject constructor(
    @Suppress("unused") private val authRepository: AuthRepository,
    private val localReportRepository: LocalReportRepository,
    private val syncManager: SyncManager,
    private val formApiService: FormApiService,
    private val apiService: ApiService,
    savedStateHandle: SavedStateHandle,
) : ViewModel() {

    /** Assignment id passed in via the nav graph. Nullable for ad-hoc reports. */
    val assignmentId: String? = savedStateHandle.get<String>(Route.FormArgAssignmentId)

    private val _state = MutableStateFlow(BreakdownFormState())
    val state: StateFlow<BreakdownFormState> = _state.asStateFlow()

    private val _submitEvents = MutableSharedFlow<SubmitEvent>(extraBufferCapacity = 1)
    val submitEvents: SharedFlow<SubmitEvent> = _submitEvents.asSharedFlow()

    /** Debounced stream of vehicle-number edits → `/api/fleet/vehicle-lookup`. */
    private val vehicleNumberQuery = MutableStateFlow("")

    init {
        viewModelScope.launch {
            vehicleNumberQuery
                .debounce(VEHICLE_LOOKUP_DEBOUNCE_MS)
                .distinctUntilChanged()
                .filter { it.trim().length >= MIN_VEHICLE_LOOKUP_CHARS }
                .collect { query -> runVehicleLookup(query.trim()) }
        }
        prefillFromAssignment()
    }

    /**
     * When opened from a dispatched case, seed the form from the case detail so
     * the runner doesn't re-key vehicle number, customer, PIC, etc. Only fills
     * fields that are still blank — never clobbers anything typed.
     */
    private fun prefillFromAssignment() {
        val id = assignmentId ?: return
        viewModelScope.launch {
            val detail = runCatching { apiService.getRecovery(id) }.getOrNull()
            val d = detail?.takeIf { it.success }?.data ?: return@launch
            _state.update { s ->
                s.copy(
                    vehicleNumber = s.vehicleNumber.ifBlank { d.vehicleNumber },
                    model = s.model.ifBlank { d.vehicleModel },
                    company = s.company.ifBlank { d.customerName.orEmpty() },
                    callerName = s.callerName.ifBlank { d.customerName.orEmpty() },
                    callerPhone = s.callerPhone.ifBlank { d.customerPhone.orEmpty() },
                    location = s.location.ifBlank { d.location.orEmpty() },
                    // PIC: prefer the assigned officer, fall back to the CCE owner.
                    callTakenBy = s.callTakenBy.ifBlank { d.assignedToName ?: d.assignedCce ?: "" },
                    jobType = d.incidentType?.takeUnless { it.isBlank() } ?: s.jobType,
                )
            }
        }
    }

    // --- field events ---------------------------------------------------

    fun onActivationDateChange(date: LocalDate?) =
        _state.update { it.copy(activationDate = date) }

    fun onActivationTimeChange(time: LocalTime?) =
        _state.update { it.copy(activationTime = time) }

    fun onCallTakenByChange(value: String) =
        _state.update { it.copy(callTakenBy = value, validationErrors = it.validationErrors - "callTakenBy") }

    fun onJobTypeChange(value: String) =
        _state.update { it.copy(jobType = value, validationErrors = it.validationErrors - "jobType") }

    fun onVehicleNumberChange(value: String) {
        _state.update { it.copy(vehicleNumber = value) }
        vehicleNumberQuery.value = value
    }

    fun onModelChange(value: String) =
        _state.update { it.copy(model = value, validationErrors = it.validationErrors - "model") }

    fun onCompanyChange(value: String) =
        _state.update { it.copy(company = value, validationErrors = it.validationErrors - "company") }

    fun onCallerNameChange(value: String) =
        _state.update { it.copy(callerName = value, validationErrors = it.validationErrors - "callerName") }

    fun onCallerPhoneChange(value: String) =
        _state.update { it.copy(callerPhone = value, validationErrors = it.validationErrors - "callerPhone") }

    fun onLocationChange(value: String) =
        _state.update { it.copy(location = value, validationErrors = it.validationErrors - "location") }

    fun onBreakdownDetailsChange(value: String) =
        _state.update { it.copy(breakdownDetails = value, validationErrors = it.validationErrors - "breakdownDetails") }

    fun onRemarksChange(value: String) =
        _state.update { it.copy(remarks = value, validationErrors = it.validationErrors - "remarks") }

    fun onReplacementNeededChange(value: Boolean) =
        _state.update { it.copy(replacementNeeded = value, validationErrors = it.validationErrors - "replacementNeeded") }

    fun onWorkshopChange(value: String) = _state.update { it.copy(workshop = value) }
    fun onAccidentToChange(value: String) = _state.update { it.copy(accidentTo = value) }
    fun onTowingVendorChange(value: String) = _state.update { it.copy(towingVendor = value) }
    fun onTowPhoneChange(value: String) = _state.update { it.copy(towPhone = value) }
    fun onRegDateChange(value: LocalDate?) = _state.update { it.copy(regDate = value) }

    fun onKeyPressRemoteOnlyChange(value: Boolean) = _state.update { it.copy(keyPressRemoteOnly = value) }
    fun onKeyPressManualOnlyChange(value: Boolean) = _state.update { it.copy(keyPressManualOnly = value) }
    fun onCceCustomerChange(value: Boolean) = _state.update { it.copy(cceCustomer = value) }
    fun onDfsFmpChange(value: Boolean) = _state.update { it.copy(dfsFmp = value) }
    fun onNextServicingMileageChange(value: String) =
        _state.update { it.copy(nextServicingMileage = value.filter { ch -> ch.isDigit() }) }
    fun onObuInstallByChange(value: String) = _state.update { it.copy(obuInstallBy = value) }
    fun onObuNumberChange(value: String) = _state.update { it.copy(obuNumber = value) }
    fun onVepChange(value: Boolean) = _state.update { it.copy(vep = value) }
    fun onNoReplClauseChange(value: Boolean) = _state.update { it.copy(noReplClause = value) }

    fun onAddPhotos(uris: List<Uri>) {
        if (uris.isEmpty()) return
        _state.update { current ->
            val existing = current.photoUris.toSet()
            val additions = uris.filter { it !in existing }
            current.copy(photoUris = current.photoUris + additions)
        }
    }

    fun onRemovePhoto(uri: Uri) =
        _state.update { it.copy(photoUris = it.photoUris - uri) }

    fun dismissError() = _state.update { it.copy(error = null) }

    // --- vehicle lookup -------------------------------------------------

    private suspend fun runVehicleLookup(query: String) {
        _state.update { it.copy(vehicleLookupLoading = true) }
        val result = runCatching { formApiService.lookupVehicle(query) }
        _state.update { current ->
            val response = result.getOrNull()
            val body = response?.body()
            if (response != null && response.isSuccessful && body?.success == true && body.data != null) {
                val data = body.data
                current.copy(
                    vehicleLookupLoading = false,
                    model = data.model?.takeIf { it.isNotBlank() } ?: current.model,
                    company = data.customer?.takeIf { it.isNotBlank() } ?: current.company,
                    cceCustomer = if (data.cce.isNullOrBlank()) current.cceCustomer else true,
                )
            } else {
                // Lookup failures are non-fatal — users can type values manually.
                current.copy(vehicleLookupLoading = false)
            }
        }
    }

    // --- submit ---------------------------------------------------------

    fun submit() {
        val current = _state.value
        if (current.submitting) return

        val errors = validate(current)
        if (errors.isNotEmpty()) {
            _state.update {
                it.copy(
                    validationErrors = errors,
                    error = "Please complete the required fields.",
                )
            }
            return
        }

        _state.update { it.copy(submitting = true, error = null, validationErrors = emptyMap()) }

        viewModelScope.launch {
            val outcome = runCatching {
                val assignment = assignmentId ?: error("Missing assignment id")
                val mobileRequest = current.toMobileRequest(assignment)
                val fallbackRequest = current.toLocalRequest(assignment, mobileRequest)

                val localId = localReportRepository.saveReport(
                    request = fallbackRequest,
                    photoUris = current.photoUris,
                )
                syncManager.enqueueReport(localId)
                localId
            }

            outcome.fold(
                onSuccess = { localId ->
                    _state.update { it.copy(submitting = false) }
                    _submitEvents.tryEmit(SubmitEvent.Success(localId))
                },
                onFailure = { throwable ->
                    val message = throwable.message?.takeIf(String::isNotBlank)
                        ?: "Failed to save report. Please try again."
                    _state.update { it.copy(submitting = false, error = message) }
                    _submitEvents.tryEmit(SubmitEvent.Failure(message))
                },
            )
        }
    }

    // --- helpers --------------------------------------------------------

    private fun validate(s: BreakdownFormState): Map<String, String> {
        val errors = mutableMapOf<String, String>()
        if (s.callTakenBy.isBlank()) errors["callTakenBy"] = "Required"
        if (s.jobType.isBlank()) errors["jobType"] = "Required"
        if (s.model.isBlank()) errors["model"] = "Required"
        if (s.company.isBlank()) errors["company"] = "Required"
        if (s.callerName.isBlank()) errors["callerName"] = "Required"
        if (s.callerPhone.isBlank()) errors["callerPhone"] = "Required"
        if (s.location.isBlank()) errors["location"] = "Required"
        if (s.breakdownDetails.isBlank()) errors["breakdownDetails"] = "Required"
        if (s.remarks.isBlank()) errors["remarks"] = "Required"
        if (s.replacementNeeded == null) errors["replacementNeeded"] = "Required"
        return errors
    }

    private fun BreakdownFormState.toMobileRequest(assignment: String): MobileBreakdownReportRequest =
        MobileBreakdownReportRequest(
            assignmentId = assignment,
            activationDate = activationDate?.toString(),
            activationTime = activationTime?.format(TIME_FORMAT),
            callTakenBy = callTakenBy.trim(),
            jobType = jobType,
            vehicleNo = vehicleNumber.trim().takeIf { it.isNotEmpty() },
            model = model.trim(),
            company = company.trim(),
            callerName = callerName.trim(),
            callerHp = callerPhone.trim(),
            location = location.trim(),
            breakdownDetails = breakdownDetails.trim(),
            remarks = remarks.trim(),
            needReplacementVehicle = replacementNeeded == true,
            workshop = workshop.trim().takeIf { it.isNotEmpty() },
            accidentTo = accidentTo.trim().takeIf { it.isNotEmpty() },
            towingVendor = towingVendor.trim().takeIf { it.isNotEmpty() },
            towPhone = towPhone.trim().takeIf { it.isNotEmpty() },
            regDate = regDate?.toString(),
            keyPressRemoteOnly = keyPressRemoteOnly,
            keyPressManualKeyOnly = keyPressManualOnly,
            cceCustomer = cceCustomer,
            dfsFmp = dfsFmp,
            nextServicingMileage = nextServicingMileage.toIntOrNull(),
            obuInstallBy = obuInstallBy.trim().takeIf { it.isNotEmpty() },
            obuNumber = obuNumber.trim().takeIf { it.isNotEmpty() },
            vep = vep,
            noReplCndTerminationClause = noReplClause,
            photoCount = photoUris.size,
        )

    /**
     * Build a [BreakdownReportRequest] (the shape currently accepted by
     * [LocalReportRepository] and [com.goldbell.fleetops.sync.ReportSubmitWorker])
     * while carrying the full 27-field payload in [BreakdownReportRequest.notes]
     * so none of the form data is lost ahead of the backend catching up to
     * [MobileBreakdownReportRequest].
     */
    private fun BreakdownFormState.toLocalRequest(
        assignment: String,
        mobile: MobileBreakdownReportRequest,
    ): BreakdownReportRequest {
        val reportedAt = buildReportedAt(activationDate, activationTime)
        val notesJson = ApiClient.json.encodeToString(mobile)
        return BreakdownReportRequest(
            assignmentId = assignment,
            summary = breakdownDetails.ifBlank { remarks }.take(SUMMARY_MAX_LEN),
            severity = jobType,
            reportedAt = reportedAt,
            photoIds = emptyList(),
            meterReading = nextServicingMileage.toIntOrNull(),
            notes = notesJson,
        )
    }

    private fun buildReportedAt(date: LocalDate?, time: LocalTime?): String {
        val day = date ?: LocalDate.now()
        val clock = time ?: LocalTime.now()
        return OffsetDateTime.of(day, clock, ZoneOffset.UTC)
            .format(DateTimeFormatter.ISO_OFFSET_DATE_TIME)
    }

    private companion object {
        const val VEHICLE_LOOKUP_DEBOUNCE_MS = 400L
        const val MIN_VEHICLE_LOOKUP_CHARS = 3
        const val SUMMARY_MAX_LEN = 280
        val TIME_FORMAT: DateTimeFormatter = DateTimeFormatter.ofPattern("HH:mm")
    }
}
