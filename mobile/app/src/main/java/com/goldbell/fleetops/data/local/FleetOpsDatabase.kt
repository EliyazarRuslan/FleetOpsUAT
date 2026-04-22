package com.goldbell.fleetops.data.local

import androidx.room.Database
import androidx.room.RoomDatabase
import androidx.room.TypeConverters

/**
 * Room database for offline-first breakdown reports and their photos.
 *
 * Keep this DB tightly scoped to outbox/sync concerns — assignments and
 * other reference data should be refetched from the network rather than
 * cached here, so we never have to reason about stale-vs-local-pending
 * rows in the same table.
 */
@Database(
    entities = [
        LocalReport::class,
        LocalPhoto::class,
    ],
    version = 1,
    exportSchema = true,
)
@TypeConverters(Converters::class)
abstract class FleetOpsDatabase : RoomDatabase() {
    abstract fun reportDao(): ReportDao
    abstract fun photoDao(): PhotoDao

    companion object {
        const val DATABASE_NAME = "fleetops.db"
    }
}
