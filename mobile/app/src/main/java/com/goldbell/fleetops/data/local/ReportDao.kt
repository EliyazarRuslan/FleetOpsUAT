package com.goldbell.fleetops.data.local

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.Update
import kotlinx.coroutines.flow.Flow
import java.time.LocalDateTime
import java.util.UUID

/**
 * DAO for [LocalReport]. Writes are suspending; reactive reads are
 * exposed as [Flow]s so the UI can observe sync status changes without
 * polling.
 */
@Dao
interface ReportDao {

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insert(report: LocalReport)

    @Update
    suspend fun update(report: LocalReport)

    @Query(
        """
        UPDATE local_reports
           SET status = :status,
               errorMessage = :errorMessage,
               updatedAt = :updatedAt
         WHERE id = :id
        """,
    )
    suspend fun updateStatus(
        id: UUID,
        status: ReportSyncStatus,
        errorMessage: String?,
        updatedAt: LocalDateTime,
    )

    @Query(
        """
        UPDATE local_reports
           SET status = :status,
               remoteId = :remoteId,
               errorMessage = NULL,
               updatedAt = :updatedAt
         WHERE id = :id
        """,
    )
    suspend fun markUploaded(
        id: UUID,
        status: ReportSyncStatus,
        remoteId: String,
        updatedAt: LocalDateTime,
    )

    @Query("SELECT * FROM local_reports WHERE id = :id LIMIT 1")
    suspend fun findById(id: UUID): LocalReport?

    @Query(
        """
        SELECT * FROM local_reports
         WHERE status IN (:statuses)
         ORDER BY createdAt ASC
        """,
    )
    fun observeByStatuses(statuses: List<ReportSyncStatus>): Flow<List<LocalReport>>

    @Query("SELECT * FROM local_reports ORDER BY createdAt DESC")
    fun observeAll(): Flow<List<LocalReport>>

    @Query("DELETE FROM local_reports WHERE id = :id")
    suspend fun deleteById(id: UUID)
}
