package com.goldbell.fleetops.ui.auth

import android.app.Activity
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.goldbell.fleetops.data.auth.AuthRepository
import com.goldbell.fleetops.data.auth.SsoCancelledException
import com.goldbell.fleetops.data.auth.SsoClient
import com.goldbell.fleetops.data.auth.UserSession
import com.goldbell.fleetops.data.network.ServerUrlStore
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

data class LoginUiState(
    val email: String = "",
    val password: String = "",
    val loading: Boolean = false,
    val ssoLoading: Boolean = false,
    val ssoAvailable: Boolean = false,
    val error: String? = null,
) {
    val canSubmit: Boolean
        get() = !loading && !ssoLoading && email.isNotBlank() && password.isNotEmpty()

    val canSubmitSso: Boolean
        get() = !loading && !ssoLoading && ssoAvailable
}

@HiltViewModel
class LoginViewModel @Inject constructor(
    private val authRepository: AuthRepository,
    private val ssoClient: SsoClient,
    private val serverUrlStore: ServerUrlStore,
) : ViewModel() {

    private val _uiState = MutableStateFlow(LoginUiState(ssoAvailable = ssoClient.isConfigured))
    val uiState: StateFlow<LoginUiState> = _uiState.asStateFlow()

    /** Currently-configured backend base URL, editable from the Server settings dialog. */
    val serverUrl: StateFlow<String> = serverUrlStore.baseUrlFlow.stateIn(
        scope = viewModelScope,
        started = SharingStarted.Eagerly,
        initialValue = serverUrlStore.currentOrDefault(),
    )

    /** Persist a new backend URL — takes effect immediately, no rebuild. */
    fun saveServerUrl(url: String) {
        viewModelScope.launch { serverUrlStore.setBaseUrl(url) }
    }

    fun onEmailChange(email: String) {
        _uiState.update { it.copy(email = email, error = null) }
    }

    fun onPasswordChange(password: String) {
        _uiState.update { it.copy(password = password, error = null) }
    }

    /**
     * Attempt password login. Calls [onSuccess] on success.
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

    /**
     * Launch MSAL interactive sign-in, then exchange the resulting Azure AD
     * id_token for a FleetOps mobile JWT via /api/mobile/auth/sso.
     *
     * [activity] is required because MSAL needs to host its Custom Tab on
     * top of the current task — the Compose `LocalContext` typically resolves
     * to an Activity already, but the caller passes it explicitly so we don't
     * silently break if that ever changes.
     */
    fun onSsoSubmit(activity: Activity, onSuccess: (UserSession) -> Unit) {
        val current = _uiState.value
        if (!current.canSubmitSso) return

        _uiState.update { it.copy(ssoLoading = true, error = null) }
        viewModelScope.launch {
            val idTokenResult = ssoClient.signIn(activity)
            idTokenResult.fold(
                onSuccess = { idToken ->
                    val loginResult = authRepository.loginWithSso(idToken)
                    loginResult.fold(
                        onSuccess = { session ->
                            _uiState.update { it.copy(ssoLoading = false, error = null) }
                            onSuccess(session)
                        },
                        onFailure = { throwable ->
                            _uiState.update {
                                it.copy(
                                    ssoLoading = false,
                                    error = throwable.message
                                        ?.takeIf(String::isNotBlank)
                                        ?: "SSO sign-in failed. Please try again.",
                                )
                            }
                        },
                    )
                },
                onFailure = { throwable ->
                    val message = when (throwable) {
                        is SsoCancelledException -> null
                        else -> throwable.message?.takeIf(String::isNotBlank)
                            ?: "Microsoft sign-in failed."
                    }
                    _uiState.update {
                        it.copy(ssoLoading = false, error = message)
                    }
                },
            )
        }
    }

    fun dismissError() {
        _uiState.update { it.copy(error = null) }
    }
}
