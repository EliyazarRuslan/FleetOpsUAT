package com.goldbell.fleetops.sync

import android.content.Context
import androidx.hilt.work.HiltWorker
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import com.goldbell.fleetops.data.local.LocalReportRepository
import com.goldbell.fleetops.data.local.ReportSyncStatus
import com.goldbell.fleetops.data.network.ApiClient
import com.goldbell.fleetops.data.network.ApiService
import com.goldbell.fleetops.data.network.BreakdownReportRequest
import dagger.assisted.Assisted
import dagger.assisted.AssistedInject
import kotlinx.serialization.json.Json
import java.util.UUID
import javax.inject.Inject

/**
 * Submits a single [com.goldbell.fleetops.data.local.LocalReport] to the
 * backend. On success it fans out a
 * [com.goldbell.fleetops.sync.PhotoUploadWorker] per attached photo via
 * [SyncManager].
 *
 * The worker is deliberately narrow: it does not resolve auth state —
 * that is [com.goldbell.fleetops.data.network.AuthInterceptor]'s job —
 * and it leaves connectivity to the [NetworkType.CONNECTED] constraint.
 */
@HiltWorker
class ReportSubmitWorker @AssistedInject constructor(
    @Assisted context: Context,
    @Assisted params: WorkerParameters,
    private val apiService: ApiService,
    private val repository: LocalReportRepository,
    private val syncManager: SyncManager,
) : CoroutineWorker(context, params) {

    private val json: Json = ApiClient.json

    override suspend fun doWork(): Result {
        val localIdRaw = inputData.getString(KEY_LOCAL_REPORT_ID) ?: return Result.failure()
        val localId = runCatching { UUID.fromString(localIdRaw) }.getOrNull()
            ?: return Result.failure()

        val report = repository.findReport(localId) ?: return Result.failure()

        // Idempotent re-run: nothing to do if we already have a remote id.
        if (report.status == ReportSyncStatus.UPLOADED && report.remoteId != null) {
            enqueuePhotos(localId)
            return Result.success()
        }

        val request = runCatching {
            json.decodeFromString<BreakdownReportRequest>(report.payload)
        }.getOrElse { throwable ->
            repository.markReportFailed(localId, "Malformed payload: ${throwable.message}")
            return Result.failure()
        }

        repository.markReportUploading(localId)

        return runCatching { apiService.submitReport(request.assignmentId, request) }
            .fold(
                onSuccess = { response ->
                    val body = response.body()
                    if (response.isSuccessful && body?.success == true && body.data != null) {
                        repository.markReportUploaded(localId, body.data.id)
                        enqueuePhotos(localId)
                        Result.success()
                    } else if (
                        response.code() in 400..499 &&
                        response.code() != 408 &&
                        response.code() != 429
                    ) {
                        repository.markReportFailed(
                            localId,
                            "HTTP ${response.code()}: ${body?.error ?: response.message()}",
                        )
                        Result.failure()
                    } else {
                        Result.retry()
                    }
                },
                onFailure = { throwable ->
                    if (runAttemptCount >= MAX_RETRY_ATTEMPTS) {
                        repository.markReportFailed(localId, throwable.message)
                        Result.failure()
                    } else {
                        Result.retry()
                    }
                },
            )
    }

    private suspend fun enqueuePhotos(localReportId: UUID) {
        val photos = repository.photosForReport(localReportId)
        photos.forEach { photo ->
            syncManager.enqueuePhoto(
                localReportId = localReportId,
                localPhotoId = photo.id,
            )
        }
    }

    companion object {
        const val KEY_LOCAL_REPORT_ID = "local_report_id"
        const val MAX_RETRY_ATTEMPTS = 5
    }
}
