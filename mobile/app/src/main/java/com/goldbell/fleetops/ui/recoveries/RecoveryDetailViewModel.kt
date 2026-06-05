package com.goldbell.fleetops.ui.recoveries

import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.goldbell.fleetops.data.network.RecoveryDetailDto
import com.goldbell.fleetops.data.repository.RecoveryRepository
import com.goldbell.fleetops.ui.nav.Route
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

/**
 * State holder for the recovery detail screen.
 *
 * Pulls the recovery id from [SavedStateHandle] (populated by the nav graph
 * via the `recoveryId` path arg) and hits
 * [RecoveryRepository.get] on init.
 *
 * The screen distinguishes three buckets: loading, error (with retry) and
 * data. If the backend endpoint isn't live yet the repository surfaces an
 * `IllegalStateException` from the envelope unwrap (or a 404 from Retrofit)
 * — either way it flows into [State.error] and the screen shows an inline
 * banner + Retry, never crashes.
 */
@HiltViewModel
class RecoveryDetailViewModel @Inject constructor(
    private val repo: RecoveryRepository,
    savedStateHandle: SavedStateHandle,
) : ViewModel() {

    private val recoveryId: String = checkNotNull(
        savedStateHandle.get<String>(Route.RecoveryArgId),
    ) { "RecoveryDetailViewModel requires a non-null ${Route.RecoveryArgId} nav arg" }

    data class State(
        val detail: RecoveryDetailDto? = null,
        val isLoading: Boolean = false,
        val error: String? = null,
    )

    private val _state = MutableStateFlow(State())
    val state: StateFlow<State> = _state.asStateFlow()

    init {
        load()
    }

    fun load() {
        viewModelScope.launch {
            _state.update { it.copy(isLoading = true, error = null) }
            repo.get(recoveryId).fold(
                onSuccess = { dto ->
                    _state.update { it.copy(detail = dto, isLoading = false, error = null) }
                },
                onFailure = { throwable ->
                    _state.update {
                        it.copy(
                            isLoading = false,
                            error = throwable.message ?: "Failed to load recovery",
                        )
                    }
                },
            )
        }
    }
}
