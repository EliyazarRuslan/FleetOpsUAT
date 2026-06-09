package com.goldbell.fleetops.sync

import android.content.Context
import androidx.hilt.work.HiltWorker
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import com.goldbell.fleetops.data.local.LocalReportRepository
import com.goldbell.fleetops.data.local.PhotoSyncStatus
import com.goldbell.fleetops.data.network.ApiService
import dagger.assisted.Assisted
import dagger.assisted.AssistedInject
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.MultipartBody
import okhttp3.RequestBody.Companion.asRequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.File
import java.util.UUID

/**
 * Uploads a single locally-cached photo to the backend, then updates the
 * corresponding [com.goldbell.fleetops.data.local.LocalPhoto] row with
 * the remote URL.
 *
 * One worker per photo keeps each upload independently retryable and
 * means a single corrupt file cannot block the rest of the batch.
 */
@HiltWorker
class PhotoUploadWorker @AssistedInject constructor(
    @Assisted context: Context,
    @Assisted params: WorkerParameters,
    private val apiService: ApiService,
    private val repository: LocalReportRepository,
) : CoroutineWorker(context, params) {

    override suspend fun doWork(): Result {
        val photoIdRaw = inputData.getString(KEY_PHOTO_ID) ?: return Result.failure()
        val photoId = runCatching { UUID.fromString(photoIdRaw) }.getOrNull()
            ?: return Result.failure()

        val localReportId = runCatching {
            UUID.fromString(inputData.getString(KEY_REPORT_ID) ?: return Result.failure())
        }.getOrNull() ?: return Result.failure()

        val photo = repository.photosForReport(localReportId)
            .firstOrNull { it.id == photoId } ?: return Result.failure()

        // Photos enqueue only after the report uploads, so the remote id should
        // exist; if not yet, retry rather than orphan the photo on the server.
        val remoteReportId = repository.findReport(localReportId)?.remoteId
            ?: return Result.retry()

        // Already uploaded — idempotent no-op.
        if (photo.status == PhotoSyncStatus.UPLOADED) return Result.success()

        val file = File(photo.localPath)
        if (!file.exists()) {
            repository.markPhotoFailed(photoId, "Local file missing: ${photo.localPath}")
            return Result.failure()
        }

        repository.markPhotoUploading(photoId)

        val mediaType = "image/jpeg".toMediaTypeOrNull()
        val part = MultipartBody.Part.createFormData(
            name = "photo",
            filename = file.name,
            body = file.asRequestBody(mediaType),
        )
        val reportIdBody = remoteReportId.toRequestBody("text/plain".toMediaTypeOrNull())

        return runCatching { apiService.uploadPhoto(part, reportIdBody) }
            .fold(
                onSuccess = { response ->
                    val body = response.body()
                    if (response.isSuccessful && body?.success == true && body.data != null) {
                        repository.markPhotoUploaded(photoId, body.data)
                        Result.success()
                    } else if (
                        response.code() in 400..499 &&
                        response.code() != 408 &&
                        response.code() != 429
                    ) {
                        repository.markPhotoFailed(
                            photoId,
                            "HTTP ${response.code()}: ${body?.error ?: response.message()}",
                        )
                        Result.failure()
                    } else {
                        Result.retry()
                    }
                },
                onFailure = { throwable ->
                    if (runAttemptCount >= MAX_RETRY_ATTEMPTS) {
                        repository.markPhotoFailed(photoId, throwable.message)
                        Result.failure()
                    } else {
                        Result.retry()
                    }
                },
            )
    }

    companion object {
        const val KEY_REPORT_ID = "report_id"
        const val KEY_PHOTO_ID = "photo_id"
        const val MAX_RETRY_ATTEMPTS = 5
    }
}
