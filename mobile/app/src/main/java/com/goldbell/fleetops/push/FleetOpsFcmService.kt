package com.goldbell.fleetops.push

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.core.app.NotificationManagerCompat
import com.goldbell.fleetops.MainActivity
import com.goldbell.fleetops.sync.SyncManager
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import dagger.hilt.android.AndroidEntryPoint
import javax.inject.Inject

/**
 * Firebase Cloud Messaging entry point.
 *
 * Two jobs:
 *   1. [onNewToken] — ship a fresh FCM token to the backend via
 *      [SyncManager.enqueueDeviceRegistration] so the server can target
 *      this device.
 *   2. [onMessageReceived] — convert an inbound FCM payload into a
 *      breakdown-assignment notification and hand it to the system
 *      notification manager.
 *
 * Services cannot receive constructor arguments from the Android
 * framework, so we use `@AndroidEntryPoint` + field injection. Hilt
 * performs the injection just before [onCreate] returns.
 */
@AndroidEntryPoint
class FleetOpsFcmService : FirebaseMessagingService() {

    @Inject
    lateinit var syncManager: SyncManager

    override fun onNewToken(token: String) {
        super.onNewToken(token)
        // Token rotation is silent — the backend is the source of truth
        // for which device owns which token. Queue immediately; the
        // worker tolerates "no active session" gracefully.
        syncManager.enqueueDeviceRegistration(token)
    }

    override fun onMessageReceived(remoteMessage: RemoteMessage) {
        super.onMessageReceived(remoteMessage)

        val payload = extractPayload(remoteMessage)
        val notification = NotificationHelper.buildBreakdownNotification(
            context = this,
            title = payload.title,
            body = payload.body,
            contentIntent = buildDeepLinkPendingIntent(this, payload.breakdownCaseId),
        )

        NotificationManagerCompat.from(this).notify(
            NotificationHelper.notificationId(payload.breakdownCaseId),
            notification,
        )
    }

    /**
     * Resolve the (title, body, caseId) tuple, preferring the `data`
     * block — that's what the backend controls — and falling back to the
     * `notification` block when the server sent a display-only payload.
     */
    private fun extractPayload(remoteMessage: RemoteMessage): BreakdownPushPayload {
        val data = remoteMessage.data
        val notification = remoteMessage.notification

        val dataTitle = data["title"]?.takeIf { it.isNotBlank() }
        val dataBody = data["body"]?.takeIf { it.isNotBlank() }
        val caseId = data["breakdownCaseId"]?.takeIf { it.isNotBlank() }

        val title = dataTitle
            ?: notification?.title?.takeIf { it.isNotBlank() }
            ?: DEFAULT_TITLE
        val body = dataBody
            ?: notification?.body?.takeIf { it.isNotBlank() }
            ?: DEFAULT_BODY

        return BreakdownPushPayload(
            type = data["type"],
            breakdownCaseId = caseId,
            title = title,
            body = body,
            urgency = data["urgency"],
        )
    }

    private data class BreakdownPushPayload(
        val type: String?,
        val breakdownCaseId: String?,
        val title: String,
        val body: String,
        val urgency: String?,
    )

    private companion object {
        const val DEFAULT_TITLE = "Breakdown assignment"
        const val DEFAULT_BODY = "Tap to review the details."
        const val EXTRA_DEEP_LINK = "deep_link"
        const val DEEP_LINK_SCHEME = "fleetops"
        const val DEEP_LINK_HOST_ASSIGNMENT = "assignment"

        fun buildDeepLinkPendingIntent(
            context: Context,
            caseId: String?,
        ): PendingIntent {
            val deepLink = if (caseId.isNullOrBlank()) {
                "$DEEP_LINK_SCHEME://$DEEP_LINK_HOST_ASSIGNMENT"
            } else {
                "$DEEP_LINK_SCHEME://$DEEP_LINK_HOST_ASSIGNMENT/$caseId"
            }

            val launchIntent = Intent(context, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
                data = Uri.parse(deepLink)
                putExtra(EXTRA_DEEP_LINK, deepLink)
            }

            // Use a request code derived from the deep link so concurrent
            // pushes for different cases don't overwrite each other's
            // PendingIntent extras.
            val requestCode = NotificationHelper.notificationId(caseId)
            return PendingIntent.getActivity(
                context,
                requestCode,
                launchIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
        }
    }
}
