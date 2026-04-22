package com.goldbell.fleetops.ui.form.network

import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.components.SingletonComponent
import retrofit2.Retrofit
import javax.inject.Singleton

/**
 * Hilt binding for [FormApiService].
 *
 * Lives in the form package (rather than the shared `di/NetworkModule`)
 * because the form agent owns this wire surface. Reuses the app-level
 * [Retrofit] singleton so auth + logging interceptors are consistent.
 */
@Module
@InstallIn(SingletonComponent::class)
object FormNetworkModule {

    @Provides
    @Singleton
    fun provideFormApiService(retrofit: Retrofit): FormApiService =
        retrofit.create(FormApiService::class.java)
}
