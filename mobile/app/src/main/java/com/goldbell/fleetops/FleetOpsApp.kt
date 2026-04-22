package com.goldbell.fleetops

import android.app.Application
import androidx.hilt.work.HiltWorkerFactory
import androidx.work.Configuration
import com.goldbell.fleetops.push.NotificationHelper
import dagger.hilt.android.HiltAndroidApp
import javax.inject.Inject

/**
 * Application entry point. Triggers Hilt DI graph construction and wires
 * WorkManager's on-demand initialization to the [HiltWorkerFactory] so
 * our [androidx.hilt.work.HiltWorker]-annotated workers can
 * constructor-inject their dependencies.
 *
 * Implementing [Configuration.Provider] disables WorkManager's default
 * initializer (already removed from the manifest by Hilt's
 * `androidx.startup` integration) and replaces it with a configuration
 * whose factory knows how to build our Hilt-bound workers.
 */
@HiltAndroidApp
class FleetOpsApp : Application(), Configuration.Provider {

    @Inject
    lateinit var workerFactory: HiltWorkerFactory

    override val workManagerConfiguration: Configuration
        get() = Configuration.Builder()
            .setWorkerFactory(workerFactory)
            .build()

    override fun onCreate() {
        super.onCreate()
        // Create the breakdown-assignment channel as early as possible so
        // an FCM push that arrives before any UI screen can still notify.
        NotificationHelper.ensureChannel(this)
    }
}
