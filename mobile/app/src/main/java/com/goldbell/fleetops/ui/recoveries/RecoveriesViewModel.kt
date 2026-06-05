package com.goldbell.fleetops.ui.recoveries

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.goldbell.fleetops.data.network.TowVendorDto
import com.goldbell.fleetops.data.repository.RecoveryRepository
import com.goldbell.fleetops.ui.recoveries.model.RecoveryUi
import com.goldbell.fleetops.ui.recoveries.model.RecoveryUrgency
import com.goldbell.fleetops.ui.recoveries.model.toUi
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

/**
 * Repo-backed state holder for the Recoveries screen.
 *
 * - [refresh] reloads the row list and tow-vendor catalogue in parallel-ish
 *   (the second call defaults to an empty list on failure so a missing
 *   vendor endpoint never blocks the list).
 * - [dispatchTow] / [issueRecoveryVoucher] flip [State.isActionInFlight] and
 *   re-fetch on success so counts stay in sync.
 *
 * The [State] shape stays close to the previous mock-backed VM so screens /
 * previews don't need invasive changes.
 */
@HiltViewModel
class RecoveriesViewModel @Inject constructor(
    private val repo: RecoveryRepository,
) : ViewModel() {

    data class State(
        val filter: RecoveryUrgency = RecoveryUrgency.OPEN,
        val items: List<RecoveryUi> = emptyList(),
        val counts: Map<RecoveryUrgency, Int> = emptyMap(),
        val towVendors: List<TowVendorDto> = emptyList(),
        val isLoading: Boolean = false,
        val isActionInFlight: Boolean = false,
        val error: String? = null,
    )

    private val _state = MutableStateFlow(State())
    val state: StateFlow<State> = _state.asStateFlow()

    init {
        refresh()
    }

    fun onFilterChange(filter: RecoveryUrgency) {
        _state.update { it.copy(filter = filter) }
    }

    fun refresh() {
        viewModelScope.launch {
            _state.update { it.copy(isLoading = true, error = null) }
            val listResult = repo.list()
            val listDtos = listResult.getOrElse { throwable ->
                _state.update {
                    it.copy(
                        isLoading = false,
                        error = throwable.message ?: "Failed to load recoveries",
                    )
                }
                return@launch
            }
            val vendors = repo.listTowVendors().getOrDefault(emptyList())
            val mapped = listDtos.map { it.toUi() }
            _state.update {
                it.copy(
                    items = mapped,
                    counts = countsFor(mapped),
                    towVendors = vendors,
                    isLoading = false,
                    error = null,
                )
            }
        }
    }

    fun dispatchTow(
        recoveryId: String,
        vendorId: String,
        destination: String?,
        notes: String?,
        onDone: (Boolean, String?) -> Unit,
    ) {
        viewModelScope.launch {
            _state.update { it.copy(isActionInFlight = true) }
            val result = repo.dispatchTow(
                recoveryId = recoveryId,
                vendorId = vendorId,
                destination = destination,
                notes = notes,
            )
            _state.update { it.copy(isActionInFlight = false) }
            onDone(result.isSuccess, result.exceptionOrNull()?.message)
            if (result.isSuccess) refresh()
        }
    }

    fun issueRecoveryVoucher(
        recoveryId: String,
        amount: Double?,
        validUntil: String?,
        notes: String?,
        onDone: (Boolean, String?) -> Unit,
    ) {
        viewModelScope.launch {
            _state.update { it.copy(isActionInFlight = true) }
            val result = repo.issueVoucher(
                recoveryId = recoveryId,
                amount = amount,
                validUntil = validUntil,
                notes = notes,
            )
            _state.update { it.copy(isActionInFlight = false) }
            onDone(result.isSuccess, result.exceptionOrNull()?.message)
        }
    }
}

/**
 * Compute counts per urgency, defaulting any missing bucket to zero so the
 * UI can index without null-handling.
 */
internal fun countsFor(items: List<RecoveryUi>): Map<RecoveryUrgency, Int> {
    val grouped = items.groupingBy { it.urgency }.eachCount()
    return RecoveryUrgency.entries.associateWith { grouped[it] ?: 0 }
}
