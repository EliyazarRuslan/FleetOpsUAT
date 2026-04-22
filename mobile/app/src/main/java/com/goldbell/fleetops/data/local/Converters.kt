package com.goldbell.fleetops.data.local

import androidx.room.TypeConverter
import java.time.LocalDateTime
import java.time.format.DateTimeFormatter
import java.util.UUID

/**
 * Room [TypeConverter]s for non-primitive types used in [LocalReport] and
 * [LocalPhoto]. All conversions are lossless and null-preserving.
 */
class Converters {

    // --- UUID ------------------------------------------------------------

    @TypeConverter
    fun uuidToString(value: UUID?): String? = value?.toString()

    @TypeConverter
    fun stringToUuid(value: String?): UUID? = value?.let(UUID::fromString)

    // --- LocalDateTime (ISO-8601) ----------------------------------------

    @TypeConverter
    fun localDateTimeToString(value: LocalDateTime?): String? =
        value?.format(DateTimeFormatter.ISO_LOCAL_DATE_TIME)

    @TypeConverter
    fun stringToLocalDateTime(value: String?): LocalDateTime? =
        value?.let { LocalDateTime.parse(it, DateTimeFormatter.ISO_LOCAL_DATE_TIME) }

    // --- ReportSyncStatus ------------------------------------------------

    @TypeConverter
    fun reportStatusToString(value: ReportSyncStatus?): String? = value?.name

    @TypeConverter
    fun stringToReportStatus(value: String?): ReportSyncStatus? =
        value?.let { ReportSyncStatus.valueOf(it) }

    // --- PhotoSyncStatus -------------------------------------------------

    @TypeConverter
    fun photoStatusToString(value: PhotoSyncStatus?): String? = value?.name

    @TypeConverter
    fun stringToPhotoStatus(value: String?): PhotoSyncStatus? =
        value?.let { PhotoSyncStatus.valueOf(it) }
}
