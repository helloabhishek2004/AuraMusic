package com.auramusic.core.playback

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.util.Log
import androidx.annotation.OptIn
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.DefaultMediaNotificationProvider
import androidx.media3.session.LibraryResult
import androidx.media3.session.MediaLibraryService
import androidx.media3.session.MediaSession
import androidx.media3.session.SessionCommand
import androidx.media3.session.SessionResult
import com.anonymous.AuraMusic.R
import com.auramusic.core.db.AuraDatabase
import com.auramusic.core.download.DownloadUtil
import com.google.common.collect.ImmutableList
import com.google.common.util.concurrent.ListenableFuture
import com.google.common.util.concurrent.SettableFuture
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

private const val TAG = "MediaSessionTrace"
const val PLAYBACK_NOTIFICATION_CHANNEL_ID = "auramusic_playback_channel"

private const val ROOT_ID = "aura_root"
private const val NODE_RECENT = "aura_recent"
private const val NODE_DOWNLOADS = "aura_downloads"
private const val NODE_PLAYLISTS = "aura_playlists"
private const val PREFIX_PLAYLIST = "aura_playlist:"

/**
 * AuraMediaSessionService — Media3 MediaLibraryService for AuraMusic.
 * Exposes ExoPlayer playback, media browsing, notification controls,
 * and playback resumption (`onPlaybackResumption`).
 */
class AuraMediaSessionService : MediaLibraryService() {

    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var mediaLibrarySession: MediaLibrarySession? = null

    private fun buildFolderItem(id: String, title: String): MediaItem {
        val meta = MediaMetadata.Builder()
            .setTitle(title)
            .setIsBrowsable(true)
            .setIsPlayable(false)
            .setMediaType(MediaMetadata.MEDIA_TYPE_FOLDER_MIXED)
            .build()
        return MediaItem.Builder()
            .setMediaId(id)
            .setMediaMetadata(meta)
            .build()
    }

    private fun buildPlayableMediaItem(track: TrackMetadata): MediaItem {
        val artUri = track.artworkUrl?.takeIf { it.isNotBlank() }?.let {
            try {
                Uri.parse(it)
            } catch (_: Exception) {
                null
            }
        }
        val meta = MediaMetadata.Builder()
            .setTitle(track.title)
            .setArtist(track.artist)
            .setAlbumTitle(track.album)
            .setArtworkUri(artUri)
            .setIsBrowsable(false)
            .setIsPlayable(true)
            .setMediaType(MediaMetadata.MEDIA_TYPE_MUSIC)
            .build()
        return MediaItem.Builder()
            .setMediaId(track.id)
            .setUri(Uri.parse("auramusic://track/${track.id}"))
            .setMediaMetadata(meta)
            .build()
    }

