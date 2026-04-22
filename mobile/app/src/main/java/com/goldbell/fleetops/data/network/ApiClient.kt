package com.goldbell.fleetops.data.network

import com.goldbell.fleetops.BuildConfig
import kotlinx.serialization.json.Json
import okhttp3.Interceptor
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.logging.HttpLoggingInterceptor
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import java.util.concurrent.TimeUnit

/**
 * Pure factory helpers for building the Retrofit stack. In production
 * we prefer the Hilt-provided singletons in [com.goldbell.fleetops.di.NetworkModule];
 * this object is exposed for tests and for any code path (e.g. workers
 * spun up before DI is ready) that needs a one-off client.
 */
object ApiClient {

    private const val CONNECT_TIMEOUT_SECONDS = 15L
    private const val READ_TIMEOUT_SECONDS = 30L
    private const val WRITE_TIMEOUT_SECONDS = 30L

    /** Permissive but schema-faithful JSON — tolerates additive backend changes. */
    val json: Json = Json {
        ignoreUnknownKeys = true
        explicitNulls = false
        isLenient = true
        encodeDefaults = true
    }

    fun buildLoggingInterceptor(): HttpLoggingInterceptor =
        HttpLoggingInterceptor().apply {
            level = if (BuildConfig.DEBUG) {
                HttpLoggingInterceptor.Level.BODY
            } else {
                HttpLoggingInterceptor.Level.NONE
            }
        }

    fun buildOkHttpClient(
        authInterceptor: AuthInterceptor,
        loggingInterceptor: HttpLoggingInterceptor = buildLoggingInterceptor(),
        extraInterceptors: List<Interceptor> = emptyList(),
    ): OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(CONNECT_TIMEOUT_SECONDS, TimeUnit.SECONDS)
        .readTimeout(READ_TIMEOUT_SECONDS, TimeUnit.SECONDS)
        .writeTimeout(WRITE_TIMEOUT_SECONDS, TimeUnit.SECONDS)
        .addInterceptor(authInterceptor)
        .apply {
            extraInterceptors.forEach(::addInterceptor)
            // Logging interceptor last so it sees the final request.
            if (BuildConfig.DEBUG) addInterceptor(loggingInterceptor)
        }
        .build()

    fun buildRetrofit(
        okHttpClient: OkHttpClient,
        baseUrl: String = BuildConfig.API_BASE_URL,
        json: Json = this.json,
    ): Retrofit {
        require(baseUrl.isNotBlank()) { "API_BASE_URL must be configured in BuildConfig" }
        val normalized = if (baseUrl.endsWith('/')) baseUrl else "$baseUrl/"
        val contentType = "application/json".toMediaType()
        return Retrofit.Builder()
            .baseUrl(normalized)
            .client(okHttpClient)
            .addConverterFactory(json.asConverterFactory(contentType))
            .build()
    }

    fun buildApiService(
        authInterceptor: AuthInterceptor,
        baseUrl: String = BuildConfig.API_BASE_URL,
    ): ApiService {
        val client = buildOkHttpClient(authInterceptor)
        return buildRetrofit(client, baseUrl).create(ApiService::class.java)
    }
}
