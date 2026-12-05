package com.auramusic.core.download

import android.app.Notification
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.drawable.Icon
import androidx.annotation.OptIn
import androidx.media3.common.util.NotificationUtil
import androidx.media3.common.util.UnstableApi
import androidx.media3.common.util.Util
import androidx.media3.exoplayer.offline.Download
import androidx.media3.exoplayer.offline.DownloadManager
import androidx.media3.exoplayer.offline.DownloadNotificationHelper
import androidx.media3.exoplayer.offline.DownloadService
import androidx.media3.exoplayer.scheduler.PlatformScheduler
import androidx.media3.exoplayer.scheduler.Requirements
import androidx.media3.exoplayer.scheduler.Scheduler
import com.anonymous.AuraMusic.R

@OptIn(UnstableApi::class)
class AuraDownloadService : DownloadService(
    NOTIFICATION_ID,
    DEFAULT_FOREGROUND_NOTIFICATION_UPDATE_INTERVAL,
    CHANNEL_ID,
    R.string.download_channel_name,
    0
) {
    override fun onCreate() {
        super.onCreate()
        NotificationUtil.createNotificationChannel(
            this,
            CHANNEL_ID,
            R.string.download_channel_name,
            R.string.download_channel_description,
            NotificationUtil.IMPORTANCE_LOW
        )
    }

    override fun getDownloadManager(): DownloadManager {
        return DownloadUtil.getInstance(this).downloadManager
    }

    override fun getScheduler(): Scheduler? {
        return try {
            PlatformScheduler(this, JOB_ID)
        } catch (e: Exception) {
            null
        }
    }

    private fun extractTrackTitleAndArtist(download: Download): Pair<String, String?> {
        var trackName = getString(R.string.downloading)
        var artistName: String? = null
        if (download.request.data.isNotEmpty()) {
            val rawStr = Util.fromUtf8Bytes(download.request.data)
            try {
                if (rawStr.startsWith("{")) {
                    val obj = org.json.JSONObject(rawStr)
                    trackName = obj.optString("title", getString(R.string.downloading))
                    val a = obj.optString("artist", "")
                    if (a.isNotEmpty() && a != "Unknown Artist") {
                        artistName = a
                    }
                } else {
                    trackName = rawStr
                }
            } catch (_: Exception) {
                trackName = rawStr
            }
        }
        return trackName to artistName
    }

    private fun computePercentInt(download: Download): Int {
        return if (download.percentDownloaded != androidx.media3.common.C.PERCENTAGE_UNSET.toFloat()) {
            download.percentDownloaded.toInt().coerceIn(0, 100)
        } else if (download.contentLength > 0) {
            ((download.bytesDownloaded * 100) / download.contentLength).toInt().coerceIn(0, 100)
        } else {
            0
        }
    }

    override fun getForegroundNotification(
        downloads: MutableList<Download>,
        notMetRequirements: Int
    ): Notification {
        val downloadUtil = DownloadUtil.getInstance(this)
        val contentIntent = PendingIntent.getActivity(
            this,
            0,
            Intent(this, com.anonymous.AuraMusic.MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val downloadingList = downloads.filter { it.state == Download.STATE_DOWNLOADING }
        val queuedList = downloads.filter { it.state == Download.STATE_QUEUED || it.state == Download.STATE_RESTARTING }
        val pausedList = downloads.filter { it.state == Download.STATE_STOPPED }

        val title: String
        val contentText: String?
        if (downloadingList.isEmpty() && (notMetRequirements and Requirements.NETWORK_UNMETERED) != 0) {
            val waitingCount = queuedList.size.coerceAtLeast(downloads.size)
            title = "Waiting for Wi-Fi"
            contentText = "$waitingCount track${if (waitingCount == 1) "" else "s"} queued"
        } else if (downloadingList.isEmpty() && (notMetRequirements and Requirements.NETWORK) != 0) {
            val waitingCount = queuedList.size.coerceAtLeast(downloads.size)
            title = "Waiting for network"
            contentText = "$waitingCount track${if (waitingCount == 1) "" else "s"} queued"
        } else if (downloadingList.size == 1) {
            val active = downloadingList[0]
            val (trackName, artistName) = extractTrackTitleAndArtist(active)
            val percent = computePercentInt(active)
            title = if (percent > 0) "$trackName • $percent%" else trackName
            contentText = if (queuedList.isNotEmpty()) {
                "${queuedList.size} more queued"
            } else {
                artistName
            }
        } else if (downloadingList.size > 1) {
            val avgPercent = downloadingList.map { computePercentInt(it) }.average().toInt().coerceIn(0, 100)
            title = if (avgPercent > 0) {
                "Downloading ${downloadingList.size} tracks • $avgPercent%"
            } else {
                "Downloading ${downloadingList.size} tracks"
            }
            contentText = if (queuedList.isNotEmpty()) "${queuedList.size} more queued" else null
        } else if (queuedList.isNotEmpty()) {
            title = "Preparing ${queuedList.size} track${if (queuedList.size == 1) "" else "s"}"
            contentText = null
        } else if (pausedList.isNotEmpty()) {
            title = "Downloads paused"
            contentText = "${pausedList.size} track${if (pausedList.size == 1) "" else "s"} paused"
        } else {
            title = getString(R.string.downloading)
            contentText = null
        }

        val progressNotification = downloadUtil.downloadNotificationHelper.buildProgressNotification(
            this,
            R.drawable.ic_notification,
            contentIntent,
            contentText,
            downloads,
            notMetRequirements
        )

        val cancelAction = Notification.Action.Builder(
            Icon.createWithResource(this, android.R.drawable.ic_menu_close_clear_cancel),
            getString(android.R.string.cancel),
            PendingIntent.getService(
                this,
                0,
                Intent(this, AuraDownloadService::class.java).setAction(ACTION_CANCEL_ALL),
                PendingIntent.FLAG_IMMUTABLE
            )
        ).build()

        return Notification.Builder.recoverBuilder(this, progressNotification)
            .setContentTitle(title)
            .apply {
                if (contentText != null) {
                    setContentText(contentText)
                }
            }
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setActions(cancelAction)
            .build()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_CANCEL_ALL) {
            val dm = downloadManager
            val idsToRemove = mutableListOf<String>()
            dm.currentDownloads.forEach { idsToRemove.add(it.request.id) }
            idsToRemove.forEach { id -> dm.removeDownload(id) }
        }
        return super.onStartCommand(intent, flags, startId)
    }

    companion object {
        const val CHANNEL_ID = "aura_downloads"
        const val NOTIFICATION_ID = 2001
        const val JOB_ID = 2001
        const val ACTION_CANCEL_ALL = "com.auramusic.core.download.CANCEL_ALL"
    }
}
