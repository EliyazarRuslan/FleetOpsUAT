package com.goldbell.fleetops.di

import android.content.Context
import androidx.room.Room
import com.goldbell.fleetops.data.local.FleetOpsDatabase
import com.goldbell.fleetops.data.local.PhotoDao
import com.goldbell.fleetops.data.local.ReportDao
import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.android.qualifiers.ApplicationContext
import dagger.hilt.components.SingletonComponent
import javax.inject.Singleton

@Module
@InstallIn(SingletonComponent::class)
object DatabaseModule {

    @Provides
    @Singleton
    fun provideFleetOpsDatabase(
        @ApplicationContext context: Context,
    ): FleetOpsDatabase = Room.databaseBuilder(
        context,
        FleetOpsDatabase::class.java,
        FleetOpsDatabase.DATABASE_NAME,
    ).build()

    @Provides
    fun provideReportDao(database: FleetOpsDatabase): ReportDao = database.reportDao()

    @Provides
    fun providePhotoDao(database: FleetOpsDatabase): PhotoDao = database.photoDao()
}
