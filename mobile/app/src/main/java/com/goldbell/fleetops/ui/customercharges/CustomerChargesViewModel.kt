package com.goldbell.fleetops.ui.customercharges

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.goldbell.fleetops.data.repository.CustomerChargeRepository
import com.goldbell.fleetops.ui.customercharges.model.ChargeAction
import com.goldbell.fleetops.ui.customercharges.model.ChargeStatus
import com.goldbell.fleetops.ui.customercharges.model.CustomerChargeUi
import com.goldbell.fleetops.ui.customercharges.model.toUi
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

/**
 * Repo-backed state holder for the Customer Charges screen.
 *
 * `trends` is kept as static placeholders for now — the design surfaces a
 * "↑ 12%" caption per status bucket but the backend doesn't yet ship that
 * figure. Wire it in here when the analytics endpoint lands without changing
 * the screen contract.
 */
@HiltViewModel
class CustomerChargesViewModel @Inject constructor(
    private val repo: CustomerChargeRepository,
) : ViewModel() {

    private val _state = MutableStateFlow(
        State(
            statusFilter = ChargeStatus.ALL,
            allItems = emptyList(),
            trends = mapOf(
                ChargeStatus.DRAFT to ("12%" to true),
                ChargeStatus.SENT to ("3%" to true),
                ChargeStatus.PAID to ("18%" to true),
                ChargeStatus.WAIVED to ("2%" to false),
            ),
        ),
    )
    val state: StateFlow<State> = _state.asStateFlow()

    init {
        refresh()
    }

    fun onStatusFilterChange(filter: ChargeStatus) {
        _state.update { it.copy(statusFilter = filter) }
    }

    fun refresh() {
        viewModelScope.launch {
            _state.update { it.copy(isLoading = true, error = null) }
            val result = repo.list()
            result.fold(
                onSuccess = { dtos ->
                    val mapped = dtos.map { it.toUi() }
                    _state.update {
                        it.copy(
                            allItems = mapped,
                            isLoading = false,
                            error = null,
                        )
                    }
                },
                onFailure = { throwable ->
                    _state.update {
                        it.copy(
                            isLoading = false,
                            error = throwable.message ?: "Failed to load charges",
                        )
                    }
                },
            )
        }
    }

    fun runAction(
        charge: CustomerChargeUi,
        action: ChargeAction,
        reason: String? = null,
        paidAt: String? = null,
        onDone: (Boolean, String?) -> Unit,
    ) {
        viewModelScope.launch {
            _state.update { it.copy(isActionInFlight = true) }
            val result = when (action) {
                ChargeAction.SEND -> repo.send(charge.id)
                ChargeAction.MARK_PAID -> repo.markPaid(charge.id, paidAt)
                ChargeAction.WAIVE -> repo.waive(charge.id, reason ?: "Waived from mobile")
                ChargeAction.DISPUTE -> repo.dispute(charge.id, reason ?: "Disputed from mobile")
            }
            _state.update { it.copy(isActionInFlight = false) }
            onDone(result.isSuccess, result.exceptionOrNull()?.message)
            if (result.isSuccess) refresh()
        }
    }

    /**
     * UI state for the Charges screen.
     *
     * [trends] maps a status bucket to a `(label, up?)` pair, mirroring the
     * "↑ 12%" / "↓ 02%" annotations on the design.
     */
    data class State(
        val statusFilter: ChargeStatus = ChargeStatus.ALL,
        val allItems: List<CustomerChargeUi> = emptyList(),
        val trends: Map<ChargeStatus, Pair<String, Boolean>> = emptyMap(),
        val isLoading: Boolean = false,
        val isActionInFlight: Boolean = false,
        val error: String? = null,
    ) {
        val items: List<CustomerChargeUi>
            get() = when (statusFilter) {
                ChargeStatus.ALL -> allItems
                else -> allItems.filter { it.status == statusFilter }
            }

        val draftCount: Int get() = allItems.count { it.status == ChargeStatus.DRAFT }
        val sentCount: Int get() = allItems.count { it.status == ChargeStatus.SENT }
        val paidCount: Int get() = allItems.count { it.status == ChargeStatus.PAID }
        val waivedCount: Int get() = allItems.count { it.status == ChargeStatus.WAIVED }
        val countAll: Int get() = allItems.size
    }
}
