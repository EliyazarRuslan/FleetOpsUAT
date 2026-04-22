package com.goldbell.fleetops.data.network

import com.goldbell.fleetops.data.auth.TokenStore
import kotlinx.coroutines.flow.firstOrNull
import kotlinx.coroutines.runBlocking
import okhttp3.Interceptor
import okhttp3.Response
import javax.inject.Inject
import javax.inject.Singleton

/**
 * OkHttp interceptor that attaches a `Bearer <jwt>` header to every
 * outbound request, reading the current token from [TokenStore].
 *
 * The login endpoint is skipped so we never ship a stale token on the
 * very request that is meant to obtain a new one.
 */
@Singleton
class AuthInterceptor @Inject constructor(
    private val tokenStore: TokenStore,
) : Interceptor {

    override fun intercept(chain: Interceptor.Chain): Response {
        val originalRequest = chain.request()
        val path = originalRequest.url.encodedPath

        if (path.endsWith(LOGIN_PATH_SUFFIX)) {
            return chain.proceed(originalRequest)
        }

        // OkHttp interceptors are synchronous; bridge to the suspending
        // DataStore read. This runs on OkHttp's dispatcher thread, not
        // the main thread, so blocking here is safe.
        val token = runBlocking { tokenStore.session.firstOrNull()?.token }

        val authedRequest = if (token.isNullOrBlank()) {
            originalRequest
        } else {
            originalRequest.newBuilder()
                .header("Authorization", "Bearer $token")
                .build()
        }

        return chain.proceed(authedRequest)
    }

    private companion object {
        const val LOGIN_PATH_SUFFIX = "/auth/login"
    }
}
