package com.goldbell.fleetops.data.local

import android.content.Context
import android.net.Uri
import com.goldbell.fleetops.data.network.ApiClient
import com.goldbell.fleetops.data.network.BreakdownReportRequest
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.withContext
import kotlinx.serialization.encodeToString
import java.io.File
import java.io.FileOutputStream
import java.time.LocalDateTime
import java.util.UUID
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Persistence facade over [ReportDao] and [PhotoDao].
 *
 * Responsibilities:
 *  - Serialize the form payload to JSON (schema-flexible storage).
 *  - Copy photo URIs into an app-owned cache directory so the sync
 *    workers are not coupled to MediaStore lifecycle.
 *  - Expose reactive [Flow]s for any observer (e.g. an offline outbox UI).
 */
@Singleton
class LocalReportRepository @Inject constructor(
    @ApplicationContext private val context: Context,
    private val reportDao: ReportDao,
    private val photoDao: PhotoDao,
) {

    val pendingReports: Flow<List<LocalReport>> = reportDao.observeByStatuses(
        listOf(
            ReportSyncStatus.DRAFT,
            ReportSyncStatus.QUEUED,
            ReportSyncStatus.UPLOADING,
            ReportSyncStatus.FAILED,
        ),
    )

    val allReports: Flow<List<LocalReport>> = reportDao.observeAll()

    /**
     * Persist [request] and copy each URI in [photoUris] into the app's
     * cache. Returns the newly-minted local report id so callers can hand
     * it to [com.goldbell.fleetops.sync.SyncManager.enqueueReport].
     */
    suspend fun saveReport(
        request: BreakdownReportRequest,
        photoUris: List<Uri>,
    ): UUID = withContext(Dispatchers.IO) {
        val now = LocalDateTime.now()
        val reportId = UUID.randomUUID()

        val payload = ApiClient.json.encodeToString(request)

        val report = LocalReport(
            id = reportId,
            assignmentId = request.assignmentId,
            payload = payload,
            status = ReportSyncStatus.DRAFT,
            createdAt = now,
            updatedAt = now,
        )
        reportDao.insert(report)

        if (photoUris.isNotEmpty()) {
            val photos = photoUris.map { uri ->
                val photoId = UUID.randomUUID()
                val cachedPath = copyUriToCache(uri, reportId, photoId)
                LocalPhoto(
                    id = photoId,
                    reportId = reportId,
                    localPath = cachedPath,
                    status = PhotoSyncStatus.PENDING,
                    createdAt = now,
                )
            }
            photoDao.insertAll(photos)
        }

        reportId
    }

    suspend fun findReport(id: UUID): LocalReport? = reportDao.findById(id)

    suspend fun photosForReport(localReportId: UUID): List<LocalPhoto> =
        photoDao.findByReport(localReportId)

    fun observePhotosForReport(localReportId: UUID): Flow<List<LocalPhoto>> =
        photoDao.observeByReport(localReportId)

    suspend fun markReportQueued(localId: UUID) {
        reportDao.updateStatus(
            id = localId,
            status = ReportSyncStatus.QUEUED,
            errorMessage = null,
            updatedAt = LocalDateTime.now(),
        )
    }

    suspend fun markReportUploading(localId: UUID) {
        reportDao.updateStatus(
            id = localId,
            status = ReportSyncStatus.UPLOADING,
            errorMessage = null,
            updatedAt = LocalDateTime.now(),
        )
    }

    suspend fun markReportUploaded(localId: UUID, remoteId: String) {
        reportDao.markUploaded(
            id = localId,
            status = ReportSyncStatus.UPLOADED,
            remoteId = remoteId,
            updatedAt = LocalDateTime.now(),
        )
    }

    suspend fun markReportFailed(localId: UUID, errorMessage: String?) {
        reportDao.updateStatus(
            id = localId,
            status = ReportSyncStatus.FAILED,
            errorMessage = errorMessage,
            updatedAt = LocalDateTime.now(),
        )
    }

    suspend fun markPhotoUploading(photoId: UUID) {
        photoDao.updateStatus(
            id = photoId,
            status = PhotoSyncStatus.UPLOADING,
            errorMessage = null,
        )
    }

    suspend fun markPhotoUploaded(photoId: UUID, remoteUrl: String) {
        photoDao.markUploaded(
            id = photoId,
            status = PhotoSyncStatus.UPLOADED,
            remoteUrl = remoteUrl,
            uploadedAt = LocalDateTime.now(),
        )
    }

    suspend fun markPhotoFailed(photoId: UUID, errorMessage: String?) {
        photoDao.updateStatus(
            id = photoId,
            status = PhotoSyncStatus.FAILED,
            errorMessage = errorMessage,
        )
    }

    // --- file helpers ---------------------------------------------------

    private fun copyUriToCache(uri: Uri, reportId: UUID, photoId: UUID): String {
        val dir = File(context.cacheDir, "report_photos/$reportId").apply { mkdirs() }
        val destination = File(dir, "$photoId.jpg")

        context.contentResolver.openInputStream(uri).use { input ->
            requireNotNull(input) { "Unable to open input stream for $uri" }
            FileOutputStream(destination).use { output ->
                input.copyTo(output)
            }
        }

        return destination.absolutePath
    }
}
