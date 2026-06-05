package com.goldbell.fleetops.ui.detailing

import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.goldbell.fleetops.data.network.ApiService
import com.goldbell.fleetops.data.network.DetailingReportRequest
import com.goldbell.fleetops.ui.nav.Route
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.util.UUID
import javax.inject.Inject

/**
 * State + actions for the Detailing inspection form. Pre-populates from the
 * dispatched assignment (queried via the same assignments endpoint), then
 * collects the remaining JotForm fields the driver must enter on-site.
 *
 * Submission is idempotent — a [clientReportId] UUID is generated once per
 * viewmodel lifetime so a network retry can dedupe server-side.
 */
@HiltViewModel
class DetailingFormViewModel @Inject constructor(
    private val apiService: ApiService,
    savedStateHandle: SavedStateHandle,
) : ViewModel() {

    private val assignmentId: String? = savedStateHandle[Route.DetailingArgAssignmentId]
    private val clientReportId: String = UUID.randomUUID().toString()

    private val _state = MutableStateFlow(DetailingFormState())
    val state: StateFlow<DetailingFormState> = _state.asStateFlow()

    init {
        prefill()
    }

    private fun prefill() {
        val id = assignmentId ?: return
        _state.update { it.copy(loading = true) }
        viewModelScope.launch {
            val result = runCatching { apiService.getAssignments() }
            val match = result.getOrNull()?.body()?.data
                ?.firstOrNull { dto -> dto.id == id && dto.type.equals("DETAILING", ignoreCase = true) }
            if (match == null) {
                _state.update { it.copy(loading = false, error = "Assignment not found in queue.") }
                return@launch
            }
            _state.update {
                it.copy(
                    loading = false,
                    detailNo = match.detailNo.orEmpty(),
                    vehicleNumber = match.vehicleNumber.orEmpty(),
                    vehicleModel = match.vehicleModel.orEmpty(),
                    addressOfDetail = match.addressOfDetail.orEmpty(),
                    purposeOfDetail = match.purposeOfDetail.orEmpty(),
                    jobPic = match.jobPic.orEmpty(),
                    replacementVehicle = match.replacementVehicle.orEmpty(),
                    replacementVehicleModel = match.replacementVehicleModel.orEmpty(),
                    startTime = match.startTime.orEmpty(),
                    timeSlot = match.timeSlot.orEmpty(),
                    userName = match.userName.orEmpty(),
                    contactNumber = match.contactNumber.orEmpty(),
                    obuNumber = match.obuNumber.orEmpty(),
                    fuelType = match.fuelType.orEmpty(),
                    company = match.company.orEmpty(),
                    remarks = match.remarks.orEmpty(),
                    detailDate = match.detailDate?.take(10).orEmpty().ifBlank {
                        LocalDate.now().toString()
                    },
                    dispatchId = match.dispatchId,
                )
            }
        }
    }

    fun onField(update: (DetailingFormState) -> DetailingFormState) {
        _state.update(update)
    }

    fun submit(onDone: () -> Unit) {
        val current = _state.value
        if (current.submitting) return
        if (current.vehicleNumber.isBlank() || current.jobPic.isBlank()) {
            _state.update { it.copy(error = "Vehicle Number and Job PIC are required.") }
            return
        }

        _state.update { it.copy(submitting = true, error = null) }
        viewModelScope.launch {
            val majorClaims = buildList {
                if (current.claim12) add("12")
                if (current.claim25) add("25")
                if (current.claim40) add("40")
            }.joinToString(",").ifEmpty { null }

            val request = DetailingReportRequest(
                detailingJobId = assignmentId,
                dispatchId = current.dispatchId,
                clientReportId = clientReportId,
                numberOfDetail = current.numberOfDetail,
                majorJobClaim = majorClaims,
                totalTripAllowance = current.totalTripAllowance.toIntOrNull(),
                detailNo = current.detailNo.ifBlank { null },
                vehicleNumber = current.vehicleNumber.ifBlank { null },
                vehicleModel = current.vehicleModel.ifBlank { null },
                addressOfDetail = current.addressOfDetail.ifBlank { null },
                purposeOfDetail = current.purposeOfDetail.ifBlank { null },
                jobPic = current.jobPic.ifBlank { null },
                replacementVehicle = current.replacementVehicle.ifBlank { null },
                replacementVehicleModel = current.replacementVehicleModel.ifBlank { null },
                detailDate = current.detailDate.ifBlank { null },
                startTime = current.startTime.ifBlank { null },
                timeSlot = current.timeSlot.ifBlank { null },
                reference = current.reference.ifBlank { null },
                userName = current.userName.ifBlank { null },
                contactNumber = current.contactNumber.ifBlank { null },
                obuNumber = current.obuNumber.ifBlank { null },
                fuelType = current.fuelType.ifBlank { null },
                company = current.company.ifBlank { null },
                signatureUrl = current.signatureUrl.ifBlank { null },
                remarks = current.remarks.ifBlank { null },
                photoUrls = current.photoUrls,
            )

            val result = runCatching { apiService.submitDetailingReport(request) }
            result.fold(
                onSuccess = { response ->
                    if (response.isSuccessful && response.body()?.success == true) {
                        _state.update { it.copy(submitting = false, submitted = true) }
                        onDone()
                    } else {
                        val rawError = response.errorBody()?.string()
                        val msg = response.body()?.error
                            ?: parseEnvelopeError(rawError)
                            ?: rawError?.take(400)
                            ?: "Submit failed (${response.code()})"
                        _state.update { it.copy(submitting = false, error = msg) }
                    }
                },
                onFailure = { throwable ->
                    _state.update {
                        it.copy(
                            submitting = false,
                            error = throwable.message ?: "Submit failed",
                        )
                    }
                },
            )
        }
    }
}

private fun parseEnvelopeError(raw: String?): String? {
    if (raw.isNullOrBlank()) return null
    return try {
        val json = kotlinx.serialization.json.Json { ignoreUnknownKeys = true }
        json.parseToJsonElement(raw)
            .let { it as? kotlinx.serialization.json.JsonObject }
            ?.get("error")
            ?.let { it as? kotlinx.serialization.json.JsonPrimitive }
            ?.contentOrNull
    } catch (_: Throwable) {
        null
    }
}

private val kotlinx.serialization.json.JsonPrimitive.contentOrNull: String?
    get() = if (isString) content else null

/** Form state — all 19 JotForm fields + UI flags. */
data class DetailingFormState(
    val loading: Boolean = false,
    val submitting: Boolean = false,
    val submitted: Boolean = false,
    val error: String? = null,

    val dispatchId: String? = null,

    val detailNo: String = "",
    val vehicleNumber: String = "",
    val vehicleModel: String = "",
    val addressOfDetail: String = "",
    val purposeOfDetail: String = "",
    val jobPic: String = "",
    val replacementVehicle: String = "",
    val replacementVehicleModel: String = "",
    val detailDate: String = "",
    val startTime: String = "",
    val timeSlot: String = "",
    val reference: String = "",
    val userName: String = "",
    val contactNumber: String = "",
    val obuNumber: String = "",
    val fuelType: String = "",
    val company: String = "",
    val numberOfDetail: Int = 1,
    val claim12: Boolean = false,
    val claim25: Boolean = false,
    val claim40: Boolean = false,
    val totalTripAllowance: String = "",

    val signatureUrl: String = "",
    val remarks: String = "",
    val photoUrls: List<String> = emptyList(),
)
