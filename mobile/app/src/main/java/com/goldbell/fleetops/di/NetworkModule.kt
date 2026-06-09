package com.goldbell.fleetops.di

import com.goldbell.fleetops.BuildConfig
import com.goldbell.fleetops.data.network.ApiClient
import com.goldbell.fleetops.data.network.ApiService
import com.goldbell.fleetops.data.network.AuthInterceptor
import com.goldbell.fleetops.data.network.HostSelectionInterceptor
import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.components.SingletonComponent
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.serialization.json.Json
import okhttp3.OkHttpClient
import okhttp3.logging.HttpLoggingInterceptor
import retrofit2.Retrofit
import javax.inject.Singleton

@Module
@InstallIn(SingletonComponent::class)
object NetworkModule {

    @Provides
    @Singleton
    fun provideJson(): Json = ApiClient.json

    @Provides
    @Singleton
    fun provideLoggingInterceptor(): HttpLoggingInterceptor =
        ApiClient.buildLoggingInterceptor()

    /** Application-lifetime scope for background mirroring (e.g. ServerUrlStore cache). */
    @Provides
    @Singleton
    fun provideAppScope(): CoroutineScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    @Provides
    @Singleton
    fun provideOkHttpClient(
        authInterceptor: AuthInterceptor,
        hostSelectionInterceptor: HostSelectionInterceptor,
        loggingInterceptor: HttpLoggingInterceptor,
    ): OkHttpClient = ApiClient.buildOkHttpClient(
        authInterceptor = authInterceptor,
        loggingInterceptor = loggingInterceptor,
        extraInterceptors = listOf(hostSelectionInterceptor),
    )

    @Provides
    @Singleton
    fun provideRetrofit(
        okHttpClient: OkHttpClient,
        json: Json,
    ): Retrofit = ApiClient.buildRetrofit(
        okHttpClient = okHttpClient,
        baseUrl = BuildConfig.API_BASE_URL,
        json = json,
    )

    @Provides
    @Singleton
    fun provideApiService(retrofit: Retrofit): ApiService =
        retrofit.create(ApiService::class.java)
}
