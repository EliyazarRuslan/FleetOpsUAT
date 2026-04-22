package com.goldbell.fleetops.di

import android.content.Context
import androidx.work.WorkManager
import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.android.qualifiers.ApplicationContext
import dagger.hilt.components.SingletonComponent
import javax.inject.Singleton

/**
 * Hilt wiring for background sync.
 *
 * [com.goldbell.fleetops.sync.SyncManager] is provided by its own
 * `@Singleton class ... @Inject constructor(...)`, so only process-wide
 * singletons that Hilt cannot reach via constructor injection are
 * declared here.
 *
 * [WorkManager] is exposed as a `@Provides` binding so any future
 * observer/consumer (e.g. a WorkInfo-driven outbox UI) can inject it
 * directly instead of calling [WorkManager.getInstance] at the call
 * site — which in turn makes those consumers unit-testable with a
 * faked WorkManager.
 *
 * WorkManager integration with Hilt-injected [androidx.work.CoroutineWorker]
 * (our three `@HiltWorker`s) is wired at the Application layer via
 * [androidx.work.Configuration.Provider] — see
 * [com.goldbell.fleetops.FleetOpsApp].
 */
@Module
@InstallIn(SingletonComponent::class)
object SyncModule {

    @Provides
    @Singleton
    fun provideWorkManager(
        @ApplicationContext context: Context,
    ): WorkManager = WorkManager.getInstance(context)
}
