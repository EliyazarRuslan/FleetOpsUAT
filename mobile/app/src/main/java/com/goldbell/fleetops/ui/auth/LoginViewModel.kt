package com.goldbell.fleetops.ui.auth

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.goldbell.fleetops.data.auth.AuthRepository
import com.goldbell.fleetops.data.auth.UserSession
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

data class LoginUiState(
    val email: String = "",
    val password: String = "",
    val loading: Boolean = false,
    val error: String? = null,
) {
    val canSubmit: Boolean
        get() = !loading && email.isNotBlank() && password.isNotEmpty()
}

@HiltViewModel
class LoginViewModel @Inject constructor(
    private val authRepository: AuthRepository,
) : ViewModel() {

    private val _uiState = MutableStateFlow(LoginUiState())
    val uiState: StateFlow<LoginUiState> = _uiState.asStateFlow()

    fun onEmailChange(email: String) {
        _uiState.update { it.copy(email = email, error = null) }
    }

    fun onPasswordChange(password: String) {
        _uiState.update { it.copy(password = password, error = null) }
    }

    /**
     * Attempt login. Calls [onSuccess] on success with the newly
     * persisted session so the caller can trigger navigation.
     */
    fun onSubmit(onSuccess: (UserSession) -> Unit) {
        val current = _uiState.value
        if (!current.canSubmit) return

        _uiState.update { it.copy(loading = true, error = null) }
        viewModelScope.launch {
            val result = authRepository.login(current.email, current.password)
            result.fold(
                onSuccess = { session ->
                    _uiState.update { it.copy(loading = false, error = null) }
                    onSuccess(session)
                },
                onFailure = { throwable ->
                    _uiState.update {
                        it.copy(
                            loading = false,
                            error = throwable.message?.takeIf(String::isNotBlank)
                                ?: "Unable to sign in. Please try again.",
                        )
                    }
                },
            )
        }
    }

    fun dismissError() {
        _uiState.update { it.copy(error = null) }
    }
}
