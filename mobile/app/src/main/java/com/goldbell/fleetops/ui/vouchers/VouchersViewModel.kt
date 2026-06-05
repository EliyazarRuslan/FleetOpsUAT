package com.goldbell.fleetops.ui.vouchers

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.goldbell.fleetops.data.repository.VoucherRepository
import com.goldbell.fleetops.ui.vouchers.model.VoucherAction
import com.goldbell.fleetops.ui.vouchers.model.VoucherStatus
import com.goldbell.fleetops.ui.vouchers.model.VoucherType
import com.goldbell.fleetops.ui.vouchers.model.VoucherUi
import com.goldbell.fleetops.ui.vouchers.model.toUi
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

/**
 * Repo-backed state holder for the Vouchers screen.
 *
 * Stats `issuedToday` / `redeemedToday` are recomputed from [State.allItems]
 * after every refresh — same definitions the mock data used (counts by
 * [VoucherStatus]), now sourced from the live list.
 */
@HiltViewModel
class VouchersViewModel @Inject constructor(
    private val repo: VoucherRepository,
) : ViewModel() {

    private val _state = MutableStateFlow(State())
    val state: StateFlow<State> = _state.asStateFlow()

    init {
        refresh()
    }

    fun onTypeFilterChange(filter: VoucherType) {
        _state.update { it.copy(typeFilter = filter) }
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
                            issuedToday = mapped.count { v -> v.status == VoucherStatus.ISSUED },
                            redeemedToday = mapped.count { v -> v.status == VoucherStatus.REDEEMED },
                            isLoading = false,
                            error = null,
                        )
                    }
                },
                onFailure = { throwable ->
                    _state.update {
                        it.copy(
                            isLoading = false,
                            error = throwable.message ?: "Failed to load vouchers",
                        )
                    }
                },
            )
        }
    }

    fun runAction(
        voucher: VoucherUi,
        action: VoucherAction,
        reason: String? = null,
        onDone: (Boolean, String?) -> Unit,
    ) {
        viewModelScope.launch {
            _state.update { it.copy(isActionInFlight = true) }
            val result = when (action) {
                VoucherAction.SEND -> repo.send(voucher.id)
                VoucherAction.REDEEM -> repo.redeem(voucher.id)
                VoucherAction.VOID -> repo.void(voucher.id, reason ?: "Voided from mobile")
            }
            _state.update { it.copy(isActionInFlight = false) }
            onDone(result.isSuccess, result.exceptionOrNull()?.message)
            if (result.isSuccess) refresh()
        }
    }

    /**
     * UI state for [VouchersScreen]. [items] returns the visible subset after
     * applying [typeFilter]; [allItems] is held separately so segment counts
     * remain stable across filter changes.
     */
    data class State(
        val typeFilter: VoucherType = VoucherType.ALL,
        val allItems: List<VoucherUi> = emptyList(),
        val issuedToday: Int = 0,
        val redeemedToday: Int = 0,
        val isLoading: Boolean = false,
        val isActionInFlight: Boolean = false,
        val error: String? = null,
    ) {
        val items: List<VoucherUi>
            get() = when (typeFilter) {
                VoucherType.ALL -> allItems
                else -> allItems.filter { it.type == typeFilter }
            }

        val countAll: Int get() = allItems.size
        val countRecovery: Int get() = allItems.count { it.type == VoucherType.RECOVERY }
        val countExchange: Int get() = allItems.count { it.type == VoucherType.EXCHANGE }
    }
}