    private val libraryCallback = object : MediaLibrarySession.Callback {
        override fun onConnect(
            session: MediaSession,
            controller: MediaSession.ControllerInfo
        ): MediaSession.ConnectionResult {
            return AuraPlayer.getInstance(applicationContext)
                .createMediaSessionConnectResult(session, controller)
        }

        override fun onPostConnect(session: MediaSession, controller: MediaSession.ControllerInfo) {
            AuraPlayer.getInstance(applicationContext).handleMediaSessionPostConnect(session, controller)
        }

        override fun onCustomCommand(
            session: MediaSession,
            controller: MediaSession.ControllerInfo,
            customCommand: SessionCommand,
            args: Bundle
        ): ListenableFuture<SessionResult> {
            return AuraPlayer.getInstance(applicationContext)
                .handleMediaSessionCustomCommand(customCommand, controller)
        }

        override fun onGetLibraryRoot(
            session: MediaLibrarySession,
            browser: MediaSession.ControllerInfo,
            params: LibraryParams?
        ): ListenableFuture<LibraryResult<MediaItem>> {
            val rootItem = buildFolderItem(ROOT_ID, getString(R.string.app_name))
            return SettableFuture.create<LibraryResult<MediaItem>>().apply {
                set(LibraryResult.ofItem(rootItem, params))
            }
        }

        override fun onGetChildren(
            session: MediaLibrarySession,
            browser: MediaSession.ControllerInfo,
            parentId: String,
            page: Int,
            pageSize: Int,
            params: LibraryParams?
        ): ListenableFuture<LibraryResult<ImmutableList<MediaItem>>> {
            val future = SettableFuture.create<LibraryResult<ImmutableList<MediaItem>>>()
            serviceScope.launch {
                try {
                    val db = AuraDatabase.getInstance(applicationContext)
                    val items: List<MediaItem> = when {
                        parentId == ROOT_ID -> listOf(
                            buildFolderItem(NODE_RECENT, "Recently Played"),
                            buildFolderItem(NODE_DOWNLOADS, "Downloads"),
                            buildFolderItem(NODE_PLAYLISTS, "Playlists")
                        )
                        parentId == NODE_RECENT -> {
                            db.trackDao().getRecentlyPlayed(30).map { entity ->
                                buildPlayableMediaItem(
                                    TrackMetadata(
                                        id = entity.id,
                                        title = entity.title,
                                        artist = entity.artist,
                                        album = entity.album,
                                        duration = entity.duration,
                                        artworkUrl = entity.artworkUrl
                                    )
                                )
                            }
                        }
                        parentId == NODE_DOWNLOADS -> {
                            val downloadUtil = DownloadUtil.getInstance(applicationContext)
                            db.trackDao().getDownloadedTracks()
                                .filter { downloadUtil.isDownloadCompleteAndReadable(it.id) }
                                .map { entity ->
                                    buildPlayableMediaItem(
                                        TrackMetadata(
                                            id = entity.id,
                                            title = entity.title,
                                            artist = entity.artist,
                                            album = entity.album,
                                            duration = entity.duration,
                                            artworkUrl = entity.artworkUrl
                                        )
                                    )
                                }
                        }
                        parentId == NODE_PLAYLISTS -> {
                            db.playlistDao().getAllPlaylists().map { pl ->
                                buildFolderItem("$PREFIX_PLAYLIST${pl.id}", pl.title)
                            }
                        }
                        parentId.startsWith(PREFIX_PLAYLIST) -> {
                            val playlistId = parentId.removePrefix(PREFIX_PLAYLIST)
                            db.playlistDao().getPlaylistTracksWithDetails(playlistId)
                                .mapNotNull { it.track }
                                .map { entity ->
                                    buildPlayableMediaItem(
                                        TrackMetadata(
                                            id = entity.id,
                                            title = entity.title,
                                            artist = entity.artist,
                                            album = entity.album,
                                            duration = entity.duration,
                                            artworkUrl = entity.artworkUrl
                                        )
                                    )
                                }
                        }
                        else -> emptyList()
                    }
                    future.set(LibraryResult.ofItemList(ImmutableList.copyOf(items), params))
                } catch (e: Exception) {
                    Log.w(TAG, "[MediaLibrary] onGetChildren($parentId) failed: ${e.message}")
                    future.set(LibraryResult.ofError(LibraryResult.RESULT_ERROR_IO))
                }
            }
            return future
        }

        override fun onAddMediaItems(
            mediaSession: MediaSession,
            controller: MediaSession.ControllerInfo,
            mediaItems: MutableList<MediaItem>
        ): ListenableFuture<List<MediaItem>> {
            val future = SettableFuture.create<List<MediaItem>>()
            serviceScope.launch {
                try {
                    val player = AuraPlayer.getInstance(applicationContext)
                    val db = AuraDatabase.getInstance(applicationContext)
                    val resolvedTracks = mutableListOf<TrackMetadata>()

                    for (item in mediaItems) {
                        val id = item.mediaId
                        if (id.isBlank()) continue
                        val dbTrack = db.trackDao().getById(id)
                        if (dbTrack != null) {
                            resolvedTracks.add(
                                TrackMetadata(
                                    id = dbTrack.id,
                                    title = dbTrack.title,
                                    artist = dbTrack.artist,
                                    album = dbTrack.album,
                                    duration = dbTrack.duration,
                                    artworkUrl = dbTrack.artworkUrl
                                )
                            )
                        } else {
                            val meta = item.mediaMetadata
                            resolvedTracks.add(
                                TrackMetadata(
                                    id = id,
                                    title = meta.title?.toString() ?: id,
                                    artist = meta.artist?.toString() ?: "Unknown Artist",
                                    album = meta.albumTitle?.toString(),
                                    duration = 0,
                                    artworkUrl = meta.artworkUri?.toString()
                                )
                            )
                        }
                    }

                    if (resolvedTracks.isNotEmpty()) {
                        player.launchExternalQueue(resolvedTracks, 0)
                        future.set(resolvedTracks.map { buildPlayableMediaItem(it) })
                    } else {
                        future.set(mediaItems)
                    }
                } catch (e: Exception) {
                    Log.w(TAG, "[MediaLibrary] onAddMediaItems error: ${e.message}")
                    future.set(mediaItems)
                }
            }
            return future
        }

        override fun onPlaybackResumption(
            mediaSession: MediaSession,
            controller: MediaSession.ControllerInfo
        ): ListenableFuture<MediaSession.MediaItemsWithStartPosition> {
            val future = SettableFuture.create<MediaSession.MediaItemsWithStartPosition>()
            serviceScope.launch {
                try {
                    val db = AuraDatabase.getInstance(applicationContext)
                    val recentHistory = db.historyDao().getRecentWithTracks(10)
                    val tracks = recentHistory.mapNotNull { it.track }.distinctBy { it.id }
                        .ifEmpty { db.trackDao().getRecentlyPlayed(10) }
                        .map { entity ->
                            TrackMetadata(
                                id = entity.id,
                                title = entity.title,
                                artist = entity.artist,
                                album = entity.album,
                                duration = entity.duration,
                                artworkUrl = entity.artworkUrl
                            )
                        }
                    val player = AuraPlayer.getInstance(applicationContext)
                    if (tracks.isNotEmpty()) {
                        player.saveTracksMetadata(tracks)
                        player.setQueue(tracks.map { it.id })
                        val items = tracks.map { buildPlayableMediaItem(it) }
                        future.set(MediaSession.MediaItemsWithStartPosition(items, 0, 0L))
                    } else {
                        future.set(MediaSession.MediaItemsWithStartPosition(emptyList(), 0, 0L))
                    }
                } catch (e: Exception) {
                    Log.w(TAG, "[MediaLibrary] onPlaybackResumption error: ${e.message}")
                    future.setException(e)
                }
            }
            return future
        }
    }

