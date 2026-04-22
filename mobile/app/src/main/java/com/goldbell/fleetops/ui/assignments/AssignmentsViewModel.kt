package com.goldbell.fleetops.ui.assignments

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.goldbell.fleetops.data.network.ApiService
import com.goldbell.fleetops.ui.assignments.model.AssignmentUi
import com.goldbell.fleetops.ui.assignments.model.toUi
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import javax.inject.Inject

/**
 * Fetches `GET /api/mobile/assignments` and exposes state for the list screen.
 *
 * Keeps a single immutable [AssignmentsState] so the UI layer can render
 * loading / error / empty / list from one source of truth.
 */
@HiltViewModel
class AssignmentsViewModel @Inject constructor(
    private val apiService: ApiService,
) : ViewModel() {

    private val _state = MutableStateFlow(AssignmentsState())
    val state: StateFlow<AssignmentsState> = _state.asStateFlow()

    init {
        refresh()
    }

    /** Kick off a fetch. Safe to call repeatedly — pull-to-refresh uses this. */
    fun refresh() {
        viewModelScope.launch {
            _state.value = _state.value.copy(isLoading = true, error = null)
            val result = runCatching { apiService.getAssignments() }
            _state.value = result.fold(
                onSuccess = { response ->
                    val body = response.body()
                    when {
                        !response.isSuccessful ->
                            _state.value.copy(
                                isLoading = false,
                                error = "Failed to load assignments (${response.code()})",
                            )
                        body == null ->
                            _state.value.copy(isLoading = false, error = "Empty response")
                        !body.success ->
                            _state.value.copy(
                                isLoading = false,
                                error = body.error ?: "Failed to load assignments",
                            )
                        else -> _state.value.copy(
                            isLoading = false,
                            error = null,
                            assignments = body.data.orEmpty().map { it.toUi() },
                        )
                    }
                },
                onFailure = { throwable ->
                    _state.value.copy(
                        isLoading = false,
                        error = throwable.message ?: "Network error",
                    )
                },
            )
        }
    }
}

data class AssignmentsState(
    val isLoading: Boolean = false,
    val assignments: List<AssignmentUi> = emptyList(),
    val error: String? = null,
)
