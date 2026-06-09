package com.goldbell.fleetops.data.network

import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.Interceptor
import okhttp3.Response
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Rewrites each request's scheme/host/port to the currently-configured server
 * URL ([ServerUrlStore]). Retrofit keeps a fixed placeholder baseUrl, so this
 * lets the device target any host at runtime without rebuilding the Retrofit
 * stack. The request path/query are preserved.
 */
@Singleton
class HostSelectionInterceptor @Inject constructor(
    private val serverUrlStore: ServerUrlStore,
) : Interceptor {

    override fun intercept(chain: Interceptor.Chain): Response {
        val request = chain.request()
        val target = serverUrlStore.currentOrDefault().toHttpUrlOrNull()
            ?: return chain.proceed(request)

        val rewritten = request.url.newBuilder()
            .scheme(target.scheme)
            .host(target.host)
            .port(target.port)
            .build()

        return chain.proceed(request.newBuilder().url(rewritten).build())
    }
}
