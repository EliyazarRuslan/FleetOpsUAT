package com.goldbell.fleetops.data.local

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey
import java.time.LocalDateTime
import java.util.UUID

/**
 * Lifecycle of a locally-captured photo attached to a breakdown report.
 *
 * - [PENDING]: photo is stored in the app cache and waiting for its
 *   parent report to be accepted by the backend.
 * - [UPLOADING]: [com.goldbell.fleetops.sync.PhotoUploadWorker] is
 *   actively streaming the file.
 * - [UPLOADED]: backend accepted the photo; [LocalPhoto.remoteUrl] holds
 *   the canonical URL/identifier.
 * - [FAILED]: worker exhausted its retries.
 */
enum class PhotoSyncStatus {
    PENDING,
    UPLOADING,
    UPLOADED,
    FAILED,
}

/**
 * A photo captured for a [LocalReport]. The file is copied into the app's
 * cache directory at save time and [localPath] is the absolute path to
 * that copy — uploads never reference the original MediaStore URI so the
 * worker is resilient to the user deleting the source image.
 *
 * [reportId] is a logical foreign key to [LocalReport.id]. It is intentionally
 * not declared with Room's `foreignKeys` to avoid cascading deletes from
 * wiping uploaded photos during local cleanup.
 */
@Entity(
    tableName = "local_photos",
    indices = [
        Index(value = ["reportId"]),
        Index(value = ["status"]),
    ],
)
data class LocalPhoto(
    @PrimaryKey
    @ColumnInfo(name = "id")
    val id: UUID,

    @ColumnInfo(name = "reportId")
    val reportId: UUID,

    @ColumnInfo(name = "localPath")
    val localPath: String,

    @ColumnInfo(name = "status")
    val status: PhotoSyncStatus,

    @ColumnInfo(name = "remoteUrl")
    val remoteUrl: String? = null,

    @ColumnInfo(name = "errorMessage")
    val errorMessage: String? = null,

    @ColumnInfo(name = "uploadedAt")
    val uploadedAt: LocalDateTime? = null,

    @ColumnInfo(name = "createdAt")
    val createdAt: LocalDateTime,
)
