package com.goldbell.fleetops.data.local

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey
import java.time.LocalDateTime
import java.util.UUID

/**
 * Lifecycle of a locally-drafted breakdown report.
 *
 * - [DRAFT]: freshly saved from the form, not yet enqueued for sync.
 * - [QUEUED]: WorkManager has an enqueued [com.goldbell.fleetops.sync.ReportSubmitWorker].
 * - [UPLOADING]: worker is actively posting to the backend.
 * - [UPLOADED]: backend accepted the report; a remote id is available.
 * - [FAILED]: worker exhausted its retries; surfaced in the UI for manual retry.
 */
enum class ReportSyncStatus {
    DRAFT,
    QUEUED,
    UPLOADING,
    UPLOADED,
    FAILED,
}

/**
 * Write-ahead record for a breakdown report while it is being drafted
 * and synchronized to the backend.
 *
 * The full form payload is serialized to JSON in [payload] so the schema
 * stays stable even as the form agent adds/removes fields. A post-upload
 * [remoteId] is stored once the backend returns a canonical id.
 */
@Entity(
    tableName = "local_reports",
    indices = [
        Index(value = ["status"]),
        Index(value = ["assignmentId"]),
    ],
)
data class LocalReport(
    @PrimaryKey
    @ColumnInfo(name = "id")
    val id: UUID,

    @ColumnInfo(name = "assignmentId")
    val assignmentId: String,

    /** Full [com.goldbell.fleetops.data.network.BreakdownReportRequest] serialized as JSON. */
    @ColumnInfo(name = "payload")
    val payload: String,

    @ColumnInfo(name = "status")
    val status: ReportSyncStatus,

    @ColumnInfo(name = "remoteId")
    val remoteId: String? = null,

    @ColumnInfo(name = "errorMessage")
    val errorMessage: String? = null,

    @ColumnInfo(name = "createdAt")
    val createdAt: LocalDateTime,

    @ColumnInfo(name = "updatedAt")
    val updatedAt: LocalDateTime,
)
