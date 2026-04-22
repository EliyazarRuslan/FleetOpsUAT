package com.goldbell.fleetops.sync

import android.content.Context
import androidx.hilt.work.HiltWorker
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import com.goldbell.fleetops.data.auth.TokenStore
import com.goldbell.fleetops.data.network.ApiService
import com.goldbell.fleetops.data.network.DeviceRegisterRequest
import dagger.assisted.Assisted
import dagger.assisted.AssistedInject
import kotlinx.coroutines.flow.firstOrNull

/**
 * Posts the current FCM token + device identifier to the backend so the
 * server can target push notifications at this device.
 *
 * The worker tolerates "not logged in yet" by returning [Result.success]
 * — there is nothing to register if there is no session, and when the
 * user logs in [com.goldbell.fleetops.sync.SyncManager.enqueueDeviceRegistration]
 * can be re-triggered with the stored token.
 */
@HiltWorker
class DeviceRegistrationWorker @AssistedInject constructor(
    @Assisted context: Context,
    @Assisted params: WorkerParameters,
    private val apiService: ApiService,
    private val tokenStore: TokenStore,
) : CoroutineWorker(context, params) {

    override suspend fun doWork(): Result {
        val fcmToken = inputData.getString(KEY_FCM_TOKEN)
            ?: return Result.failure()
        val deviceId = inputData.getString(KEY_DEVICE_ID)
            ?: return Result.failure()

        // Registration is user-scoped — if nobody is logged in, defer.
        val session = tokenStore.session.firstOrNull() ?: return Result.success()
        if (session.token.isBlank()) return Result.success()

        val request = DeviceRegisterRequest(
            deviceId = deviceId,
            fcmToken = fcmToken,
        )

        return runCatching { apiService.registerDevice(request) }
            .fold(
                onSuccess = { response ->
                    when {
                        response.isSuccessful -> Result.success()
                        // 4xx (excluding 408/429): bad request — retrying won't help.
                        response.code() in 400..499 &&
                            response.code() != 408 &&
                            response.code() != 429 -> Result.failure()
                        // 5xx / transient: let WorkManager retry w/ exponential backoff.
                        else -> Result.retry()
                    }
                },
                onFailure = { Result.retry() },
            )
    }

    companion object {
        const val KEY_FCM_TOKEN = "fcm_token"
        const val KEY_DEVICE_ID = "device_id"
    }
}
