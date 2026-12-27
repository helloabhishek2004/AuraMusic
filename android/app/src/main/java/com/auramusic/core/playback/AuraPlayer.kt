package com.auramusic.core.playback

import android.app.admin.DevicePolicyManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.media.audiofx.AudioEffect
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.ForwardingPlayer
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.session.MediaSession
import androidx.media3.session.CommandButton
import androidx.media3.session.SessionCommand
import androidx.media3.session.SessionResult
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import com.auramusic.core.stream.UnifiedStreamResolver
import com.auramusic.core.db.TrackEntity
import com.auramusic.core.power.AppVisibility
import com.anonymous.AuraMusic.R
import kotlinx.coroutines.*
import okhttp3.Dns
import java.net.Inet4Address
import java.net.InetAddress
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CopyOnWriteArraySet

private const val TAG = "NativeCore"
private const val SESSION_TAG = "MediaSessionTrace"
private const val STREAM_RANGE_CHUNK_SIZE = 1_048_576L // 1 MB chunk bounding for Googlevideo CDN

typealias PlaybackStateListener = (AuraPlaybackState) -> Unit
typealias PlaybackEventListener = (PlaybackEvent, String?) -> Unit
typealias LikeToggleListener = (String, Boolean) -> Unit
typealias SleepTimerListener = (AuraSleepTimerState) -> Unit

data class AuraSleepTimerState(
    val active: Boolean = false,
    val mode: String = "off", // "off", "duration", "end_of_track"
    val durationMs: Long = 0L,
    val remainingMs: Long = 0L,
    val endAtEpochMs: Long = 0L,
    val reason: String = "none",
    val turnOffScreen: Boolean = true,
    val screenOffPermissionGranted: Boolean = false
)

data class TrackMetadata(
    val id: String,
    val title: String,
    val artist: String,
    val album: String?,
    val duration: Int,
    val artworkUrl: String?,
    val loudnessDb: Double? = null
)

/**
 * Production Media3-based player.
 * Resolves streams internally via UnifiedStreamResolver (InnerTube unthrottled -> ANDROID_VR fallback).
 * Operates independently of React Native UI lifecycle.
 * Exposes a MediaSession for Android system media controls, lock screen, and Bluetooth.
 */