    @OptIn(UnstableApi::class)
    override fun onCreate() {
        super.onCreate()
        Log.i(TAG, "[MediaSessionTrace] SERVICE_STARTED (MediaLibraryService)")
        createNotificationChannel()

        val notificationProvider = DefaultMediaNotificationProvider.Builder(this)
            .setChannelId(PLAYBACK_NOTIFICATION_CHANNEL_ID)
            .setChannelName(R.string.playback_channel_name)
            .build()
        notificationProvider.setSmallIcon(R.drawable.ic_notification)
        setMediaNotificationProvider(notificationProvider)

        val player = AuraPlayer.getInstance(applicationContext)
        try {
            mediaLibrarySession = player.getOrCreateMediaLibrarySession(this, libraryCallback).also(::addSession)
            Log.i(TAG, "[MediaSessionTrace] MediaLibrarySession registered")
        } catch (e: Exception) {
            Log.w(TAG, "[MediaSessionTrace] getOrCreateMediaLibrarySession error: ${e.message}")
        }
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaLibrarySession? {
        Log.i(TAG, "[MediaSessionTrace] onGetSession controller=${controllerInfo.packageName}")
        val session = mediaLibrarySession
            ?: AuraPlayer.getInstance(applicationContext)
                .getOrCreateMediaLibrarySession(this, libraryCallback)
                .also { mediaLibrarySession = it }
        return session
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        Log.i(TAG, "[MediaSessionTrace] onTaskRemoved")
        val player = AuraPlayer.getInstance(applicationContext)
        val isPlaying = player.getState().isPlaying
        if (!isPlaying) {
            Log.i(TAG, "[MediaSessionTrace] Playback stopped on task removed -> stopping service")
            stopSelf()
        }
    }

    override fun onDestroy() {
        Log.i(TAG, "[MediaSessionTrace] SERVICE_DESTROYED")
        mediaLibrarySession?.let { session ->
            removeSession(session)
            AuraPlayer.getInstance(applicationContext).releaseMediaLibrarySession(session)
        }
        mediaLibrarySession = null
        serviceScope.cancel()
        super.onDestroy()
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val name = getString(R.string.playback_channel_name)
            val descriptionText = getString(R.string.playback_channel_description)
            val importance = NotificationManager.IMPORTANCE_LOW
            val channel = NotificationChannel(PLAYBACK_NOTIFICATION_CHANNEL_ID, name, importance).apply {
                description = descriptionText
                setShowBadge(false)
                lockscreenVisibility = android.app.Notification.VISIBILITY_PUBLIC
            }
            val notificationManager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            notificationManager.createNotificationChannel(channel)
        }
    }
}
