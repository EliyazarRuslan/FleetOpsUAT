package com.goldbell.fleetops.push

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import androidx.core.app.NotificationCompat
import androidx.core.content.getSystemService

/**
 * Centralized creation and channel bootstrap for breakdown-assignment push
 * notifications.
 *
 * The notification channel (`breakdown_assignments`) must exist before any
 * FCM notification is posted — on Android 8.0+ a notification targeting a
 * missing channel is silently dropped by the system. [ensureChannel] is
 * idempotent and safe to call from [FleetOpsFcmService.onCreate] or any
 * other entry point.
 */
object NotificationHelper {

    /** Notification channel for newly-assigned breakdown cases. */
    const val CHANNEL_ID_BREAKDOWN = "breakdown_assignments"

    private const val CHANNEL_NAME_BREAKDOWN = "Breakdown Assignments"
    private const val CHANNEL_DESCRIPTION_BREAKDOWN =
        "Alerts technicians when a breakdown case is dispatched to them."

    /**
     * Create the breakdown-assignment notification channel if it does not
     * already exist. Safe to call repeatedly — the system ignores duplicate
     * creation for an existing channel id.
     */
    fun ensureChannel(context: Context) {
        val manager = context.getSystemService<NotificationManager>() ?: return

        // The system itself checks the SDK gate; NotificationChannel is
        // available from API 26 but harmless on lower APIs via the compat
        // layer. This app's minSdk is 21 so we gate explicitly.
        if (android.os.Build.VERSION.SDK_INT < android.os.Build.VERSION_CODES.O) return

        if (manager.getNotificationChannel(CHANNEL_ID_BREAKDOWN) != null) return

        val channel = NotificationChannel(
            CHANNEL_ID_BREAKDOWN,
            CHANNEL_NAME_BREAKDOWN,
            NotificationManager.IMPORTANCE_HIGH,
        ).apply {
            description = CHANNEL_DESCRIPTION_BREAKDOWN
            enableVibration(true)
            // sound = default is the out-of-the-box behaviour.
        }
        manager.createNotificationChannel(channel)
    }

    /**
     * Build a breakdown-case notification. The caller is responsible for
     * posting it via [androidx.core.app.NotificationManagerCompat] (or
     * [NotificationManager]).
     *
     * @param contentIntent PendingIntent fired when the user taps the
     *                      notification. Typically launches [com.goldbell.fleetops.MainActivity]
     *                      with the deep-link extra.
     */
    fun buildBreakdownNotification(
        context: Context,
        title: String,
        body: String,
        contentIntent: PendingIntent,
    ): Notification {
        ensureChannel(context)

        return NotificationCompat.Builder(context, CHANNEL_ID_BREAKDOWN)
            // Placeholder icon — replace once brand assets land in drawable/.
            .setSmallIcon(android.R.drawable.stat_sys_warning)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setAutoCancel(true)
            .setContentIntent(contentIntent)
            .setDefaults(NotificationCompat.DEFAULT_ALL)
            .build()
    }

    /**
     * Deterministic notification id derived from the breakdown case id so
     * repeat pushes for the same case update the existing notification
     * instead of stacking new ones.
     *
     * Falls back to a time-based id when [caseId] is null/blank — callers
     * relying on de-duplication must pass a stable case id.
     */
    fun notificationId(caseId: String?): Int {
        val trimmed = caseId?.trim().orEmpty()
        if (trimmed.isEmpty()) {
            // Low bits of wall clock — stable-enough within a single
            // session and avoids collisions with hashed case ids.
            return (System.currentTimeMillis() and 0x7FFFFFFF).toInt()
        }
        // Mask to positive int; Notification ids are signed 32-bit but
        // negative ids work in practice — stripping the sign keeps logs
        // easier to read.
        return trimmed.hashCode() and 0x7FFFFFFF
    }
}
