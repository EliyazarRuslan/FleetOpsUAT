package com.goldbell.fleetops.data.local

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import kotlinx.coroutines.flow.Flow
import java.time.LocalDateTime
import java.util.UUID

/**
 * DAO for [LocalPhoto]. Supports bulk insert (photos are attached in
 * batches when a report is drafted) and per-row status transitions driven
 * by [com.goldbell.fleetops.sync.PhotoUploadWorker].
 */
@Dao
interface PhotoDao {

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insert(photo: LocalPhoto)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertAll(photos: List<LocalPhoto>)

    @Query(
        """
        UPDATE local_photos
           SET status = :status,
               errorMessage = :errorMessage
         WHERE id = :id
        """,
    )
    suspend fun updateStatus(
        id: UUID,
        status: PhotoSyncStatus,
        errorMessage: String?,
    )

    @Query(
        """
        UPDATE local_photos
           SET status = :status,
               remoteUrl = :remoteUrl,
               uploadedAt = :uploadedAt,
               errorMessage = NULL
         WHERE id = :id
        """,
    )
    suspend fun markUploaded(
        id: UUID,
        status: PhotoSyncStatus,
        remoteUrl: String,
        uploadedAt: LocalDateTime,
    )

    @Query("SELECT * FROM local_photos WHERE id = :id LIMIT 1")
    suspend fun findById(id: UUID): LocalPhoto?

    @Query("SELECT * FROM local_photos WHERE reportId = :reportId ORDER BY createdAt ASC")
    suspend fun findByReport(reportId: UUID): List<LocalPhoto>

    @Query("SELECT * FROM local_photos WHERE reportId = :reportId ORDER BY createdAt ASC")
    fun observeByReport(reportId: UUID): Flow<List<LocalPhoto>>

    @Query(
        """
        SELECT * FROM local_photos
         WHERE status IN (:statuses)
         ORDER BY createdAt ASC
        """,
    )
    fun observeByStatuses(statuses: List<PhotoSyncStatus>): Flow<List<LocalPhoto>>

    @Query("DELETE FROM local_photos WHERE id = :id")
    suspend fun deleteById(id: UUID)

    @Query("DELETE FROM local_photos WHERE reportId = :reportId")
    suspend fun deleteByReport(reportId: UUID)
}
