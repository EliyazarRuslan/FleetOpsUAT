package com.goldbell.fleetops.sync

import android.annotation.SuppressLint
import android.content.Context
import android.provider.Settings
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.Data
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import dagger.hilt.android.qualifiers.ApplicationContext
import java.util.UUID
import java.util.concurrent.TimeUnit
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Single entry point for enqueuing background sync work.
 *
 * Centralising this keeps the three WorkManager-backed concerns
 * (device registration, report submission, photo upload) behind a
 * stable in-process API so the workers' input-data keys and unique-name
 * schemes don't leak into UI code.
 *
 * All work runs on [NetworkType.CONNECTED] with exponential backoff
 * starting at 30 seconds. Unique-name policies are chosen per flow:
 *  - registration: REPLACE  — only the newest token matters.
 *  - report submit: KEEP    — re-enqueueing the same local report must
 *                             not clobber an in-flight attempt.
 *  - photo upload: KEEP     — same reason, per-photo.
 */
@Singleton
class SyncManager @Inject constructor(
    @ApplicationContext private val appContext: Context,
) {

    private val workManager: WorkManager by lazy { WorkManager.getInstance(appContext) }

    /**
     * Enqueue (or replace) the one-shot device-registration worker for
     * the freshly-rotated [fcmToken]. The worker is a no-op when the
     * user is not signed in — see [DeviceRegistrationWorker].
     */
    fun enqueueDeviceRegistration(fcmToken: String) {
        if (fcmToken.isBlank()) return

        val inputData = Data.Builder()
            .putString(DeviceRegistrationWorker.KEY_FCM_TOKEN, fcmToken)
            .putString(DeviceRegistrationWorker.KEY_DEVICE_ID, deviceId())
            .build()

        val request = OneTimeWorkRequestBuilder<DeviceRegistrationWorker>()
            .setInputData(inputData)
            .setConstraints(NETWORK_CONSTRAINTS)
            .setBackoffCriteria(
                BackoffPolicy.EXPONENTIAL,
                BACKOFF_INITIAL_DELAY_SECONDS,
                TimeUnit.SECONDS,
            )
            .addTag(TAG_DEVICE_REGISTRATION)
            .build()

        workManager.enqueueUniqueWork(
            UNIQUE_NAME_DEVICE_REGISTRATION,
            ExistingWorkPolicy.REPLACE,
            request,
        )
    }

    /**
     * Enqueue a report-submit worker for the given local report. Safe to
     * call multiple times: [ExistingWorkPolicy.KEEP] preserves any
     * in-flight attempt.
     */
    fun enqueueReport(localReportId: UUID) {
        val inputData = Data.Builder()
            .putString(ReportSubmitWorker.KEY_LOCAL_REPORT_ID, localReportId.toString())
            .build()

        val request = OneTimeWorkRequestBuilder<ReportSubmitWorker>()
            .setInputData(inputData)
            .setConstraints(NETWORK_CONSTRAINTS)
            .setBackoffCriteria(
                BackoffPolicy.EXPONENTIAL,
                BACKOFF_INITIAL_DELAY_SECONDS,
                TimeUnit.SECONDS,
            )
            .addTag(TAG_REPORT_SUBMIT)
            .build()

        workManager.enqueueUniqueWork(
            uniqueReportName(localReportId),
            ExistingWorkPolicy.KEEP,
            request,
        )
    }

    /**
     * Enqueue a photo-upload worker for a single photo attached to
     * [localReportId]. One worker per photo keeps failures isolated —
     * a single corrupt file cannot block the rest of the batch.
     */
    fun enqueuePhoto(localReportId: UUID, localPhotoId: UUID) {
        val inputData = Data.Builder()
            .putString(PhotoUploadWorker.KEY_REPORT_ID, localReportId.toString())
            .putString(PhotoUploadWorker.KEY_PHOTO_ID, localPhotoId.toString())
            .build()

        val request = OneTimeWorkRequestBuilder<PhotoUploadWorker>()
            .setInputData(inputData)
            .setConstraints(NETWORK_CONSTRAINTS)
            .setBackoffCriteria(
                BackoffPolicy.EXPONENTIAL,
                BACKOFF_INITIAL_DELAY_SECONDS,
                TimeUnit.SECONDS,
            )
            .addTag(TAG_PHOTO_UPLOAD)
            .build()

        workManager.enqueueUniqueWork(
            uniquePhotoName(localPhotoId),
            ExistingWorkPolicy.KEEP,
            request,
        )
    }

    /**
     * Stable per-install device identifier. [Settings.Secure.ANDROID_ID]
     * is reset on factory-reset and differs per sign-in-user on device
     * owners, which matches our "one registration per device per user"
     * semantic.
     */
    @SuppressLint("HardwareIds")
    private fun deviceId(): String {
        val raw = Settings.Secure.getString(
            appContext.contentResolver,
            Settings.Secure.ANDROID_ID,
        )
        return raw?.takeIf { it.isNotBlank() } ?: FALLBACK_DEVICE_ID
    }

    companion object {
        const val UNIQUE_NAME_DEVICE_REGISTRATION = "device-register"
        const val TAG_DEVICE_REGISTRATION = "fleetops.sync.device_registration"
        const val TAG_REPORT_SUBMIT = "fleetops.sync.report_submit"
        const val TAG_PHOTO_UPLOAD = "fleetops.sync.photo_upload"

        private const val BACKOFF_INITIAL_DELAY_SECONDS = 30L
        private const val FALLBACK_DEVICE_ID = "unknown-device"

        private val NETWORK_CONSTRAINTS: Constraints = Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .build()

        fun uniqueReportName(localReportId: UUID): String =
            "report-submit-$localReportId"

        fun uniquePhotoName(localPhotoId: UUID): String =
            "photo-upload-$localPhotoId"
    }
}
