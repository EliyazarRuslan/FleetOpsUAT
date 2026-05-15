package com.goldbell.fleetops.data.auth

import com.goldbell.fleetops.data.network.ApiService
import com.goldbell.fleetops.data.network.LoginRequest
import com.goldbell.fleetops.data.network.SsoLoginRequest
import kotlinx.coroutines.flow.Flow
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Thin façade over [ApiService] + [TokenStore] that owns the
 * authentication lifecycle. UI layers should only talk to this class —
 * never directly to the API service for auth concerns.
 */
@Singleton
class AuthRepository @Inject constructor(
    private val apiService: ApiService,
    private val tokenStore: TokenStore,
) {

    /** Reactive stream of the current session; `null` means logged out. */
    val session: Flow<UserSession?> = tokenStore.session

    suspend fun login(email: String, password: String): Result<UserSession> = runCatching {
        val trimmedEmail = email.trim()
        require(trimmedEmail.isNotEmpty()) { "Email is required" }
        require(password.isNotEmpty()) { "Password is required" }

        val response = apiService.login(LoginRequest(trimmedEmail, password))
        if (!response.isSuccessful) {
            error("Login failed (${response.code()})")
        }
        val body = response.body() ?: error("Empty login response")
        if (!body.success || body.data == null) {
            error(body.error ?: "Login failed")
        }

        val loginData = body.data
        tokenStore.setSession(token = loginData.token, user = loginData.user)

        UserSession(
            token = loginData.token,
            id = loginData.user.id,
            email = loginData.user.email,
            fullName = loginData.user.fullName,
            role = loginData.user.role,
        )
    }

    suspend fun loginWithSso(idToken: String): Result<UserSession> = runCatching {
        require(idToken.isNotBlank()) { "SSO token is required" }

        val response = apiService.ssoLogin(SsoLoginRequest(idToken = idToken))
        if (!response.isSuccessful) {
            error("SSO login failed (${response.code()})")
        }
        val body = response.body() ?: error("Empty SSO response")
        if (!body.success || body.data == null) {
            error(body.error ?: "SSO login failed")
        }

        val loginData = body.data
        tokenStore.setSession(token = loginData.token, user = loginData.user)

        UserSession(
            token = loginData.token,
            id = loginData.user.id,
            email = loginData.user.email,
            fullName = loginData.user.fullName,
            role = loginData.user.role,
        )
    }

    suspend fun logout() {
        tokenStore.clear()
    }
}