class AuraPlayer(
    private val context: Context,
    private val streamResolver: UnifiedStreamResolver
) {
    companion object {
        const val CUSTOM_COMMAND_TOGGLE_LIKE = "com.auramusic.ACTION_TOGGLE_LIKE"

        @Volatile
        private var mediaCache: androidx.media3.datasource.cache.SimpleCache? = null

        @Volatile
        private var instance: AuraPlayer? = null

        @Volatile
        private var configuredCacheLimitBytes: Long = 512 * 1024 * 1024L

        @Synchronized
        fun getMediaCache(context: Context): androidx.media3.datasource.cache.SimpleCache {
            return mediaCache ?: run {
                val prefs = context.getSharedPreferences("aura_player_prefs", Context.MODE_PRIVATE)
                val savedLimit = prefs.getLong("cache_limit_bytes", configuredCacheLimitBytes)
                val cacheDir = java.io.File(context.cacheDir, "aura_media_cache")
                val evictor = if (savedLimit > 0) {
                    androidx.media3.datasource.cache.LeastRecentlyUsedCacheEvictor(savedLimit)
                } else {
                    androidx.media3.datasource.cache.NoOpCacheEvictor()
                }
                val databaseProvider = androidx.media3.database.StandaloneDatabaseProvider(context)
                androidx.media3.datasource.cache.SimpleCache(cacheDir, evictor, databaseProvider).also {
                    mediaCache = it
                }
            }
        }

        @Synchronized
        fun setCacheLimit(context: Context, bytes: Long) {
            configuredCacheLimitBytes = bytes
            val prefs = context.getSharedPreferences("aura_player_prefs", Context.MODE_PRIVATE)
            prefs.edit().putLong("cache_limit_bytes", bytes).apply()
        }

        @Synchronized
        fun clearMediaCache(context: Context): Long {
            var bytesDeleted = 0L
            try {
                val cache = mediaCache
                if (cache != null) {
                    bytesDeleted = cache.cacheSpace
                    val keys = cache.keys.toList()
                    for (key in keys) {
                        try {
                            cache.removeResource(key)
                        } catch (_: Exception) {}
                    }
                } else {
                    val cacheDir = java.io.File(context.cacheDir, "aura_media_cache")
                    if (cacheDir.exists()) {
                        bytesDeleted = cacheDir.walkTopDown().filter { it.isFile }.map { it.length() }.sum()
                        cacheDir.listFiles()?.forEach { file ->
                            if (file.name != "exoplayer_internal.db" && !file.name.startsWith("exoplayer_internal.db")) {
                                file.deleteRecursively()
                            }
                        }
                    }
                }
                com.auramusic.core.download.DownloadUtil.getInstance(context).clearAllPlayerCacheMeta()
            } catch (e: Exception) {
                Log.e("AuraPlayer", "Error clearing media cache: ${e.message}")
            }
            return bytesDeleted
        }

        fun getInstance(context: Context, streamResolver: UnifiedStreamResolver? = null): AuraPlayer {
            return instance ?: synchronized(this) {
                instance ?: run {
                    val appContext = context.applicationContext
                    val resolver = streamResolver ?: UnifiedStreamResolver.getInstance(appContext)
                    AuraPlayer(appContext, resolver).also {
                        instance = it
                    }
                }
            }
        }
    }

    private var exoPlayer: ExoPlayer? = null
    private var mediaSession: MediaSession? = null
    private val stateListeners = CopyOnWriteArrayList<PlaybackStateListener>()
    private val eventListeners = CopyOnWriteArrayList<PlaybackEventListener>()
    private val likedTrackIds = ConcurrentHashMap.newKeySet<String>()
    private val likeToggleListeners = CopyOnWriteArrayList<LikeToggleListener>()
    private val sleepTimerListeners = CopyOnWriteArrayList<SleepTimerListener>()
    private val scope = CoroutineScope(Dispatchers.Main + SupervisorJob())
    private val mainHandler = Handler(Looper.getMainLooper())
    private val sleepPrefs by lazy {
        context.getSharedPreferences("aura_sleep_timer", Context.MODE_PRIVATE)
    }

    // Sleep timer state (owned natively so lock-screen / sleeping JS never misses expiry)
    @Volatile
    private var sleepMode: String = "off" // "off", "duration", "end_of_track"
    private var sleepDurationMs: Long = 0L
    private var sleepEndElapsedMs: Long = 0L
    private var sleepEndEpochMs: Long = 0L
    @Volatile
    private var sleepFadeMultiplier: Float = 1.0f
    private var sleepTurnOffScreen: Boolean = true
    private var sleepFadeJob: Job? = null
    private var sleepFadeStartRunnable: Runnable? = null
    private var sleepExpiryRunnable: Runnable? = null
    private val SLEEP_FADE_MS = 1500L

    init {
        sleepTurnOffScreen = try {
            sleepPrefs.getBoolean("turn_off_screen", true)
        } catch (_: Exception) {
            true
        }
        mainHandler.post {
            restoreSleepTimerFromPrefs()
        }
    }

    // Queue management
    private val queue = mutableListOf<String>() // videoIds
    private var currentIndex = -1
    private var repeatMode: String = "off" // "off", "queue", "track"

    // Metadata cache for system notification & lock screen
    private val metadataCache = ConcurrentHashMap<String, TrackMetadata>()
    private val localUriCache = ConcurrentHashMap<String, String>()

    private var currentState = AuraPlaybackState()
    private var progressJob: Job? = null

    private var retryCount = 0
    private val MAX_RETRIES = 2

    // Forensic: prevent duplicate PLAY_STARTED for the same playback session
    private var playStartedEmittedForTrack: String? = null
    // Proactive replenishment: debounce QUEUE_NEARING_END per track session
    private var queueNearingEndEmittedForTrack: String? = null
    // Forensic: timestamp of playTrackInternal call for elapsed measurement
    private var trackLoadStartTime: Long = 0L

    // P0: Rapid-skip cancellation & monotonic resolution ID
    @Volatile
    private var currentResolutionJob: Job? = null
    @Volatile
    private var aotJob: Job? = null
    @Volatile
    private var resolutionRequestId: Long = 0L

    private var currentStreamingQuality: String = "high"
    private var streamingQualityWifi: String = "high"
    private var streamingQualityCellular: String = "normal"

    // --- Audio Intelligence: Loudness Normalization ---
    @Volatile
    private var isNormalizationEnabled: Boolean = true
    @Volatile
    private var userMasterVolume: Float = 1.0f
    @Volatile
    private var currentTrackLoudnessDb: Double? = null

    // Audio Session tracking for system/OEM DSP (Dolby, Dirac, etc.)
    private var currentAudioSessionId: Int = 0

    fun isWifiConnected(): Boolean {
        return try {
            val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
            val network = cm?.activeNetwork ?: return false
            val caps = cm.getNetworkCapabilities(network) ?: return false
            caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) ||
                caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)
        } catch (e: Exception) {
            Log.w(TAG, "[QualityTrace] Failed to check wifi connectivity: ${e.message}")
            false
        }
    }

    fun isNetworkConnected(): Boolean {
        return try {
            val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
            val network = cm?.activeNetwork ?: return false
            val caps = cm.getNetworkCapabilities(network) ?: return false
            caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
        } catch (_: Exception) {
            false
        }
    }

    fun getEffectiveStreamingQuality(): String {
        val isWifi = isWifiConnected()
        val configured = if (isWifi) streamingQualityWifi else streamingQualityCellular
        val effective = if (configured.isNotBlank()) configured else currentStreamingQuality
        Log.i(TAG, "[QualityTrace] Evaluated streaming quality: effective=$effective (isWifi=$isWifi, wifiCfg=$streamingQualityWifi, cellularCfg=$streamingQualityCellular)")
        return effective
    }

    fun setStreamingQuality(quality: String) {
        currentStreamingQuality = quality
        streamingQualityWifi = quality
        streamingQualityCellular = quality
        Log.i(TAG, "[QualityTrace] Streaming quality updated to $quality")
        pruneAndRescheduleAot()
    }

    fun setStreamingQualityConfig(wifiQuality: String, cellularQuality: String) {
        streamingQualityWifi = wifiQuality
        streamingQualityCellular = cellularQuality
        val isWifi = isWifiConnected()
        currentStreamingQuality = if (isWifi) wifiQuality else cellularQuality
        Log.i(TAG, "[QualityTrace] Streaming quality config updated: wifi=$wifiQuality cellular=$cellularQuality (active=$currentStreamingQuality, isWifi=$isWifi)")
        pruneAndRescheduleAot()
    }

    private fun pruneAndRescheduleAot() {
        scope.launch(Dispatchers.Main) {
            val player = exoPlayer ?: return@launch
            val curTimelineIdx = player.currentMediaItemIndex
            if (curTimelineIdx >= 0 && player.mediaItemCount > curTimelineIdx + 1) {
                Log.i(TAG, "[QualityTrace] Quality changed: pruning preloaded next item(s) from ExoPlayer timeline to re-resolve with new quality")
                player.removeMediaItems(curTimelineIdx + 1, player.mediaItemCount)
            }
            currentState.currentTrackId?.let { currentTrackId ->
                scheduleAotResolution(currentTrackId, resolutionRequestId)
            }
        }
    }

    fun getAudioSessionId(): Int {
        val id = exoPlayer?.audioSessionId ?: currentAudioSessionId
        return if (id > 0) id else currentAudioSessionId
    }

    fun getMediaSession(): MediaSession? {
        initialize()
        return mediaSession
    }

    fun saveTrackMetadata(id: String, title: String, artist: String, album: String?, duration: Int, artworkUrl: String?) {
        metadataCache[id] = TrackMetadata(id, title, artist, album, duration, artworkUrl)
        if (currentState.currentTrackId == id) {
            updateMediaMetadataForCurrentTrack()
        }
    }

    fun saveTracksMetadata(tracks: List<TrackMetadata>) {
        for (track in tracks) {
            metadataCache[track.id] = track
        }
        val currentId = currentState.currentTrackId
        if (currentId != null && metadataCache.containsKey(currentId)) {
            updateMediaMetadataForCurrentTrack()
        }
    }

    private fun isValidArtworkUri(url: String?): Boolean {
        if (url.isNullOrBlank()) return false
        val uri = try { Uri.parse(url) } catch (_: Exception) { return false }
        val scheme = uri.scheme?.lowercase() ?: return false
        return scheme == "http" || scheme == "https" || scheme == "file" || scheme == "content"
    }

    private fun updateMediaMetadataForCurrentTrack() {
        val trackId = currentState.currentTrackId ?: return

        // == FIX #2: MediaSession Fallback Hierarchy ==
        // NEVER return early just because metadataCache has no entry.
        // Missing cache entry must NOT leave MediaSession stuck on the previous track.
        //
        // Fallback priority:
        //   1. metadataCache (populated by JS via saveTrackMetadata / saveTracksMetadata)
        //   2. currentMediaItem.mediaMetadata (already set in playTrackInternal, contains
        //      Room or partial data at minimum)
        //   3. Minimal identity (trackId + "Unknown Artist") — always show correct track
        //      identity, never the wrong track.

        val cachedMeta = metadataCache[trackId]

        val title: String
        val artist: String
        val album: String?
        var artworkUri: Uri? = null

        // Check local artwork file first (works 100% offline)
        val localArtwork = com.auramusic.core.download.DownloadUtil.getInstance(context).getLocalArtworkFile(trackId)
        if (localArtwork != null) {
            artworkUri = Uri.fromFile(localArtwork)
        }

        if (cachedMeta != null) {
            // Level 1: in-memory metadata cache (populated by JS bridge)
            Log.i(SESSION_TAG, "[METADATA_CACHE_HIT] trackId=$trackId title=${cachedMeta.title}")
            title = cachedMeta.title
            artist = cachedMeta.artist
            album = cachedMeta.album
            if (artworkUri == null && isValidArtworkUri(cachedMeta.artworkUrl)) {
                artworkUri = Uri.parse(cachedMeta.artworkUrl)
            }
        } else {
            // Level 1.5: Room Database check (works on cold-start offline)
            val roomEntity = try {
                runBlocking(Dispatchers.IO) {
                    com.auramusic.core.db.AuraDatabase.getInstance(context).trackDao().getById(trackId)
                }
            } catch (_: Exception) { null }

            if (roomEntity != null) {
                Log.i(SESSION_TAG, "[METADATA_FALLBACK] Level 1.5 Room DB trackId=$trackId title=${roomEntity.title}")
                title = roomEntity.title
                artist = if (roomEntity.artist.isNotBlank()) roomEntity.artist else "Unknown Artist"
                album = roomEntity.album
                if (artworkUri == null && isValidArtworkUri(roomEntity.artworkUrl)) {
                    artworkUri = Uri.parse(roomEntity.artworkUrl)
                }
            } else {
                // Level 2: MediaItem.mediaMetadata set during playTrackInternal
                val itemMeta = exoPlayer?.currentMediaItem?.mediaMetadata
                val itemTitle = itemMeta?.title?.toString()
                val itemArtist = itemMeta?.artist?.toString()
                val itemArtUri = itemMeta?.artworkUri

                if (!itemTitle.isNullOrBlank() && itemTitle != trackId) {
                    Log.i(SESSION_TAG, "[METADATA_FALLBACK] Level2 currentMediaItem.mediaMetadata trackId=$trackId title=$itemTitle")
                    title = itemTitle
                    artist = if (!itemArtist.isNullOrBlank()) itemArtist else "Unknown Artist"
                    album = itemMeta?.albumTitle?.toString()
                    if (artworkUri == null && isValidArtworkUri(itemArtUri?.toString())) {
                        artworkUri = itemArtUri
                    }
                } else {
                    // Level 3: Minimal identity — correct track, partial metadata
                    Log.w(SESSION_TAG, "[METADATA_FALLBACK] Level3 minimal-identity trackId=$trackId (cache miss, no MediaItem meta)")
                    title = trackId
                    artist = "Unknown Artist"
                    album = null
                }
            }
        }

        val mediaMetadata = MediaMetadata.Builder()
            .setTitle(title)
            .setArtist(artist)
            .setAlbumTitle(album)
            .setArtworkUri(artworkUri)
            .setIsPlayable(true)
            .setMediaType(MediaMetadata.MEDIA_TYPE_MUSIC)
            .build()
        exoPlayer?.playlistMetadata = mediaMetadata
        Log.i(SESSION_TAG, "[MEDIASESSION_METADATA_UPDATED] trackId=$trackId title=$title artist=$artist artUri=$artworkUri")
        // == END FIX #2 ==
        updateCustomLayout()
    }

    fun addLikeToggleListener(listener: LikeToggleListener) {
        likeToggleListeners.add(listener)
    }

    fun removeLikeToggleListener(listener: LikeToggleListener) {
        likeToggleListeners.remove(listener)
    }

    private fun notifyLikeToggle(trackId: String, isLiked: Boolean) {
        for (listener in likeToggleListeners) {
            try {
                listener(trackId, isLiked)
            } catch (e: Exception) {
                Log.e(TAG, "Error in like toggle listener: ${e.message}")
            }
        }
    }

    fun setTrackLiked(trackId: String, isLiked: Boolean) {
        if (isLiked) {
            likedTrackIds.add(trackId)
        } else {
            likedTrackIds.remove(trackId)
        }
        if (currentState.currentTrackId == trackId) {
            updateCustomLayout()
        }
    }

    fun syncLikedTrackIds(trackIds: Collection<String>) {
        likedTrackIds.clear()
        likedTrackIds.addAll(trackIds)
        updateCustomLayout()
    }

    fun isTrackLiked(trackId: String?): Boolean {
        if (trackId == null) return false
        return likedTrackIds.contains(trackId)
    }

    @Suppress("DEPRECATION")
    private fun buildLikeButton(isLiked: Boolean): CommandButton {
        val iconRes = if (isLiked) R.drawable.ic_heart_filled else R.drawable.ic_heart_outline
        return CommandButton.Builder()
            .setDisplayName(if (isLiked) "Unlike" else "Like")
            .setIconResId(iconRes)
            .setSessionCommand(SessionCommand(CUSTOM_COMMAND_TOGGLE_LIKE, android.os.Bundle.EMPTY))
            .setEnabled(true)
            .build()
    }

    fun updateCustomLayout() {
        val session = mediaSession ?: return
        val currentTrackId = currentState.currentTrackId
        val isLiked = if (currentTrackId != null) likedTrackIds.contains(currentTrackId) else false
        val customLayout = listOf(buildLikeButton(isLiked))
        try {
            session.setCustomLayout(customLayout)
        } catch (e: Throwable) {
            Log.w(SESSION_TAG, "[MediaSessionTrace] setCustomLayout(layout) error: ${e.message}")
        }
        for (controller in session.connectedControllers) {
            try {
                session.setCustomLayout(controller, customLayout)
            } catch (e: Throwable) {
                Log.w(SESSION_TAG, "[MediaSessionTrace] setCustomLayout(controller, layout) error: ${e.message}")
            }
        }
    }

    private var forwardingPlayerRef: ForwardingPlayer? = null

    fun createMediaSessionConnectResult(
        session: MediaSession,
        controller: MediaSession.ControllerInfo
    ): MediaSession.ConnectionResult {
        Log.i(SESSION_TAG, "[MediaSessionTrace] CONTROLLER_CONNECTED pkg=${controller.packageName}")
        val customCmd = SessionCommand(CUSTOM_COMMAND_TOGGLE_LIKE, android.os.Bundle.EMPTY)
        val sessionCommands = MediaSession.ConnectionResult.DEFAULT_SESSION_COMMANDS.buildUpon()
            .add(customCmd)
            .build()
        val playerCommands = MediaSession.ConnectionResult.DEFAULT_PLAYER_COMMANDS.buildUpon()
            .add(Player.COMMAND_SEEK_TO_NEXT)
            .add(Player.COMMAND_SEEK_TO_PREVIOUS)
            .add(Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM)
            .add(Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM)
            .add(Player.COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM)
            .add(Player.COMMAND_PLAY_PAUSE)
            .build()

        val currentTrackId = currentState.currentTrackId
        val isLiked = if (currentTrackId != null) likedTrackIds.contains(currentTrackId) else false
        val customLayout = listOf(buildLikeButton(isLiked))

        return MediaSession.ConnectionResult.AcceptedResultBuilder(session)
            .setAvailableSessionCommands(sessionCommands)
            .setAvailablePlayerCommands(playerCommands)
            .setCustomLayout(customLayout)
            .build()
    }

    fun handleMediaSessionPostConnect(session: MediaSession, controller: MediaSession.ControllerInfo) {
        val currentTrackId = currentState.currentTrackId
        val isLiked = if (currentTrackId != null) likedTrackIds.contains(currentTrackId) else false
        try {
            session.setCustomLayout(controller, listOf(buildLikeButton(isLiked)))
        } catch (e: Exception) {
            Log.w(SESSION_TAG, "[MediaSessionTrace] onPostConnect setCustomLayout error: ${e.message}")
        }
    }

    fun handleMediaSessionCustomCommand(
        customCommand: SessionCommand,
        controller: MediaSession.ControllerInfo
    ): ListenableFuture<SessionResult> {
        if (customCommand.customAction == CUSTOM_COMMAND_TOGGLE_LIKE) {
            val currentTrackId = currentState.currentTrackId
            if (currentTrackId != null) {
                val wasLiked = likedTrackIds.contains(currentTrackId)
                val newLikedState = !wasLiked
                if (newLikedState) {
                    likedTrackIds.add(currentTrackId)
                } else {
                    likedTrackIds.remove(currentTrackId)
                }
                updateCustomLayout()
                notifyLikeToggle(currentTrackId, newLikedState)
                Log.i(SESSION_TAG, "[MediaSessionTrace] LIKE_TOGGLED via controller pkg=${controller.packageName} trackId=$currentTrackId newLiked=$newLikedState")
            }
            return Futures.immediateFuture(SessionResult(SessionResult.RESULT_SUCCESS))
        }
        return Futures.immediateFuture(SessionResult(SessionResult.RESULT_ERROR_NOT_SUPPORTED))
    }

    fun getOrCreateMediaLibrarySession(
        service: androidx.media3.session.MediaLibraryService,
        callback: androidx.media3.session.MediaLibraryService.MediaLibrarySession.Callback
    ): androidx.media3.session.MediaLibraryService.MediaLibrarySession {
        initialize()
        val existing = mediaSession
        if (existing is androidx.media3.session.MediaLibraryService.MediaLibrarySession) {
            return existing
        }
        if (existing != null) {
            try {
                existing.release()
            } catch (_: Exception) {}
            mediaSession = null
        }

        val sessionActivityIntent = Intent(context, com.anonymous.AuraMusic.MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val pendingIntent = android.app.PendingIntent.getActivity(
            context,
            0,
            sessionActivityIntent,
            android.app.PendingIntent.FLAG_IMMUTABLE or android.app.PendingIntent.FLAG_UPDATE_CURRENT
        )

        val playerForSession = forwardingPlayerRef ?: createForwardingPlayer(exoPlayer!!).also {
            forwardingPlayerRef = it
        }

        val libSession = androidx.media3.session.MediaLibraryService.MediaLibrarySession.Builder(
            service,
            playerForSession,
            callback
        )
            .setId("auramusic_library_session")
            .setSessionActivity(pendingIntent)
            .build()

        mediaSession = libSession
        updateCustomLayout()
        Log.i(SESSION_TAG, "[MediaSessionTrace] LIBRARY_SESSION_CREATED")
        return libSession
    }

    fun releaseMediaLibrarySession(session: MediaSession) {
        if (mediaSession === session) mediaSession = null
        session.release()
    }

    fun launchExternalQueue(tracks: List<TrackMetadata>, startIndex: Int = 0) {
        if (tracks.isEmpty()) return
        scope.launch(Dispatchers.Main) {
            initialize()
            saveTracksMetadata(tracks)
            val safeIndex = startIndex.coerceIn(0, tracks.size - 1)
            setQueue(tracks.map { it.id })
            currentIndex = safeIndex
            val targetId = tracks[safeIndex].id
            playTrack(targetId, localUriCache[targetId])
        }
    }

    fun initialize() {
        if (exoPlayer != null) return

        val okHttpClient = okhttp3.OkHttpClient.Builder()
            .followRedirects(true)
            .followSslRedirects(true)
            .retryOnConnectionFailure(true)
            .connectTimeout(15, java.util.concurrent.TimeUnit.SECONDS)
            .readTimeout(15, java.util.concurrent.TimeUnit.SECONDS)
            .dns(object : Dns {
                override fun lookup(hostname: String): List<InetAddress> {
                    val all = InetAddress.getAllByName(hostname)
                    val ipv4 = all.filterIsInstance<Inet4Address>()
                    return if (ipv4.isNotEmpty()) ipv4 else all.toList()
                }
            })
            .addNetworkInterceptor { chain ->
                val original = chain.request()
                val host = original.url.host
                val isCdn = host?.contains("googlevideo.com") == true

                val requestBuilder = original.newBuilder()
                if (isCdn) {
                    val rangeHeader = original.header("Range") ?: "NONE"
                    Log.d(TAG, "[PlaybackTrace][CDN] Request host=$host range=$rangeHeader")
                    requestBuilder.header("Origin", "https://www.youtube.com")
                    requestBuilder.header("Referer", "https://www.youtube.com/")
                }

                val request = requestBuilder.build()
                val response = chain.proceed(request)

                if (isCdn) {
                    val contentRange = response.header("Content-Range") ?: "NONE"
                    val contentLength = response.header("Content-Length") ?: "0"
                    Log.d(TAG, "[PlaybackTrace][CDN] Response code=${response.code} contentRange=$contentRange contentLength=$contentLength")
                }
                response
            }
            .build()

        val userAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36"
        val okHttpDataSourceFactory = androidx.media3.datasource.okhttp.OkHttpDataSource.Factory(okHttpClient)
            .setUserAgent(userAgent)

        val chunkingDataSourceFactory = ChunkingDataSource.Factory(okHttpDataSourceFactory, STREAM_RANGE_CHUNK_SIZE)
        val defaultDataSourceFactory = androidx.media3.datasource.DefaultDataSource.Factory(context, chunkingDataSourceFactory)

        val downloadCache = com.auramusic.core.download.DownloadUtil.getDownloadCache(context)
        val playerCache = getMediaCache(context)

        val playerCacheDataSourceFactory = androidx.media3.datasource.cache.CacheDataSource.Factory()
            .setCache(playerCache)
            .setUpstreamDataSourceFactory(defaultDataSourceFactory)
            .setFlags(androidx.media3.datasource.cache.CacheDataSource.FLAG_IGNORE_CACHE_ON_ERROR)

        val chainedCacheDataSourceFactory = androidx.media3.datasource.cache.CacheDataSource.Factory()
            .setCache(downloadCache)
            .setUpstreamDataSourceFactory(playerCacheDataSourceFactory)
            .setCacheWriteDataSinkFactory(null)
            .setFlags(androidx.media3.datasource.cache.CacheDataSource.FLAG_IGNORE_CACHE_ON_ERROR)

        val audioAttributes = androidx.media3.common.AudioAttributes.Builder()
            .setContentType(androidx.media3.common.C.AUDIO_CONTENT_TYPE_MUSIC)
            .setUsage(androidx.media3.common.C.USAGE_MEDIA)
            .build()

        val rawPlayer = ExoPlayer.Builder(context)
            .setMediaSourceFactory(androidx.media3.exoplayer.source.DefaultMediaSourceFactory(chainedCacheDataSourceFactory))
            .setAudioAttributes(audioAttributes, /* handleAudioFocus = */ true)
            .setHandleAudioBecomingNoisy(true)
            .setWakeMode(androidx.media3.common.C.WAKE_MODE_NETWORK)
            .build()

        exoPlayer = rawPlayer

        // ForwardingPlayer maps next/prev/seeking system commands directly into AuraPlayer queue
        val forwardingPlayer = createForwardingPlayer(rawPlayer)
        forwardingPlayerRef = forwardingPlayer

        val sessionActivityIntent = Intent(context, com.anonymous.AuraMusic.MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val pendingIntent = android.app.PendingIntent.getActivity(
            context,
            0,
            sessionActivityIntent,
            android.app.PendingIntent.FLAG_IMMUTABLE or android.app.PendingIntent.FLAG_UPDATE_CURRENT
        )

        val sessionCallback = object : MediaSession.Callback {
            override fun onConnect(
                session: MediaSession,
                controller: MediaSession.ControllerInfo
            ): MediaSession.ConnectionResult {
                return createMediaSessionConnectResult(session, controller)
            }

            override fun onPostConnect(session: MediaSession, controller: MediaSession.ControllerInfo) {
                handleMediaSessionPostConnect(session, controller)
            }

            override fun onCustomCommand(
                session: MediaSession,
                controller: MediaSession.ControllerInfo,
                customCommand: SessionCommand,
                args: android.os.Bundle
            ): ListenableFuture<SessionResult> {
                return handleMediaSessionCustomCommand(customCommand, controller)
            }
        }

        mediaSession = MediaSession.Builder(context, forwardingPlayer)
            .setSessionActivity(pendingIntent)
            .setCallback(sessionCallback)
            .build()

        Log.i(SESSION_TAG, "[MediaSessionTrace] CREATED")

        attachPlayerListeners(rawPlayer)
    }

    private fun createForwardingPlayer(player: ExoPlayer): ForwardingPlayer {
        return object : ForwardingPlayer(player) {
            override fun seekToNext() {
                Log.i(SESSION_TAG, "[MediaSessionTrace] COMMAND_NEXT")
                this@AuraPlayer.skipNext()
            }

            override fun seekToNextMediaItem() {
                Log.i(SESSION_TAG, "[MediaSessionTrace] COMMAND_NEXT_MEDIA_ITEM")
                this@AuraPlayer.skipNext()
            }

            override fun seekToPrevious() {
                Log.i(SESSION_TAG, "[MediaSessionTrace] COMMAND_PREVIOUS")
                this@AuraPlayer.skipPrevious()
            }

            override fun seekToPreviousMediaItem() {
                Log.i(SESSION_TAG, "[MediaSessionTrace] COMMAND_PREVIOUS_MEDIA_ITEM")
                this@AuraPlayer.skipPrevious()
            }

            override fun hasNextMediaItem(): Boolean {
                if (queue.isEmpty()) return false
                return this@AuraPlayer.repeatMode == "queue" || currentIndex < queue.size - 1
            }

            override fun hasPreviousMediaItem(): Boolean {
                if (queue.isEmpty()) return false
                return this@AuraPlayer.repeatMode == "queue" || currentIndex > 0
            }

            override fun getAvailableCommands(): Player.Commands {
                return super.getAvailableCommands().buildUpon()
                    .add(Player.COMMAND_SEEK_TO_NEXT)
                    .add(Player.COMMAND_SEEK_TO_PREVIOUS)
                    .add(Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM)
                    .add(Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM)
                    .add(Player.COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM)
                    .add(Player.COMMAND_PLAY_PAUSE)
                    .build()
            }
        }
    }

    private fun attachPlayerListeners(player: ExoPlayer) {
        player.addAnalyticsListener(object : androidx.media3.exoplayer.analytics.AnalyticsListener {
            override fun onAudioSessionIdChanged(
                eventTime: androidx.media3.exoplayer.analytics.AnalyticsListener.EventTime,
                audioSessionId: Int
            ) {
                if (audioSessionId > 0 && audioSessionId != currentAudioSessionId) {
                    updateAudioSession(audioSessionId)
                }
            }
        })
        if (player.audioSessionId > 0) {
            updateAudioSession(player.audioSessionId)
        }
        player.addListener(playerListener)
    }

    private val playerListener = object : Player.Listener {
        override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
            val trackId = mediaItem?.mediaId ?: currentState.currentTrackId
            Log.i(TAG, "[PlaybackTrace][Lifecycle] onMediaItemTransition trackId=$trackId reason=$reason")
            Log.i(SESSION_TAG, "[MediaSessionTrace] onMediaItemTransition trackId=$trackId reason=$reason")
            // A gapless handover never reaches STATE_ENDED, so report the finished track here,
            // before the state moves on to the next one. Skips and seeks use other reasons.
            val finishedTrackId = currentState.currentTrackId
            if (reason == Player.MEDIA_ITEM_TRANSITION_REASON_AUTO &&
                finishedTrackId != null && finishedTrackId != trackId
            ) {
                notifyEvent(PlaybackEvent.PLAY_COMPLETED, finishedTrackId)
            }
            if (sleepMode == "end_of_track" &&
                (reason == Player.MEDIA_ITEM_TRANSITION_REASON_REPEAT || reason == Player.MEDIA_ITEM_TRANSITION_REASON_AUTO)
            ) {
                Log.i(TAG, "[SleepTimer] End-of-track boundary reached on auto/repeat transition -> pausing")
                expireSleepTimer("end_of_track")
            } else if (sleepMode == "end_of_track" && sleepFadeMultiplier != 1.0f) {
                sleepFadeMultiplier = 1.0f
            }
            if (trackId != null) {
                val qIdx = queue.indexOf(trackId)
                if (qIdx != -1) {
                    currentIndex = qIdx
                }

                val meta = metadataCache[trackId]
                val durMs = if ((meta?.duration ?: 0) > 0) meta!!.duration.toLong() * 1000L else exoPlayer?.duration?.coerceAtLeast(0) ?: 0L
                val curPosMs = exoPlayer?.currentPosition?.coerceAtLeast(0L) ?: 0L

                // Audio Intelligence: Update loudness normalization for transitioned track
                currentTrackLoudnessDb = meta?.loudnessDb
                updateEffectiveVolume()
                if (currentTrackLoudnessDb == null) {
                    scope.launch(Dispatchers.IO) {
                        try {
                            val db = com.auramusic.core.db.AuraDatabase.getInstance(context)
                            val entity = db.trackDao().getById(trackId)
                            if (entity?.loudnessDb != null) {
                                withContext(Dispatchers.Main) {
                                    if (currentState.currentTrackId == trackId) {
                                        currentTrackLoudnessDb = entity.loudnessDb
                                        updateEffectiveVolume()
                                    }
                                }
                            }
                        } catch (_: Exception) {}
                    }
                }

                updateState(currentState.copy(
                    currentTrackId = trackId,
                    currentMediaIndex = currentIndex,
                    positionMs = curPosMs,
                    durationMs = durMs
                ))
                updateMediaMetadataForCurrentTrack()

                // Single source of truth for play started
                if (playStartedEmittedForTrack != trackId) {
                    playStartedEmittedForTrack = trackId
                    Log.i(TAG, "[PlaybackTrace][Lifecycle] PLAY_STARTED track=$trackId")
                    notifyEvent(PlaybackEvent.PLAY_STARTED, trackId)
                }

                // Proactive queue replenishment trigger:
                // When remaining tracks <= 2, emit QUEUE_NEARING_END once per track transition
                val remaining = queue.size - 1 - currentIndex
                if (remaining in 0..2 && queueNearingEndEmittedForTrack != trackId) {
                    queueNearingEndEmittedForTrack = trackId
                    Log.i(TAG, "[PlaybackTrace][Queue] QUEUE_NEARING_END emitted track=$trackId remaining=$remaining queueSize=${queue.size}")
                    notifyEvent(PlaybackEvent.QUEUE_NEARING_END, trackId)
                }

                // Controlled timeline reconciliation and AOT resolution for next track
                val gen = resolutionRequestId
                scope.launch(Dispatchers.Main) {
                    reconcileTimeline(trackId, gen)
                }
            }
        }

        override fun onPlaybackStateChanged(state: Int) {
            val trackId = currentState.currentTrackId
            val elapsed = if (trackLoadStartTime > 0) System.currentTimeMillis() - trackLoadStartTime else 0
            when (state) {
                Player.STATE_IDLE -> {
                    Log.i(TAG, "[PlaybackTrace][Lifecycle] STATE_IDLE track=$trackId elapsed=${elapsed}ms")
                }
                Player.STATE_BUFFERING -> {
                    Log.i(TAG, "[PlaybackTrace][Lifecycle] STATE_BUFFERING track=$trackId elapsed=${elapsed}ms")
                    updateState(currentState.copy(isBuffering = true))
                }
                Player.STATE_READY -> {
                    Log.i(TAG, "[PlaybackTrace][Lifecycle] STATE_READY track=$trackId elapsed=${elapsed}ms")
                    updateState(currentState.copy(isBuffering = false))
                }
                Player.STATE_ENDED -> {
                    Log.i(TAG, "[PlaybackTrace][Lifecycle] STATE_ENDED track=$trackId elapsed=${elapsed}ms repeatMode=$repeatMode")
                    notifyEvent(PlaybackEvent.PLAY_COMPLETED, currentState.currentTrackId)

                    if (sleepMode == "end_of_track") {
                        Log.i(TAG, "[SleepTimer] End-of-track expired on STATE_ENDED -> pausing & preserving queue")
                        expireSleepTimer("end_of_track")
                        return
                    }

                    // In Media3 timeline architecture, STATE_ENDED fires only when the timeline
                    // has no more media items to transition to (queue exhausted or AOT pending).
                    when (repeatMode) {
                        "track" -> {
                            seekTo(0)
                            exoPlayer?.play()
                        }
                        "queue" -> {
                            if (queue.isNotEmpty()) {
                                val nextIdx = (currentIndex + 1) % queue.size
                                Log.i(TAG, "[AOT] STATE_ENDED fallback wrap-around: $currentIndex -> $nextIdx (size=${queue.size})")
                                currentIndex = nextIdx
                                playTrack(queue[currentIndex])
                            }
                        }
                        else -> { // "off"
                            if (queue.isNotEmpty() && currentIndex < queue.size - 1) {
                                currentIndex++
                                Log.i(TAG, "[AOT] STATE_ENDED fallback on-demand resolution for index $currentIndex (size=${queue.size})")
                                playTrack(queue[currentIndex])
                            } else {
                                Log.i(TAG, "[AutoAdvanceTrace] REPEAT_OFF: reached true queue end (index=$currentIndex size=${queue.size}) -> STOP")
                                updateState(currentState.copy(isPlaying = false, isBuffering = false))
                                stop()
                            }
                        }
                    }
                }
            }
        }

        override fun onIsPlayingChanged(isPlaying: Boolean) {
            val trackId = currentState.currentTrackId
            Log.i(TAG, "[PlaybackTrace][Lifecycle] onIsPlayingChanged isPlaying=$isPlaying track=$trackId")
            Log.i(SESSION_TAG, "[MediaSessionTrace] onIsPlayingChanged isPlaying=$isPlaying trackId=$trackId")

            updateState(currentState.copy(isPlaying = isPlaying))

            if (isPlaying) {
                startProgressUpdates()
                ensureServiceRunning()
                if (trackId != null && playStartedEmittedForTrack != trackId) {
                    playStartedEmittedForTrack = trackId
                    Log.i(TAG, "[PlaybackTrace][Lifecycle] PLAY_STARTED track=$trackId")
                    notifyEvent(PlaybackEvent.PLAY_STARTED, trackId)
                }
            } else {
                stopProgressUpdates()
            }
        }

        override fun onPlayerError(error: PlaybackException) {
            val trackId = currentState.currentTrackId
            val elapsed = if (trackLoadStartTime > 0) System.currentTimeMillis() - trackLoadStartTime else 0

            Log.e(TAG, "[PlaybackTrace][Error] ExoPlayer error track=$trackId elapsed=${elapsed}ms retryCount=$retryCount/$MAX_RETRIES")
            Log.e(TAG, "[PlaybackTrace][Error] errorCode=${error.errorCode} errorCodeName=${error.errorCodeName}")
            Log.e(TAG, "[PlaybackTrace][Error] message=${error.message}")

            // Unwrap cause chain for HTTP/CDN errors
            var is403 = false
            var cause: Throwable? = error.cause
            var depth = 0
            while (cause != null && depth < 5) {
                Log.e(TAG, "[PlaybackTrace][Error] cause[$depth]: ${cause.javaClass.simpleName}: ${cause.message}")
                if (cause is androidx.media3.datasource.HttpDataSource.InvalidResponseCodeException &&
                    (cause.responseCode == 403 || cause.responseCode == 410 || cause.responseCode == 416)
                ) {
                    is403 = true
                    Log.w(TAG, "[PlaybackTrace][Error] Detected expired/forbidden stream URL (HTTP ${cause.responseCode}) for $trackId")
                }
                cause = cause.cause
                depth++
            }

            if (is403 && trackId != null) {
                com.auramusic.core.download.DownloadUtil.getInstance(context).invalidateStreamUrl(trackId)
            }

            val currentUri = exoPlayer?.currentMediaItem?.localConfiguration?.uri
            if (currentUri?.scheme == "auramusic" && trackId != null) {
                val downloadUtil = com.auramusic.core.download.DownloadUtil.getInstance(context)
                if (!downloadUtil.isCacheEntryComplete(downloadUtil.playerCache, trackId)) {
                    try {
                        downloadUtil.playerCache.removeResource(trackId)
                    } catch (_: Exception) {}
                    downloadUtil.removePlayerCacheMeta(trackId)
                }
                if (!isNetworkConnected()) {
                    Log.w(TAG, "[OfflinePlay] Offline cache/download error for $trackId; aborting retries")
                    updateState(currentState.copy(isBuffering = false, error = "Offline audio unavailable or corrupted"))
                    notifyEvent(PlaybackEvent.ERROR, trackId)
                    retryCount = 0
                    return
                }
            }

            if (retryCount < MAX_RETRIES && trackId != null) {
                retryCount++
                Log.w(TAG, "[PlaybackTrace][Error] Retrying playback for $trackId (attempt $retryCount/$MAX_RETRIES)")
                playTrackInternal(trackId, isRetry = true)
            } else {
                Log.e(TAG, "[PlaybackTrace][Error] Playback permanently failed for $trackId after $retryCount retries")
                updateState(currentState.copy(isBuffering = false, error = error.message))
                notifyEvent(PlaybackEvent.ERROR, trackId)
                retryCount = 0
            }
        }
    }

    private fun ensureServiceRunning() {
        try {
            val intent = Intent(context, AuraMediaSessionService::class.java)
            context.startService(intent)
        } catch (e: Exception) {
            Log.w(TAG, "[PlaybackTrace] Service start exception: ${e.message}")
        }
    }

    private suspend fun resolveTrackMetadata(videoId: String): TrackMetadata {
        // Level 1: In-memory cache
        metadataCache[videoId]?.let { return it }

        // Level 2: Room database
        try {
            val db = com.auramusic.core.db.AuraDatabase.getInstance(context)
            val entity = withContext(Dispatchers.IO) { db.trackDao().getById(videoId) }
            if (entity != null) {
                val meta = TrackMetadata(entity.id, entity.title, entity.artist, entity.album, entity.duration, entity.artworkUrl, entity.loudnessDb)
                metadataCache[videoId] = meta
                return meta
            }
        } catch (_: Exception) {}

        // Level 3: Media3 download request data
        try {
            val downloadUtil = com.auramusic.core.download.DownloadUtil.getInstance(context)
            val dl = downloadUtil.getDownload(videoId)
            if (dl != null && dl.request.data.isNotEmpty()) {
                val raw = String(dl.request.data, Charsets.UTF_8)
                var t = "Unknown Title"
                var a = "Unknown Artist"
                var alb: String? = null
                var d = 0
                var art: String? = null
                var loudness: Double? = null
                if (raw.startsWith("{")) {
                    val j = org.json.JSONObject(raw)
                    t = j.optString("title", t)
                    a = j.optString("artist", a)
                    alb = j.optString("album").takeIf { it.isNotEmpty() }
                    d = j.optInt("duration", 0)
                    art = j.optString("artworkUrl").takeIf { it.isNotEmpty() }
                    if (j.has("loudnessDb") && !j.isNull("loudnessDb")) {
                        loudness = j.optDouble("loudnessDb")
                    }
                } else {
                    t = raw
                }
                val meta = TrackMetadata(videoId, t, a, alb, d, art, loudness)
                metadataCache[videoId] = meta
                return meta
            }
        } catch (_: Exception) {}

        // Level 4: Minimal identity
        return TrackMetadata(videoId, videoId, "Unknown Artist", null, 0, null, null)
    }

    private fun isLocalUriReadable(rawUri: String): Boolean {
        return try {
            val uri = Uri.parse(rawUri)
            when (uri.scheme?.lowercase()) {
                null, "", "file" -> {
                    val path = uri.path ?: rawUri
                    val file = java.io.File(path)
                    file.exists() && file.isFile && file.canRead() && file.length() > 0L
                }
                "content" -> {
                    val afd = context.contentResolver.openAssetFileDescriptor(uri, "r")
                    if (afd != null) {
                        afd.use { descriptor ->
                            descriptor.length != 0L
                        }
                    } else {
                        context.contentResolver.openInputStream(uri)?.use { true } ?: false
                    }
                }
                else -> false
            }
        } catch (e: Exception) {
            Log.w(TAG, "[OfflinePlay] Local URI readability check failed for $rawUri: ${e.message}")
            false
        }
    }

    /** Songs from the device use their file address as their id, so the queue alone is enough to find them. */
    private fun localUriFromTrackId(trackId: String): String? = when {
        trackId.startsWith("content://") -> trackId
        trackId.startsWith("file://") -> {
            // The id holds a plain path; characters like # or % need encoding before it is a valid address
            val file = java.io.File(trackId.removePrefix("file://"))
            if (file.exists()) Uri.fromFile(file).toString() else trackId
        }
        else -> null
    }

    private suspend fun resolveMediaItem(videoId: String, localUrl: String? = null): MediaItem {
        val downloadUtil = com.auramusic.core.download.DownloadUtil.getInstance(context)
        val meta = resolveTrackMetadata(videoId)

        // Check local artwork file first (100% offline support)
        val localArtworkFile = downloadUtil.getLocalArtworkFile(videoId)
        val effectiveArtworkUri = if (localArtworkFile != null) {
            Uri.fromFile(localArtworkFile)
        } else if (isValidArtworkUri(meta.artworkUrl)) {
            Uri.parse(meta.artworkUrl)
        } else null

        val mediaMetadata = MediaMetadata.Builder()
            .setTitle(meta.title)
            .setArtist(meta.artist)
            .setAlbumTitle(meta.album)
            .setArtworkUri(effectiveArtworkUri)
            .setIsPlayable(true)
            .setMediaType(MediaMetadata.MEDIA_TYPE_MUSIC)
            .build()

        // Normalize auramusic:// dummy scheme out of localUrl so cache/download integrity is always verified
        val explicitLocal = localUrl?.takeIf { it.isNotBlank() && !it.startsWith("auramusic://", ignoreCase = true) }
        if (explicitLocal != null) {
            localUriCache[videoId] = explicitLocal
        }
        val candidateLocalUrl = explicitLocal ?: localUriCache[videoId] ?: localUriFromTrackId(videoId)

        val uri = if (candidateLocalUrl != null) {
            if (!isLocalUriReadable(candidateLocalUrl)) {
                localUriCache.remove(videoId)
                throw java.io.IOException("Local audio file is missing or unreadable: $candidateLocalUrl")
            }
            Log.i(TAG, "[AOT][Stream] track=$videoId source=local_url uri=$candidateLocalUrl")
            Uri.parse(candidateLocalUrl)
        } else {
            val legacyFile = downloadUtil.getPlayableLegacyFile(videoId)
            if (legacyFile != null) {
                Log.i(TAG, "[OfflinePlay][Stream] track=$videoId source=legacy_download_file path=${legacyFile.absolutePath}")
                Uri.fromFile(legacyFile)
            } else if (downloadUtil.isDownloadCompleteAndReadable(videoId)) {
                Log.i(TAG, "[OfflinePlay][Stream] track=$videoId source=downloaded_cache uri=auramusic://track/$videoId")
                Uri.parse("auramusic://track/$videoId")
            } else {
                val isOnline = isNetworkConnected()
                val activeQuality = getEffectiveStreamingQuality()
                if (downloadUtil.isPlayerCachePlayable(videoId, activeQuality, isOnline)) {
                    Log.i(TAG, "[OfflinePlay][Stream] track=$videoId source=player_cache uri=auramusic://track/$videoId")
                    Uri.parse("auramusic://track/$videoId")
                } else if (!isOnline) {
                    Log.w(TAG, "[OfflinePlay][Miss] track=$videoId not available offline (no complete download or player cache)")
                    throw java.io.IOException("Track is unavailable offline")
                } else {
                    // Check in-memory stream URL cache first (quality-aware)
                    val cachedUrl = downloadUtil.getCachedStreamUrl(videoId, activeQuality)
                    if (cachedUrl != null) {
                        Log.i(TAG, "[QualityTrace] Reusing cached stream URL for track=$videoId quality=$activeQuality source=cached_stream_url")
                        Uri.parse(cachedUrl)
                    } else {
                        // Online resolution via UnifiedStreamResolver (InnerTube -> AndroidVR)
                        val resolveStart = System.currentTimeMillis()
                        val result = withContext(Dispatchers.IO) {
                            streamResolver.resolve(videoId, activeQuality)
                        }
                        val resolveElapsed = System.currentTimeMillis() - resolveStart
                        downloadUtil.cacheStreamUrl(videoId, result.url, result.format, activeQuality)
                        downloadUtil.savePlayerCacheMeta(videoId, activeQuality, result.itag, result.format)
                        Log.i(TAG, "[QualityTrace] Online resolved stream: track=$videoId quality=$activeQuality format=${result.format} itag=${result.itag} bitrate=${result.bitrate} resolver=${result.resolver} elapsed=${resolveElapsed}ms")
                        if (result.loudnessDb != null) {
                            val updatedMeta = meta.copy(loudnessDb = result.loudnessDb)
                            metadataCache[videoId] = updatedMeta
                            if (currentState.currentTrackId == videoId) {
                                currentTrackLoudnessDb = result.loudnessDb
                                withContext(Dispatchers.Main) {
                                    updateEffectiveVolume()
                                }
                            }
                            try {
                                val db = com.auramusic.core.db.AuraDatabase.getInstance(context)
                                withContext(Dispatchers.IO) {
                                    db.trackDao().updateLoudness(videoId, result.loudnessDb)
                                }
                            } catch (_: Exception) {}
                        }
                        Uri.parse(result.url)
                    }
                }
            }
        }

        return MediaItem.Builder()
            .setMediaId(videoId)
            .setUri(uri)
            .setCustomCacheKey(videoId)
            .setMediaMetadata(mediaMetadata)
            .build()
    }

    private fun scheduleAotResolution(currentTrackId: String, currentRequestId: Long) {
        aotJob?.cancel()
        if (sleepMode == "end_of_track") {
            Log.i(TAG, "[SleepTimer] Skipping AOT next-item pre-attach while End-of-Track timer is active")
            return
        }
        if (repeatMode == "track") {
            Log.i(TAG, "[AOT] Repeat mode is 'track', skipping AOT resolution (ExoPlayer loops natively)")
            return
        }
        if (queue.isEmpty()) return

        val currentQueueIdx = queue.indexOf(currentTrackId)
        if (currentQueueIdx == -1) {
            Log.w(TAG, "[AOT] currentTrackId=$currentTrackId not in queue, skipping AOT")
            return
        }

        val nextIdx = when (repeatMode) {
            "queue" -> (currentQueueIdx + 1) % queue.size
            else -> if (currentQueueIdx < queue.size - 1) currentQueueIdx + 1 else -1
        }

        if (nextIdx == -1) {
            Log.i(TAG, "[AOT] Queue reaches end at index $currentQueueIdx, no next track to resolve ahead of time")
            return
        }

        val nextTrackId = queue[nextIdx]

        // Check if next track is already attached in ExoPlayer timeline as the next item
        val player = exoPlayer ?: return
        val curTimelineIdx = player.currentMediaItemIndex
        if (curTimelineIdx >= 0 && curTimelineIdx < player.mediaItemCount - 1) {
            val existingNext = player.getMediaItemAt(curTimelineIdx + 1)
            if (existingNext.mediaId == nextTrackId) {
                Log.i(TAG, "[AOT] Next track $nextTrackId is already attached in timeline at index ${curTimelineIdx + 1}")
                return
            }
        }

        Log.i(TAG, "[AOT] Scheduling AOT resolution for next track=$nextTrackId (generation=$currentRequestId currentTrack=$currentTrackId)")

        aotJob = scope.launch(Dispatchers.IO) {
            try {
                if (currentRequestId != resolutionRequestId || !isActive) {
                    Log.w(TAG, "[AOT] Stale before resolve for track=$nextTrackId (gen=$currentRequestId current=$resolutionRequestId)")
                    return@launch
                }

                val nextMediaItem = resolveMediaItem(nextTrackId)

                withContext(Dispatchers.Main) {
                    if (currentRequestId != resolutionRequestId || !isActive) {
                        Log.w(TAG, "[AOT] Stale after resolve for track=$nextTrackId (gen=$currentRequestId current=$resolutionRequestId)")
                        return@withContext
                    }
                    if (currentState.currentTrackId != currentTrackId) {
                        Log.w(TAG, "[AOT] Active track changed from $currentTrackId to ${currentState.currentTrackId}, discarding AOT for $nextTrackId")
                        return@withContext
                    }

                    val p = exoPlayer ?: return@withContext
                    val currentIdxInPlayer = p.currentMediaItemIndex
                    if (currentIdxInPlayer < 0) return@withContext

                    // Remove any obsolete forward items beyond the current playing item
                    if (p.mediaItemCount > currentIdxInPlayer + 1) {
                        Log.i(TAG, "[AOT] Removing obsolete forward items (${currentIdxInPlayer + 1} to ${p.mediaItemCount})")
                        p.removeMediaItems(currentIdxInPlayer + 1, p.mediaItemCount)
                    }

                    // Attach the pre-resolved next media item into the ExoPlayer timeline
                    p.addMediaItem(nextMediaItem)
                    Log.i(TAG, "[AOT] Successfully attached nextMediaItem to ExoPlayer timeline: trackId=$nextTrackId timelineCount=${p.mediaItemCount}")
                }
            } catch (e: Exception) {
                if (e is CancellationException) {
                    Log.i(TAG, "[AOT] AOT resolution cancelled for track=$nextTrackId")
                } else {
                    Log.w(TAG, "[AOT] AOT resolution failed for track=$nextTrackId: ${e.message} (playback of $currentTrackId continues)")
                }
            }
        }
    }

    private fun reconcileTimeline(currentTrackId: String, currentRequestId: Long) {
        val player = exoPlayer ?: return
        val curTimelineIdx = player.currentMediaItemIndex
        if (curTimelineIdx > 1) {
            // Keep at most 1 item behind the current item to keep memory bounded
            val itemsToRemove = curTimelineIdx - 1
            Log.i(TAG, "[Timeline] Bounded timeline: pruning $itemsToRemove played items before index ${curTimelineIdx - 1}")
            player.removeMediaItems(0, itemsToRemove)
        }
        scheduleAotResolution(currentTrackId, currentRequestId)
    }

    fun playTrack(videoId: String, localUrl: String? = null) {
        val idx = queue.indexOf(videoId)
        if (idx != -1) currentIndex = idx
        playTrackInternal(videoId, localUrl, isRetry = false)
    }

    private fun playTrackInternal(videoId: String, localUrl: String? = null, isRetry: Boolean = false) {
        if (!isRetry) {
            retryCount = 0
            playStartedEmittedForTrack = null
            queueNearingEndEmittedForTrack = null
        }
        trackLoadStartTime = System.currentTimeMillis()

        // P0: Cancel any previous resolution in-flight and increment monotonic request ID
        currentResolutionJob?.cancel()
        aotJob?.cancel()
        val requestId = ++resolutionRequestId

        Log.i(TAG, "[AutoAdvanceTrace] RESOLUTION_START requestId=$requestId track=$videoId currentIndex=$currentIndex isRetry=$isRetry hasLocalUrl=${localUrl != null}")

        currentResolutionJob = scope.launch {
            try {
                initialize()
                
                if (requestId != resolutionRequestId || !isActive) {
                    Log.w(TAG, "[AutoAdvanceTrace] requestId=$requestId track=$videoId STALE_BEFORE_INIT (current=$resolutionRequestId) -> IGNORED")
                    return@launch
                }

                val initialDurMs = (metadataCache[videoId]?.duration?.toLong()?.times(1000L) ?: 0L).coerceAtLeast(0L)
                if (sleepFadeMultiplier != 1.0f) {
                    sleepFadeMultiplier = 1.0f
                    updateEffectiveVolume()
                }
                updateState(currentState.copy(
                    isBuffering = true,
                    currentTrackId = videoId,
                    currentMediaIndex = currentIndex,
                    positionMs = 0L,
                    durationMs = initialDurMs,
                    error = null
                ))

                val mediaItem = withContext(Dispatchers.IO) {
                    resolveMediaItem(videoId, localUrl)
                }

                if (requestId != resolutionRequestId || !isActive) {
                    Log.w(TAG, "[AutoAdvanceTrace] requestId=$requestId track=$videoId STALE_AFTER_RESOLVE (current=$resolutionRequestId) -> IGNORED")
                    return@launch
                }

                val player = exoPlayer ?: return@launch
                Log.i(TAG, "[PlaybackTrace][Lifecycle] SET_MEDIA_ITEM requestId=$requestId track=$videoId")
                Log.i(SESSION_TAG, "[MediaSessionTrace] SET_MEDIA_ITEM requestId=$requestId trackId=$videoId")

                player.setMediaItem(mediaItem)
                player.prepare()
                player.play()

                ensureServiceRunning()

                // Immediately schedule AOT resolution for the next track
                scheduleAotResolution(videoId, requestId)
            } catch (e: Exception) {
                if (e is CancellationException) {
                    Log.i(TAG, "[AutoAdvanceTrace] requestId=$requestId track=$videoId CANCELLED gracefully")
                    return@launch
                }
                val elapsed = System.currentTimeMillis() - trackLoadStartTime
                Log.e(TAG, "[PlaybackTrace][Lifecycle] playTrack error requestId=$requestId track=$videoId elapsed=${elapsed}ms: ${e.message}", e)
                if (requestId == resolutionRequestId) {
                    val isOffline = !isNetworkConnected()
                    val isLocalMissing = e is java.io.IOException && (localUrl != null || isOffline)
                    if (!isLocalMissing && retryCount < MAX_RETRIES) {
                        retryCount++
                        Log.w(TAG, "[PlaybackTrace] Retrying playTrackInternal for $videoId (attempt $retryCount/$MAX_RETRIES)")
                        playTrackInternal(videoId, localUrl, isRetry = true)
                    } else {
                        updateState(currentState.copy(isBuffering = false, error = e.message))
                        notifyEvent(PlaybackEvent.ERROR, videoId)
                        retryCount = 0
                    }
                }
            }
        }
    }

    fun pause() {
        Log.i(SESSION_TAG, "[MediaSessionTrace] PAUSE")
        exoPlayer?.pause()
        notifyEvent(PlaybackEvent.PLAY_PAUSED, currentState.currentTrackId)
    }

    fun resume() {
        Log.i(SESSION_TAG, "[MediaSessionTrace] PLAY / RESUME")
        if (sleepMode == "duration" && SystemClock.elapsedRealtime() >= sleepEndElapsedMs) {
            expireSleepTimer("duration")
            return
        }
        sleepFadeJob?.cancel()
        sleepFadeJob = null
        if (sleepFadeMultiplier != 1.0f) {
            sleepFadeMultiplier = 1.0f
            updateEffectiveVolume()
        }
        val player = exoPlayer
        if (player != null && player.playbackState == Player.STATE_ENDED) {
            player.seekTo(0)
        }
        player?.play()
        ensureServiceRunning()
        notifyEvent(PlaybackEvent.PLAY_RESUMED, currentState.currentTrackId)
    }

    fun seekTo(positionMs: Long) {
        Log.i(SESSION_TAG, "[MediaSessionTrace] SEEK positionMs=$positionMs")
        if (sleepMode == "end_of_track" && sleepFadeMultiplier != 1.0f) {
            sleepFadeMultiplier = 1.0f
            updateEffectiveVolume()
        }
        updateState(currentState.copy(positionMs = positionMs))
        exoPlayer?.seekTo(positionMs)
        notifyEvent(PlaybackEvent.SEEKED, currentState.currentTrackId)
    }

    fun stop() {
        Log.i(SESSION_TAG, "[MediaSessionTrace] STOP")
        currentResolutionJob?.cancel()
        aotJob?.cancel()
        exoPlayer?.stop()
        stopProgressUpdates()
        updateState(AuraPlaybackState())
    }

    fun setQueue(videoIds: List<String>) {
        queue.clear()
        queue.addAll(videoIds)
        queueNearingEndEmittedForTrack = null
        val curTrack = currentState.currentTrackId
        if (curTrack != null) {
            val idx = queue.indexOf(curTrack)
            if (idx != -1) currentIndex = idx
        }
        Log.i(TAG, "[ShuffleTrace] setQueue nativeSync size=${videoIds.size} currentIndex=$currentIndex currentTrack=${currentState.currentTrackId}")
        Log.i(SESSION_TAG, "[MediaSessionTrace] SET_QUEUE size=${videoIds.size} currentIndex=$currentIndex")

        // Reconcile AOT next item with updated queue
        if (curTrack != null) {
            val gen = resolutionRequestId
            scope.launch(Dispatchers.Main) {
                scheduleAotResolution(curTrack, gen)
            }
        }
    }

    fun appendQueue(videoIds: List<String>) {
        val newItems = videoIds.filter { !queue.contains(it) }
        if (newItems.isEmpty()) return
        queue.addAll(newItems)
        Log.i(TAG, "[QueueReplenish] appendQueue added ${newItems.size} items, new queueSize=${queue.size}")
        Log.i(SESSION_TAG, "[MediaSessionTrace] APPEND_QUEUE newSize=${queue.size}")

        // Reconcile AOT next item with updated queue
        val curTrack = currentState.currentTrackId
        if (curTrack != null) {
            val gen = resolutionRequestId
            scope.launch(Dispatchers.Main) {
                scheduleAotResolution(curTrack, gen)
            }
        }
    }

    fun setRepeatMode(mode: String) {
        val normalized = when (mode.lowercase()) {
            "track", "one" -> "track"
            "queue", "all" -> "queue"
            else -> "off"
        }
        val oldMode = repeatMode
        repeatMode = normalized
        Log.i(TAG, "[RepeatTrace] mode changed $oldMode -> $repeatMode (currentIndex=$currentIndex queueSize=${queue.size})")
        Log.i(SESSION_TAG, "[MediaSessionTrace] SET_REPEAT_MODE mode=$repeatMode")

        if (normalized == "track") {
            exoPlayer?.repeatMode = if (sleepMode == "end_of_track") Player.REPEAT_MODE_OFF else Player.REPEAT_MODE_ONE
            val p = exoPlayer
            val curIdx = p?.currentMediaItemIndex ?: -1
            if (p != null && curIdx >= 0 && p.mediaItemCount > curIdx + 1) {
                p.removeMediaItems(curIdx + 1, p.mediaItemCount)
            }
        } else {
            exoPlayer?.repeatMode = Player.REPEAT_MODE_OFF
            val curTrack = currentState.currentTrackId
            if (curTrack != null && sleepMode != "end_of_track") {
                val gen = resolutionRequestId
                scope.launch(Dispatchers.Main) {
                    scheduleAotResolution(curTrack, gen)
                }
            }
        }
    }

    // --- Audio Intelligence: Loudness Normalization Implementation ---
    fun calculateNormalizationGain(loudnessDb: Double?): Float {
        if (!isNormalizationEnabled || loudnessDb == null || loudnessDb.isNaN() || loudnessDb.isInfinite()) {
            return 1.0f
        }
        // YouTube audio target reference is -14 LUFS.
        // audioConfig.loudnessDb represents content loudness relative to reference (dB).
        // Negative loudnessDb means track is quiet -> boost (capped at +3 dB headroom to prevent clipping).
        // Positive loudnessDb means track is loud -> attenuate (clamped down to -15 dB).
        val clampedGainDb = (-loudnessDb).coerceIn(-15.0, 3.0)
        return Math.pow(10.0, clampedGainDb / 20.0).toFloat()
    }

    private fun updateEffectiveVolume() {
        val normGain = calculateNormalizationGain(currentTrackLoudnessDb)
        val effectiveVolume = (userMasterVolume * normGain * sleepFadeMultiplier).coerceIn(0f, 1f)
        Log.i(TAG, "[Normalization] effectiveVolume=$effectiveVolume (userMasterVolume=$userMasterVolume normGain=$normGain sleepFade=$sleepFadeMultiplier loudnessDb=$currentTrackLoudnessDb enabled=$isNormalizationEnabled)")
        exoPlayer?.volume = effectiveVolume
    }

    fun setNormalizeVolume(enabled: Boolean) {
        if (isNormalizationEnabled != enabled) {
            isNormalizationEnabled = enabled
            updateEffectiveVolume()
            Log.i(TAG, "[Normalization] setNormalizeVolume: enabled=$enabled")
        }
    }

    // --- System / OEM Audio Effect Session Management ---
    @Synchronized
    private fun updateAudioSession(sessionId: Int) {
        if (sessionId <= 0 || sessionId == currentAudioSessionId) return
        closeAudioEffectSession()
        currentAudioSessionId = sessionId
        openAudioEffectSession(sessionId)
        Log.i(TAG, "[AudioEffectSession] Broadcasted open session for sessionId=$sessionId")
    }

    private fun openAudioEffectSession(sessionId: Int) {
        try {
            val intent = Intent(AudioEffect.ACTION_OPEN_AUDIO_EFFECT_CONTROL_SESSION).apply {
                putExtra(AudioEffect.EXTRA_AUDIO_SESSION, sessionId)
                putExtra(AudioEffect.EXTRA_PACKAGE_NAME, context.packageName)
                putExtra(AudioEffect.EXTRA_CONTENT_TYPE, AudioEffect.CONTENT_TYPE_MUSIC)
            }
            context.sendBroadcast(intent)
        } catch (_: Exception) {}
    }

    private fun closeAudioEffectSession() {
        val sessionId = currentAudioSessionId
        if (sessionId > 0) {
            try {
                val intent = Intent(AudioEffect.ACTION_CLOSE_AUDIO_EFFECT_CONTROL_SESSION).apply {
                    putExtra(AudioEffect.EXTRA_AUDIO_SESSION, sessionId)
                    putExtra(AudioEffect.EXTRA_PACKAGE_NAME, context.packageName)
                }
                context.sendBroadcast(intent)
            } catch (_: Exception) {}
        }
    }

    fun openSystemEqualizer(): Boolean {
        return try {
            val sessionId = getAudioSessionId()
            val intent = Intent(AudioEffect.ACTION_DISPLAY_AUDIO_EFFECT_CONTROL_PANEL).apply {
                if (sessionId > 0) {
                    putExtra(AudioEffect.EXTRA_AUDIO_SESSION, sessionId)
                }
                putExtra(AudioEffect.EXTRA_PACKAGE_NAME, context.packageName)
                putExtra(AudioEffect.EXTRA_CONTENT_TYPE, AudioEffect.CONTENT_TYPE_MUSIC)
                flags = Intent.FLAG_ACTIVITY_NEW_TASK
            }
            if (intent.resolveActivity(context.packageManager) != null) {
                context.startActivity(intent)
                Log.i(TAG, "[Equalizer] Launched system equalizer panel (session=$sessionId)")
                true
            } else {
                Log.w(TAG, "[Equalizer] No system equalizer activity found on device")
                false
            }
        } catch (e: Exception) {
            Log.w(TAG, "[Equalizer] Failed to open system equalizer: ${e.message}")
            false
        }
    }

    fun setVolume(volume: Float) {
        val clamped = volume.coerceIn(0f, 1f)
        userMasterVolume = clamped
        updateEffectiveVolume()
        Log.i(TAG, "[PlaybackTrace] setVolume masterVolume=$clamped")
    }

    fun skipNext() {
        Log.i(SESSION_TAG, "[MediaSessionTrace] NEXT queueSize=${queue.size} currentIndex=$currentIndex repeatMode=$repeatMode")
        if (queue.isEmpty()) return

        val targetIdx = if (repeatMode == "queue") {
            (currentIndex + 1) % queue.size
        } else {
            if (currentIndex < queue.size - 1) currentIndex + 1 else -1
        }

        if (targetIdx == -1) {
            Log.i(TAG, "[AutoAdvanceTrace] skipNext: already at end of queue -> no-op")
            return
        }

        val targetTrackId = queue[targetIdx]
        val player = exoPlayer
        val curIdx = player?.currentMediaItemIndex ?: -1
        val hasNextInTimeline = player != null && curIdx >= 0 && curIdx < player.mediaItemCount - 1
        val nextItem = if (hasNextInTimeline) player.getMediaItemAt(curIdx + 1) else null

        if (player != null && nextItem != null && nextItem.mediaId == targetTrackId) {
            Log.i(TAG, "[AOT] skipNext: target $targetTrackId already in timeline at ${curIdx + 1}, executing seekToNextMediaItem()")
            notifyEvent(PlaybackEvent.PLAY_SKIPPED, currentState.currentTrackId)
            player.seekToNextMediaItem()
        } else {
            Log.i(TAG, "[AOT] skipNext: target $targetTrackId not in timeline, falling back to direct playTrack")
            currentIndex = targetIdx
            notifyEvent(PlaybackEvent.PLAY_SKIPPED, currentState.currentTrackId)
            playTrack(targetTrackId)
        }
    }

    fun skipPrevious() {
        Log.i(SESSION_TAG, "[MediaSessionTrace] PREVIOUS queueSize=${queue.size} currentIndex=$currentIndex repeatMode=$repeatMode")
        if (queue.isEmpty()) return

        val pos = exoPlayer?.currentPosition ?: 0
        if (pos > 3000) {
            Log.i(TAG, "[AutoAdvanceTrace] skipPrevious: position=${pos}ms > 3000ms -> restart current track at 0:00")
            seekTo(0)
            return
        }

        val targetIdx = if (repeatMode == "queue") {
            if (currentIndex <= 0) queue.size - 1 else currentIndex - 1
        } else {
            (currentIndex - 1).coerceAtLeast(0)
        }

        val targetTrackId = queue[targetIdx]
        val player = exoPlayer
        val curIdx = player?.currentMediaItemIndex ?: -1
        val hasPrevInTimeline = player != null && curIdx > 0
        val prevItem = if (hasPrevInTimeline) player?.getMediaItemAt(curIdx - 1) else null

        if (player != null && prevItem != null && prevItem.mediaId == targetTrackId) {
            Log.i(TAG, "[AOT] skipPrevious: target $targetTrackId is in timeline at ${curIdx - 1}, executing seekToPreviousMediaItem()")
            notifyEvent(PlaybackEvent.PLAY_SKIPPED, currentState.currentTrackId)
            player.seekToPreviousMediaItem()
        } else {
            Log.i(TAG, "[AOT] skipPrevious: target $targetTrackId not in timeline, calling playTrack")
            currentIndex = targetIdx
            notifyEvent(PlaybackEvent.PLAY_SKIPPED, currentState.currentTrackId)
            playTrack(targetTrackId)
        }
    }

    fun getState(): AuraPlaybackState = currentState

    fun addStateListener(listener: PlaybackStateListener) { stateListeners.add(listener) }
    fun removeStateListener(listener: PlaybackStateListener) { stateListeners.remove(listener) }
    fun addEventListener(listener: PlaybackEventListener) { eventListeners.add(listener) }
    fun removeEventListener(listener: PlaybackEventListener) { eventListeners.remove(listener) }
    fun addSleepTimerListener(listener: SleepTimerListener) { sleepTimerListeners.add(listener) }
    fun removeSleepTimerListener(listener: SleepTimerListener) { sleepTimerListeners.remove(listener) }

    // ── Native-Owned Sleep Timer ───────────────────────────────────────────────

    fun isScreenOffPermissionGranted(): Boolean {
        return try {
            val dpm = context.getSystemService(Context.DEVICE_POLICY_SERVICE) as? DevicePolicyManager
                ?: return false
            dpm.isAdminActive(ComponentName(context, AuraDeviceAdminReceiver::class.java))
        } catch (_: Exception) {
            false
        }
    }

    fun setSleepTimerTurnOffScreen(enabled: Boolean): AuraSleepTimerState {
        sleepTurnOffScreen = enabled
        try {
            sleepPrefs.edit().putBoolean("turn_off_screen", enabled).apply()
        } catch (_: Exception) {}
        val state = getSleepTimerState("sync")
        notifySleepTimerChanged(state)
        return state
    }

    private fun turnOffScreenIfPermitted() {
        if (!sleepTurnOffScreen) return
        try {
            val dpm = context.getSystemService(Context.DEVICE_POLICY_SERVICE) as? DevicePolicyManager
            val admin = ComponentName(context, AuraDeviceAdminReceiver::class.java)
            if (dpm != null && dpm.isAdminActive(admin)) {
                Log.i(TAG, "[SleepTimer] Locking / turning off screen via DevicePolicyManager")
                dpm.lockNow()
            } else {
                Log.i(TAG, "[SleepTimer] Turn-off screen enabled but Device Admin permission not granted; letting OS display timeout proceed")
            }
        } catch (e: Exception) {
            Log.w(TAG, "[SleepTimer] Screen lock failed: ${e.message}")
        }
    }

    fun getSleepTimerState(reason: String = "sync"): AuraSleepTimerState {
        val permGranted = isScreenOffPermissionGranted()
        return when (sleepMode) {
            "duration" -> {
                val rem = (sleepEndElapsedMs - SystemClock.elapsedRealtime()).coerceAtLeast(0L)
                AuraSleepTimerState(
                    active = rem > 0L,
                    mode = if (rem > 0L) "duration" else "off",
                    durationMs = sleepDurationMs,
                    remainingMs = rem,
                    endAtEpochMs = sleepEndEpochMs,
                    reason = reason,
                    turnOffScreen = sleepTurnOffScreen,
                    screenOffPermissionGranted = permGranted
                )
            }
            "end_of_track" -> {
                val p = exoPlayer
                val dur = p?.duration?.coerceAtLeast(0L) ?: 0L
                val pos = p?.currentPosition?.coerceAtLeast(0L) ?: 0L
                val rem = if (dur > 0L && dur >= pos) dur - pos else 0L
                AuraSleepTimerState(
                    active = true,
                    mode = "end_of_track",
                    durationMs = dur,
                    remainingMs = rem,
                    endAtEpochMs = 0L,
                    reason = reason,
                    turnOffScreen = sleepTurnOffScreen,
                    screenOffPermissionGranted = permGranted
                )
            }
            else -> AuraSleepTimerState(
                active = false,
                mode = "off",
                reason = reason,
                turnOffScreen = sleepTurnOffScreen,
                screenOffPermissionGranted = permGranted
            )
        }
    }

    fun setSleepTimer(durationMs: Long): AuraSleepTimerState {
        if (durationMs <= 0L) return cancelSleepTimer()
        val wasActive = sleepMode != "off"
        clearSleepTimerSchedulesOnly(restoreVolume = true, restoreRepeatAndAot = sleepMode == "end_of_track")

        val nowElapsed = SystemClock.elapsedRealtime()
        val nowEpoch = System.currentTimeMillis()
        sleepMode = "duration"
        sleepDurationMs = durationMs
        sleepEndElapsedMs = nowElapsed + durationMs
        sleepEndEpochMs = nowEpoch + durationMs

        armDurationRunnables(durationMs)
        persistSleepTimer()

        val state = getSleepTimerState(if (wasActive) "replaced" else "armed")
        Log.i(TAG, "[SleepTimer] Armed duration=${durationMs}ms reason=${state.reason}")
        notifySleepTimerChanged(state)
        return state
    }

    fun setSleepTimerEndOfTrack(): AuraSleepTimerState {
        val wasActive = sleepMode != "off"
        clearSleepTimerSchedulesOnly(restoreVolume = true, restoreRepeatAndAot = false)

        sleepMode = "end_of_track"
        sleepDurationMs = 0L
        sleepEndElapsedMs = 0L
        sleepEndEpochMs = 0L

        val p = exoPlayer
        if (p != null) {
            if (p.repeatMode != Player.REPEAT_MODE_OFF) {
                p.repeatMode = Player.REPEAT_MODE_OFF
            }
            val curIdx = p.currentMediaItemIndex
            if (curIdx >= 0 && p.mediaItemCount > curIdx + 1) {
                p.removeMediaItems(curIdx + 1, p.mediaItemCount)
            }
        }
        aotJob?.cancel()
        persistSleepTimer()

        val state = getSleepTimerState(if (wasActive) "replaced" else "armed")
        Log.i(TAG, "[SleepTimer] Armed mode=end_of_track reason=${state.reason}")
        notifySleepTimerChanged(state)
        return state
    }

    fun cancelSleepTimer(): AuraSleepTimerState {
        val wasActive = sleepMode != "off"
        val wasEndOfTrack = sleepMode == "end_of_track"
        clearSleepTimerSchedulesOnly(restoreVolume = true, restoreRepeatAndAot = wasEndOfTrack)
        sleepMode = "off"
        sleepDurationMs = 0L
        sleepEndElapsedMs = 0L
        sleepEndEpochMs = 0L
        clearPersistedSleepTimer()
        val state = AuraSleepTimerState(
            active = false,
            mode = "off",
            reason = if (wasActive) "cancelled" else "sync",
            turnOffScreen = sleepTurnOffScreen,
            screenOffPermissionGranted = isScreenOffPermissionGranted()
        )
        if (wasActive) {
            Log.i(TAG, "[SleepTimer] Cancelled")
            notifySleepTimerChanged(state)
        }
        return state
    }

    private fun armDurationRunnables(remainingMs: Long) {
        val fadeDelayMs = (remainingMs - SLEEP_FADE_MS).coerceAtLeast(0L)
        val fadeDurationMs = minOf(remainingMs, SLEEP_FADE_MS)
        val fadeRunnable = Runnable {
            if (sleepMode == "duration") {
                startSleepVolumeFade(fadeDurationMs)
            }
        }
        val expiryRunnable = Runnable {
            if (sleepMode == "duration") {
                expireSleepTimer("duration")
            }
        }
        sleepFadeStartRunnable = fadeRunnable
        sleepExpiryRunnable = expiryRunnable
        mainHandler.postDelayed(fadeRunnable, fadeDelayMs)
        mainHandler.postDelayed(expiryRunnable, remainingMs)
    }

    private fun startSleepVolumeFade(fadeDurationMs: Long) {
        sleepFadeJob?.cancel()
        if (fadeDurationMs <= 100L || exoPlayer?.isPlaying != true) return
        sleepFadeJob = scope.launch {
            val steps = (fadeDurationMs / 75L).toInt().coerceIn(4, 24)
            val stepDelay = fadeDurationMs / steps
            for (i in 1..steps) {
                if (!isActive || sleepMode == "off") return@launch
                val fraction = 1.0f - (i.toFloat() / steps.toFloat())
                sleepFadeMultiplier = fraction.coerceIn(0.02f, 1.0f)
                updateEffectiveVolume()
                delay(stepDelay)
            }
        }
    }

    private fun clearSleepTimerSchedulesOnly(restoreVolume: Boolean, restoreRepeatAndAot: Boolean) {
        sleepFadeStartRunnable?.let { mainHandler.removeCallbacks(it) }
        sleepExpiryRunnable?.let { mainHandler.removeCallbacks(it) }
        sleepFadeStartRunnable = null
        sleepExpiryRunnable = null
        sleepFadeJob?.cancel()
        sleepFadeJob = null

        if (restoreVolume && sleepFadeMultiplier != 1.0f) {
            sleepFadeMultiplier = 1.0f
            updateEffectiveVolume()
        }
        if (restoreRepeatAndAot) {
            val p = exoPlayer
            if (repeatMode == "track") {
                p?.repeatMode = Player.REPEAT_MODE_ONE
            } else {
                p?.repeatMode = Player.REPEAT_MODE_OFF
                currentState.currentTrackId?.let { curId ->
                    scheduleAotResolution(curId, resolutionRequestId)
                }
            }
        }
    }

    private fun expireSleepTimer(expectedMode: String) {
        if (sleepMode != expectedMode || sleepMode == "off") return
        val wasEndOfTrack = sleepMode == "end_of_track"
        Log.i(TAG, "[SleepTimer] Expiring timer mode=$sleepMode track=${currentState.currentTrackId}")

        // Disarm BEFORE pausing so expiry pauses playback cleanly once
        sleepMode = "off"
        sleepDurationMs = 0L
        sleepEndElapsedMs = 0L
        sleepEndEpochMs = 0L
        clearPersistedSleepTimer()
        clearSleepTimerSchedulesOnly(restoreVolume = false, restoreRepeatAndAot = false)

        val p = exoPlayer
        if (p != null) {
            p.pause()
            if (p.isPlaying || currentState.isPlaying) {
                updateState(currentState.copy(isPlaying = false, isBuffering = false))
            }
        }
        notifyEvent(PlaybackEvent.PLAY_PAUSED, currentState.currentTrackId)

        // Restore volume immediately after pause so manual resume plays cleanly at normal volume
        sleepFadeMultiplier = 1.0f
        updateEffectiveVolume()

        if (wasEndOfTrack && repeatMode == "track") {
            exoPlayer?.repeatMode = Player.REPEAT_MODE_ONE
        } else if (wasEndOfTrack) {
            currentState.currentTrackId?.let { curId ->
                scheduleAotResolution(curId, resolutionRequestId)
            }
        }

        turnOffScreenIfPermitted()

        notifySleepTimerChanged(
            AuraSleepTimerState(
                active = false,
                mode = "off",
                reason = "expired",
                turnOffScreen = sleepTurnOffScreen,
                screenOffPermissionGranted = isScreenOffPermissionGranted()
            )
        )
    }

    private fun checkSleepTimerProgressTick(currentPosMs: Long, currentDurMs: Long) {
        when (sleepMode) {
            "duration" -> {
                if (SystemClock.elapsedRealtime() >= sleepEndElapsedMs) {
                    expireSleepTimer("duration")
                }
            }
            "end_of_track" -> {
                if (currentDurMs > 3000L && exoPlayer?.isPlaying == true) {
                    val remainingTrackMs = currentDurMs - currentPosMs
                    if (remainingTrackMs in 1L..SLEEP_FADE_MS) {
                        sleepFadeMultiplier = (remainingTrackMs.toFloat() / SLEEP_FADE_MS.toFloat()).coerceIn(0.02f, 1.0f)
                        updateEffectiveVolume()
                    } else if (remainingTrackMs > SLEEP_FADE_MS && sleepFadeMultiplier != 1.0f) {
                        sleepFadeMultiplier = 1.0f
                        updateEffectiveVolume()
                    }
                }
            }
        }
    }

    private fun persistSleepTimer() {
        try {
            sleepPrefs.edit()
                .putString("mode", sleepMode)
                .putLong("duration_ms", sleepDurationMs)
                .putLong("end_epoch_ms", sleepEndEpochMs)
                .apply()
        } catch (_: Exception) {}
    }

    private fun clearPersistedSleepTimer() {
        try {
            sleepPrefs.edit()
                .remove("mode")
                .remove("duration_ms")
                .remove("end_epoch_ms")
                .apply()
        } catch (_: Exception) {}
    }

    private fun restoreSleepTimerFromPrefs() {
        try {
            val savedMode = sleepPrefs.getString("mode", "off") ?: "off"
            if (savedMode == "duration") {
                val savedDur = sleepPrefs.getLong("duration_ms", 0L)
                val savedEndEpoch = sleepPrefs.getLong("end_epoch_ms", 0L)
                val remaining = savedEndEpoch - System.currentTimeMillis()
                if (remaining > 500L && savedDur > 0L) {
                    sleepMode = "duration"
                    sleepDurationMs = savedDur
                    sleepEndEpochMs = savedEndEpoch
                    sleepEndElapsedMs = SystemClock.elapsedRealtime() + remaining
                    armDurationRunnables(remaining)
                    Log.i(TAG, "[SleepTimer] Restored persisted duration timer remaining=${remaining}ms")
                    notifySleepTimerChanged(getSleepTimerState("restored"))
                } else {
                    clearPersistedSleepTimer()
                }
            } else if (savedMode == "end_of_track") {
                if (exoPlayer?.isPlaying == true) {
                    sleepMode = "end_of_track"
                    notifySleepTimerChanged(getSleepTimerState("restored"))
                } else {
                    clearPersistedSleepTimer()
                }
            }
        } catch (e: Exception) {
            Log.w(TAG, "[SleepTimer] Restore failed: ${e.message}")
        }
    }

    private fun notifySleepTimerChanged(state: AuraSleepTimerState) {
        sleepTimerListeners.forEach {
            try {
                it(state)
            } catch (e: Exception) {
                Log.e(TAG, "[SleepTimer] Listener error: ${e.message}")
            }
        }
    }

    fun release() {
        Log.i(SESSION_TAG, "[MediaSessionTrace] SESSION_RELEASED")
        stopProgressUpdates()
        clearSleepTimerSchedulesOnly(restoreVolume = false, restoreRepeatAndAot = false)
        aotJob?.cancel()
        currentResolutionJob?.cancel()
        scope.cancel()
        closeAudioEffectSession()
        mediaSession?.release()
        mediaSession = null
        exoPlayer?.release()
        exoPlayer = null
    }

    private fun updateState(newState: AuraPlaybackState) {
        currentState = newState
        stateListeners.forEach { it(newState) }
    }

    private fun notifyEvent(event: PlaybackEvent, trackId: String?) {
        eventListeners.forEach { it(event, trackId) }
    }

    private fun startProgressUpdates() {
        stopProgressUpdates()
        progressJob = scope.launch {
            while (isActive) {
                val player = exoPlayer ?: break
                val currentPos = player.currentPosition
                val currentDur = player.duration.coerceAtLeast(0)
                if (currentState.positionMs != currentPos || currentState.durationMs != currentDur) {
                    updateState(currentState.copy(
                        positionMs = currentPos,
                        durationMs = currentDur
                    ))
                }
                checkSleepTimerProgressTick(currentPos, currentDur)
                // Lyrics and the progress bar need this rate, and so does the end-of-song sleep fade.
                // With the screen off nothing draws it, so wake the phone far less often.
                delay(if (AppVisibility.isVisible || sleepMode == "end_of_track") 200L else 1_000L)
            }
        }
    }

    private fun stopProgressUpdates() {
        progressJob?.cancel()
        progressJob = null
    }
}
