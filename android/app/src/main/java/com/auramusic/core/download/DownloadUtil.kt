package com.auramusic.core.download

import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.util.Log
import androidx.annotation.OptIn
import androidx.core.app.NotificationManagerCompat
import androidx.media3.common.C
import androidx.media3.common.util.NotificationUtil
import androidx.media3.common.util.UnstableApi
import androidx.media3.database.DatabaseProvider
import androidx.media3.database.StandaloneDatabaseProvider
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.HttpDataSource
import androidx.media3.datasource.ResolvingDataSource
import androidx.media3.datasource.cache.Cache
import androidx.media3.datasource.cache.CacheDataSource
import androidx.media3.datasource.cache.ContentMetadata
import androidx.media3.datasource.cache.NoOpCacheEvictor
import androidx.media3.datasource.cache.SimpleCache
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.offline.Download
import androidx.media3.exoplayer.offline.DownloadManager
import androidx.media3.exoplayer.offline.DownloadNotificationHelper
import androidx.media3.exoplayer.offline.DownloadRequest
import androidx.media3.exoplayer.offline.DownloadService
import androidx.media3.exoplayer.scheduler.Requirements
import com.anonymous.AuraMusic.MainActivity
import com.anonymous.AuraMusic.R
import com.auramusic.core.db.AuraDatabase
import com.auramusic.core.db.TrackEntity
import com.auramusic.core.playback.AuraPlayer
import com.auramusic.core.playback.ChunkingDataSource
import com.auramusic.core.stream.StreamResolutionResult
import com.auramusic.core.stream.UnifiedStreamResolver
import kotlinx.coroutines.*
import okhttp3.Dns
import okhttp3.OkHttpClient
import java.io.File
import java.io.IOException
import java.net.Inet4Address
import java.net.InetAddress
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.Executor
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

private const val TAG = "DownloadTrace"
private const val PROGRESS_POLL_INTERVAL_MS = 500L
private const val DOWNLOAD_CHUNK_SIZE_BYTES = 1_048_576L

@OptIn(UnstableApi::class)
class DownloadUtil private constructor(private val context: Context) {

    interface DownloadProgressListener {
        fun onDownloadProgress(
            trackId: String,
            bytesDownloaded: Long,
            totalBytes: Long,
            percentage: Float,
            speedBytesPerSecond: Double = 0.0,
            etaSeconds: Double = 0.0
        )
        fun onDownloadStateChanged(
            trackId: String,
            state: Int,
            stateName: String,
            error: String?,
            notMetRequirements: Int = 0,
            bytesDownloaded: Long = 0L,
            totalBytes: Long = 0L,
            percentage: Float = 0f
        )
    }

    data class DownloadSnapshot(
        val trackId: String,
        val state: Int,
        val stateName: String,
        val stopReason: Int,
        val failureReason: Int,
        val bytesDownloaded: Long,
        val contentLength: Long,
        val percentage: Float,
        val notMetRequirements: Int
    )

    data class PlayerCacheRepresentation(
        val quality: String,
        val itag: Int? = null,
        val format: String? = null,
        val cachedAtMs: Long = System.currentTimeMillis()
    )

    private data class CachedStreamUrl(
        val url: String,
        val format: String,
        val client: String,
        val expiresAtMs: Long,
        val quality: String? = null,
        val userAgent: String? = null
    )

    private data class SpeedSample(
        var lastBytes: Long,
        var lastTimeMs: Long,
        var smoothedSpeedBps: Double = 0.0
    )

    private val songUrlCache = ConcurrentHashMap<String, CachedStreamUrl>()
    private val inFlightResolutions = ConcurrentHashMap<String, CompletableDeferred<StreamResolutionResult>>()
    private val playerCacheMeta = ConcurrentHashMap<String, PlayerCacheRepresentation>()
    private val speedSamples = ConcurrentHashMap<String, SpeedSample>()
    private val lastEmittedStateNames = ConcurrentHashMap<String, String>()
    private val lastProgressEmitMs = ConcurrentHashMap<String, Long>()
    private val lastProgressEmitPct = ConcurrentHashMap<String, Int>()
    private val listeners = CopyOnWriteArrayList<DownloadProgressListener>()
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val playerCacheMetaPrefs by lazy {
        context.getSharedPreferences("aura_media_cache_meta", Context.MODE_PRIVATE)
    }
    @Volatile
    private var progressPollerJob: Job? = null
    @Volatile
    private var lastNotMetRequirements: Int = 0

    val databaseProvider: DatabaseProvider by lazy {
        StandaloneDatabaseProvider(context)
    }

    val downloadCache: SimpleCache by lazy {
        val downloadDir = File(context.filesDir, "download")
        if (!downloadDir.exists()) {
            downloadDir.mkdirs()
        }
        SimpleCache(downloadDir, NoOpCacheEvictor(), databaseProvider)
    }

    val playerCache: SimpleCache by lazy {
        AuraPlayer.getMediaCache(context)
    }

    private val streamHttpClient: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .followRedirects(true)
            .followSslRedirects(true)
            .retryOnConnectionFailure(true)
            .connectTimeout(30, TimeUnit.SECONDS)
            .readTimeout(60, TimeUnit.SECONDS)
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
                    Log.d(TAG, "[DownloadTrace][CDN] Request host=$host range=$rangeHeader")
                    requestBuilder.header("Origin", "https://www.youtube.com")
                    requestBuilder.header("Referer", "https://www.youtube.com/")
                }
                val request = requestBuilder.build()
                val response = chain.proceed(request)
                if (isCdn) {
                    val contentRange = response.header("Content-Range") ?: "NONE"
                    val contentLength = response.header("Content-Length") ?: "0"
                    Log.d(TAG, "[DownloadTrace][CDN] Response code=${response.code} contentRange=$contentRange contentLength=$contentLength")
                }
                response
            }
            .build()
    }

    private val streamResolver: UnifiedStreamResolver by lazy {
        UnifiedStreamResolver.getInstance(context)
    }

    private suspend fun resolveStreamDeduplicated(trackId: String, quality: String): StreamResolutionResult {
        val normQuality = quality.lowercase()
        val key = "$trackId:$normQuality"

        getCachedStreamEntry(trackId, normQuality)?.let { cached ->
            return StreamResolutionResult(
                url = cached.url,
                format = cached.format,
                codec = "",
                bitrate = 0,
                userAgent = cached.userAgent ?: "",
                itag = null,
                resolver = "CachedUrl"
            )
        }

        while (true) {
            val existing = inFlightResolutions[key]
            if (existing != null) {
                try {
                    return existing.await()
                } catch (e: Exception) {
                    throw e
                }
            }

            val created = CompletableDeferred<StreamResolutionResult>()
            val raced = inFlightResolutions.putIfAbsent(key, created)
            if (raced != null) {
                continue
            }

            try {
                Log.i(TAG, "[DownloadTrace][Resolver] Resolving stream on-device for trackId=$trackId quality=$normQuality")
                val resolved = streamResolver.resolve(trackId, normQuality)
                if (resolved.url.isEmpty()) {
                    throw IOException("Stream resolution returned empty URL for trackId=$trackId")
                }
                cacheStreamUrl(trackId, resolved.url, resolved.format, normQuality, resolved.userAgent)
                Log.i(TAG, "[DownloadTrace][Resolved] Resolved stream on-device for trackId=$trackId format=${resolved.format} bitrate=${resolved.bitrate}")
                created.complete(resolved)
                return resolved
            } catch (t: Throwable) {
                created.completeExceptionally(t)
                throw t
            } finally {
                inFlightResolutions.remove(key, created)
            }
        }
    }

    private fun applyResolvedStream(dataSpec: DataSpec, url: String, userAgent: String?): DataSpec {
        val builder = dataSpec.buildUpon().setUri(Uri.parse(url))
        if (!userAgent.isNullOrBlank()) {
            val headers = HashMap(dataSpec.httpRequestHeaders)
            headers["User-Agent"] = userAgent
            builder.setHttpRequestHeaders(headers)
        }
        return builder.build()
    }

    private val dataSourceFactory: DataSource.Factory by lazy {
        val userAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36"
        val okHttpFactory = OkHttpDataSource.Factory(streamHttpClient).setUserAgent(userAgent)
        val upstreamFactory = ChunkingDataSource.Factory(okHttpFactory, DOWNLOAD_CHUNK_SIZE_BYTES)

        val playerCacheDataSourceFactory = CacheDataSource.Factory()
            .setCache(playerCache)
            .setUpstreamDataSourceFactory(upstreamFactory)
            .setCacheWriteDataSinkFactory(null)
            .setFlags(CacheDataSource.FLAG_IGNORE_CACHE_ON_ERROR)

        ResolvingDataSource.Factory(playerCacheDataSourceFactory) { dataSpec ->
            val mediaId = dataSpec.key ?: error("No media id on DataSpec key")

            // 1. Complete, readable playerCache reuse (must cover full resource & match quality if recorded)
            if (isPlayerCachePlayable(mediaId, currentDownloadQuality, isOnline = true)) {
                Log.i(TAG, "[DownloadTrace][CacheHit] Reusing complete player cache for trackId=$mediaId pos=${dataSpec.position}")
                return@Factory dataSpec
            }

            // 2. Check in-memory stream URL cache
            val cachedEntry = getCachedStreamEntry(mediaId, currentDownloadQuality)
            if (cachedEntry != null) {
                Log.i(TAG, "[DownloadTrace][CacheHit] Using cached stream URL for trackId=$mediaId quality=$currentDownloadQuality")
                return@Factory applyResolvedStream(dataSpec, cachedEntry.url, cachedEntry.userAgent)
            }

            // 3. Deduplicated on-device stream resolution
            val resolved = runBlocking(Dispatchers.IO) {
                resolveStreamDeduplicated(mediaId, currentDownloadQuality)
            }
            applyResolvedStream(dataSpec, resolved.url, resolved.userAgent)
        }
    }

    val downloadNotificationHelper: DownloadNotificationHelper by lazy {
        DownloadNotificationHelper(context, AuraDownloadService.CHANNEL_ID)
    }

    val downloadManager: DownloadManager by lazy {
        DownloadManager(
            context,
            databaseProvider,
            downloadCache,
            dataSourceFactory,
            Executors.newFixedThreadPool(4)
        ).apply {
            maxParallelDownloads = 3
            requirements = Requirements(Requirements.NETWORK)
            addListener(object : DownloadManager.Listener {
                override fun onDownloadChanged(
                    downloadManager: DownloadManager,
                    download: Download,
                    finalException: Exception?
                ) {
                    val trackId = download.request.id
                    val bytesDownloaded = download.bytesDownloaded
                    val contentLength = download.contentLength
                    val percent = computePercent(download)
                    val notMet = downloadManager.notMetRequirements
                    lastNotMetRequirements = notMet
                    val effectiveStateName = getEffectiveStateName(download, notMet)

                    Log.d(TAG, "[DownloadTrace][State] trackId=$trackId state=${download.state} ($effectiveStateName) bytes=$bytesDownloaded total=$contentLength percent=$percent% notMet=$notMet")

                    if (download.state == Download.STATE_FAILED && finalException.isExpiredStreamError()) {
                        Log.w(TAG, "[DownloadTrace][Retry] Invalidating stream URL for trackId=$trackId due to 403/410/416 expired stream error")
                        invalidateStreamUrl(trackId)
                    }

                    if (download.state != Download.STATE_DOWNLOADING) {
                        speedSamples.remove(trackId)
                    }

                    val errorMsg = if (download.state == Download.STATE_FAILED) {
                        classifyError(finalException)
                    } else null

                    emitStateChanged(
                        trackId = trackId,
                        state = download.state,
                        stateName = effectiveStateName,
                        error = errorMsg,
                        notMetRequirements = notMet,
                        bytesDownloaded = bytesDownloaded,
                        totalBytes = contentLength,
                        percentage = percent
                    )
                    updateProgressPollerState(downloadManager)

                    scope.launch {
                        val db = AuraDatabase.getInstance(context)
                        when (download.state) {
                            Download.STATE_COMPLETED -> {
                                Log.i(TAG, "[DownloadTrace][Completed] Download complete for trackId=$trackId bytes=$bytesDownloaded")
                                val lengthToSave = if (contentLength > 0) contentLength else bytesDownloaded

                                val rawData = try { String(download.request.data, Charsets.UTF_8) } catch (_: Exception) { "" }
                                var title = "Unknown Title"
                                var artist = "Unknown Artist"
                                var album: String? = null
                                var albumId: String? = null
                                var artistId: String? = null
                                var duration = 0
                                var artworkUrl: String? = null

                                if (rawData.startsWith("{")) {
                                    try {
                                        val j = org.json.JSONObject(rawData)
                                        title = j.optString("title", title)
                                        artist = j.optString("artist", artist)
                                        album = j.optString("album").takeIf { it.isNotEmpty() }
                                        albumId = j.optString("albumId").takeIf { it.isNotEmpty() }
                                        artistId = j.optString("artistId").takeIf { it.isNotEmpty() }
                                        duration = j.optInt("duration", 0)
                                        artworkUrl = j.optString("artworkUrl").takeIf { it.isNotEmpty() }
                                    } catch (_: Exception) {}
                                } else if (rawData.isNotEmpty()) {
                                    title = rawData
                                }

                                var entity = try { db.trackDao().getById(trackId) } catch (_: Exception) { null }
                                if (entity == null) {
                                    entity = TrackEntity(
                                        id = trackId,
                                        title = title,
                                        artist = artist,
                                        album = album,
                                        albumId = albumId,
                                        artistId = artistId,
                                        duration = duration,
                                        artworkUrl = artworkUrl ?: "https://i.ytimg.com/vi/$trackId/hqdefault.jpg",
                                        isDownloaded = true,
                                        downloadedAt = System.currentTimeMillis(),
                                        contentLength = lengthToSave
                                    )
                                    db.trackDao().upsert(entity)
                                    Log.i(TAG, "[DownloadTrace][Completed] Created missing TrackEntity for trackId=$trackId title='$title' album='$album' albumId='$albumId'")
                                } else {
                                    val updated = entity.copy(
                                        isDownloaded = true,
                                        downloadedAt = System.currentTimeMillis(),
                                        contentLength = lengthToSave,
                                        album = if (entity.album.isNullOrBlank() || entity.album == "Unknown Album") (album ?: entity.album) else entity.album,
                                        albumId = entity.albumId ?: albumId,
                                        artistId = entity.artistId ?: artistId,
                                        artworkUrl = entity.artworkUrl ?: artworkUrl
                                    )
                                    db.trackDao().upsert(updated)
                                    entity = updated
                                }

                                downloadArtworkAsync(trackId, entity.artworkUrl)
                                showDownloadCompletedNotification(trackId, entity.title, entity.artist)
                            }
                            Download.STATE_FAILED -> {
                                Log.w(TAG, "[DownloadTrace][Failed] Download failed for trackId=$trackId: ${finalException?.message}")
                                db.trackDao().updateDownloadStatus(trackId, false, null, null)

                                val rawData = try { String(download.request.data, Charsets.UTF_8) } catch (_: Exception) { "" }
                                var title = "Track"
                                if (rawData.startsWith("{")) {
                                    try {
                                        val j = org.json.JSONObject(rawData)
                                        title = j.optString("title", title)
                                    } catch (_: Exception) {}
                                } else if (rawData.isNotEmpty()) {
                                    title = rawData
                                }
                                showDownloadFailedNotification(trackId, title)
                            }
                            Download.STATE_REMOVING -> {
                                Log.w(TAG, "[DownloadTrace][Removing] Download removed for trackId=$trackId")
                                db.trackDao().updateDownloadStatus(trackId, false, null, null)
                            }
                            else -> {}
                        }
                    }
                }

                override fun onDownloadRemoved(downloadManager: DownloadManager, download: Download) {
                    val trackId = download.request.id
                    Log.i(TAG, "[DownloadTrace] Download removed for trackId=$trackId")
                    songUrlCache.remove(trackId)
                    speedSamples.remove(trackId)
                    lastEmittedStateNames.remove(trackId)
                    lastProgressEmitMs.remove(trackId)
                    lastProgressEmitPct.remove(trackId)
                    emitStateChanged(trackId, Download.STATE_REMOVING, "REMOVED", null, downloadManager.notMetRequirements, 0L, 0L, 0f)
                    updateProgressPollerState(downloadManager)
                    scope.launch {
                        val db = AuraDatabase.getInstance(context)
                        db.trackDao().updateDownloadStatus(trackId, false, null, null)
                    }
                }

                override fun onRequirementsStateChanged(
                    downloadManager: DownloadManager,
                    requirements: Requirements,
                    notMetRequirements: Int
                ) {
                    lastNotMetRequirements = notMetRequirements
                    Log.i(TAG, "[NetworkTrace] onRequirementsStateChanged notMet=$notMetRequirements")
                    for (download in downloadManager.currentDownloads) {
                        if (download.state == Download.STATE_QUEUED || download.state == Download.STATE_RESTARTING) {
                            val trackId = download.request.id
                            val stateName = getEffectiveStateName(download, notMetRequirements)
                            emitStateChanged(
                                trackId = trackId,
                                state = download.state,
                                stateName = stateName,
                                error = null,
                                notMetRequirements = notMetRequirements,
                                bytesDownloaded = download.bytesDownloaded,
                                totalBytes = download.contentLength,
                                percentage = computePercent(download)
                            )
                        }
                    }
                    updateProgressPollerState(downloadManager)
                }

                override fun onWaitingForRequirementsChanged(
                    downloadManager: DownloadManager,
                    waitingForRequirements: Boolean
                ) {
                    Log.i(TAG, "[NetworkTrace] onWaitingForRequirementsChanged waiting=$waitingForRequirements notMet=${downloadManager.notMetRequirements}")
                }
            })
        }
    }

    private var currentDownloadQuality: String = "high"

    fun setDownloadQuality(quality: String) {
        currentDownloadQuality = quality
        Log.i(TAG, "[QualityTrace] Download quality updated to $quality")
    }

    fun getDownloadQuality(): String = currentDownloadQuality

    fun setWifiOnly(wifiOnly: Boolean) {
        val requirements = if (wifiOnly) {
            Requirements(Requirements.NETWORK_UNMETERED)
        } else {
            Requirements(Requirements.NETWORK)
        }
        downloadManager.requirements = requirements
        Log.i(TAG, "[NetworkTrace] DownloadManager requirements updated: wifiOnly=$wifiOnly (requirements=$requirements)")
    }

    fun getNotMetRequirements(): Int = downloadManager.notMetRequirements

    fun addListener(listener: DownloadProgressListener) {
        listeners.add(listener)
    }

    fun removeListener(listener: DownloadProgressListener) {
        listeners.remove(listener)
    }

    private fun computePercent(download: Download): Float {
        return if (download.percentDownloaded != C.PERCENTAGE_UNSET.toFloat()) {
            download.percentDownloaded.coerceIn(0f, 100f)
        } else if (download.contentLength > 0) {
            (download.bytesDownloaded * 100f / download.contentLength).coerceIn(0f, 100f)
        } else {
            0f
        }
    }

    fun getEffectiveStateName(download: Download, notMetRequirements: Int = downloadManager.notMetRequirements): String {
        return when (download.state) {
            Download.STATE_COMPLETED -> "COMPLETED"
            Download.STATE_FAILED -> "FAILED"
            Download.STATE_REMOVING -> "REMOVING"
            Download.STATE_STOPPED -> "PAUSED"
            Download.STATE_DOWNLOADING -> "DOWNLOADING"
            Download.STATE_QUEUED, Download.STATE_RESTARTING -> {
                when {
                    (notMetRequirements and Requirements.NETWORK_UNMETERED) != 0 -> "WAITING_FOR_WIFI"
                    (notMetRequirements and Requirements.NETWORK) != 0 -> "WAITING_FOR_NETWORK"
                    else -> "QUEUED"
                }
            }
            else -> "UNKNOWN"
        }
    }

    private fun emitStateChanged(
        trackId: String,
        state: Int,
        stateName: String,
        error: String?,
        notMetRequirements: Int,
        bytesDownloaded: Long,
        totalBytes: Long,
        percentage: Float
    ) {
        lastEmittedStateNames[trackId] = stateName
        listeners.forEach { listener ->
            listener.onDownloadStateChanged(
                trackId = trackId,
                state = state,
                stateName = stateName,
                error = error,
                notMetRequirements = notMetRequirements,
                bytesDownloaded = bytesDownloaded,
                totalBytes = totalBytes,
                percentage = percentage
            )
        }
    }

    private fun emitProgressThrottled(download: Download, force: Boolean = false) {
        val trackId = download.request.id
        val bytes = download.bytesDownloaded
        val total = download.contentLength
        val percent = computePercent(download)
        val pctInt = percent.toInt()
        val now = System.currentTimeMillis()

        val sample = speedSamples.computeIfAbsent(trackId) {
            SpeedSample(lastBytes = bytes, lastTimeMs = now, smoothedSpeedBps = 0.0)
        }
        val dtMs = now - sample.lastTimeMs
        if (dtMs >= 250L && bytes >= sample.lastBytes) {
            val instantSpeed = ((bytes - sample.lastBytes) * 1000.0) / dtMs
            sample.smoothedSpeedBps = if (sample.smoothedSpeedBps <= 0.0) {
                instantSpeed
            } else {
                sample.smoothedSpeedBps * 0.65 + instantSpeed * 0.35
            }
            sample.lastBytes = bytes
            sample.lastTimeMs = now
        }

        val prevEmitMs = lastProgressEmitMs[trackId] ?: 0L
        val prevPct = lastProgressEmitPct[trackId] ?: -1
        if (!force && (now - prevEmitMs) < PROGRESS_POLL_INTERVAL_MS && pctInt == prevPct) {
            return
        }

        lastProgressEmitMs[trackId] = now
        lastProgressEmitPct[trackId] = pctInt

        val speedBps = sample.smoothedSpeedBps
        val etaSec = if (speedBps > 0.0 && total > bytes) {
            (total - bytes) / speedBps
        } else 0.0

        listeners.forEach { listener ->
            listener.onDownloadProgress(trackId, bytes, total, percent, speedBps, etaSec)
        }
    }

    private fun updateProgressPollerState(dm: DownloadManager) {
        val hasDownloading = dm.currentDownloads.any { it.state == Download.STATE_DOWNLOADING }
        if (hasDownloading) {
            if (progressPollerJob?.isActive == true) return
            progressPollerJob = scope.launch {
                while (isActive) {
                    val active = dm.currentDownloads.filter { it.state == Download.STATE_DOWNLOADING }
                    if (active.isEmpty()) break
                    for (dl in active) {
                        emitProgressThrottled(dl, force = false)
                    }
                    delay(PROGRESS_POLL_INTERVAL_MS)
                }
            }
        } else {
            progressPollerJob?.cancel()
            progressPollerJob = null
        }
    }

    private fun classifyError(t: Throwable?): String {
        if (t == null) return "Download failed"
        var cur: Throwable? = t
        while (cur != null) {
            if (cur is HttpDataSource.InvalidResponseCodeException) {
                return "HTTP ${cur.responseCode}: ${cur.message ?: "Request failed"}"
            }
            cur = cur.cause
        }
        return t.message ?: t.javaClass.simpleName
    }

    fun startDownload(track: TrackEntity) {
        val existing = getDownload(track.id)
        if (existing != null) {
            when (existing.state) {
                Download.STATE_COMPLETED -> {
                    if (isDownloadCompleteAndReadable(track.id)) {
                        Log.i(TAG, "[DownloadTrace] START skipped (already completed & verified) trackId=${track.id}")
                        scope.launch {
                            val db = AuraDatabase.getInstance(context)
                            val existingEntity = db.trackDao().getById(track.id)
                            val len = if (existing.contentLength > 0) existing.contentLength else existing.bytesDownloaded
                            db.trackDao().upsert(
                                (existingEntity ?: track).copy(
                                    isDownloaded = true,
                                    downloadedAt = existingEntity?.downloadedAt ?: System.currentTimeMillis(),
                                    contentLength = existingEntity?.contentLength ?: len
                                )
                            )
                        }
                        emitStateChanged(
                            trackId = track.id,
                            state = Download.STATE_COMPLETED,
                            stateName = "COMPLETED",
                            error = null,
                            notMetRequirements = downloadManager.notMetRequirements,
                            bytesDownloaded = existing.bytesDownloaded,
                            totalBytes = existing.contentLength,
                            percentage = 100f
                        )
                        return
                    }
                }
                Download.STATE_QUEUED,
                Download.STATE_DOWNLOADING,
                Download.STATE_RESTARTING -> {
                    ensureDownloadServiceActive()
                    val stateName = getEffectiveStateName(existing, downloadManager.notMetRequirements)
                    Log.i(TAG, "[DownloadTrace] START idempotent skip (already in state=$stateName) trackId=${track.id}")
                    emitStateChanged(
                        trackId = track.id,
                        state = existing.state,
                        stateName = stateName,
                        error = null,
                        notMetRequirements = downloadManager.notMetRequirements,
                        bytesDownloaded = existing.bytesDownloaded,
                        totalBytes = existing.contentLength,
                        percentage = computePercent(existing)
                    )
                    return
                }
                Download.STATE_STOPPED -> {
                    Log.i(TAG, "[DownloadTrace] START resuming stopped download trackId=${track.id}")
                    resumeDownload(track.id)
                    return
                }
                else -> {
                    // STATE_FAILED / STATE_REMOVING -> allow fresh DownloadService.sendAddDownload
                }
            }
        }

        Log.i(TAG, "[DownloadTrace] START trackId=${track.id} title=${track.title}")
        scope.launch {
            try {
                val db = AuraDatabase.getInstance(context)
                db.trackDao().upsert(track)
            } catch (e: Exception) {
                Log.w(TAG, "[DownloadTrace] TrackEntity upsert failed for ${track.id}: ${e.message}")
            }
        }

        val json = org.json.JSONObject().apply {
            put("id", track.id)
            put("title", track.title)
            put("artist", track.artist)
            put("album", track.album ?: "")
            put("albumId", track.albumId ?: "")
            put("artistId", track.artistId ?: "")
            put("duration", track.duration)
            put("artworkUrl", track.artworkUrl ?: "")
        }.toString()

        val downloadRequest = DownloadRequest.Builder(track.id, Uri.parse("auramusic://track/${track.id}"))
            .setCustomCacheKey(track.id)
            .setData(json.toByteArray(Charsets.UTF_8))
            .build()

        DownloadService.sendAddDownload(
            context,
            AuraDownloadService::class.java,
            downloadRequest,
            false
        )
    }

    // == FIX #4: Local Artwork Support ==

    /**
     * Returns the local artwork file for [trackId] if it exists, is non-empty,
     * and is a valid image file, otherwise returns null.
     */
    fun getLocalArtworkFile(trackId: String): java.io.File? {
        val artworkDir = java.io.File(context.filesDir, "artwork")
        val file = java.io.File(artworkDir, "$trackId.jpg")
        if (!file.exists() || file.length() <= 512) return null
        return try {
            val opts = android.graphics.BitmapFactory.Options().apply { inJustDecodeBounds = true }
            android.graphics.BitmapFactory.decodeFile(file.absolutePath, opts)
            if (opts.outWidth > 0 && opts.outHeight > 0) file else null
        } catch (_: Exception) {
            null
        }
    }

    /**
     * Downloads artwork for [trackId] asynchronously.
     * Tries [artworkUrl], then falls back to YouTube thumbnail URLs.
     * Validates image before persisting to: filesDir/artwork/<trackId>.jpg
     */
    fun downloadArtworkAsync(trackId: String, artworkUrl: String?) {
        scope.launch(Dispatchers.IO) {
            try {
                val artworkDir = java.io.File(context.filesDir, "artwork")
                if (!artworkDir.exists()) artworkDir.mkdirs()
                val destFile = java.io.File(artworkDir, "$trackId.jpg")

                if (destFile.exists() && destFile.length() > 512) {
                    val opts = android.graphics.BitmapFactory.Options().apply { inJustDecodeBounds = true }
                    android.graphics.BitmapFactory.decodeFile(destFile.absolutePath, opts)
                    if (opts.outWidth > 0 && opts.outHeight > 0) {
                        Log.d(TAG, "[ArtworkTrace] Valid artwork already exists for trackId=$trackId — skipping download")
                        return@launch
                    }
                }

                val candidates = mutableListOf<String>()
                if (!artworkUrl.isNullOrBlank()) {
                    candidates.add(artworkUrl)
                }
                candidates.add("https://i.ytimg.com/vi/$trackId/maxresdefault.jpg")
                candidates.add("https://i.ytimg.com/vi/$trackId/hqdefault.jpg")
                candidates.add("https://i.ytimg.com/vi/$trackId/mqdefault.jpg")

                for (candidate in candidates) {
                    try {
                        val url = java.net.URL(candidate)
                        val connection = url.openConnection() as java.net.HttpURLConnection
                        connection.connectTimeout = 10_000
                        connection.readTimeout = 10_000
                        connection.setRequestProperty("User-Agent", "Mozilla/5.0")
                        connection.instanceFollowRedirects = true
                        connection.connect()

                        if (connection.responseCode in 200..299) {
                            val tempFile = java.io.File(artworkDir, "$trackId.tmp")
                            connection.inputStream.use { input ->
                                tempFile.outputStream().use { output -> input.copyTo(output) }
                            }
                            connection.disconnect()

                            if (tempFile.length() > 512) {
                                val opts = android.graphics.BitmapFactory.Options().apply { inJustDecodeBounds = true }
                                android.graphics.BitmapFactory.decodeFile(tempFile.absolutePath, opts)
                                if (opts.outWidth > 0 && opts.outHeight > 0) {
                                    if (destFile.exists()) destFile.delete()
                                    if (tempFile.renameTo(destFile)) {
                                        Log.i(TAG, "[ArtworkTrace] ARTWORK_SAVED trackId=$trackId path=${destFile.absolutePath} bytes=${destFile.length()}")
                                        break
                                    }
                                }
                            }
                            tempFile.delete()
                        } else {
                            connection.disconnect()
                        }
                    } catch (e: Exception) {
                        Log.d(TAG, "[ArtworkTrace] Candidate failed for $trackId url=$candidate: ${e.message}")
                    }
                }
            } catch (e: Exception) {
                Log.w(TAG, "[ArtworkTrace] Artwork download failed for trackId=$trackId: ${e.message}")
            }
        }
    }

    /**
     * Deletes the local artwork file for [trackId] if it exists.
     * Called when a downloaded track is removed.
     */
    fun deleteLocalArtwork(trackId: String) {
        try {
            val artworkDir = java.io.File(context.filesDir, "artwork")
            val file = java.io.File(artworkDir, "$trackId.jpg")
            if (file.exists()) {
                val deleted = file.delete()
                Log.i(TAG, "[ArtworkTrace] ARTWORK_DELETED trackId=$trackId deleted=$deleted")
            }
        } catch (e: Exception) {
            Log.w(TAG, "[ArtworkTrace] Failed to delete local artwork for trackId=$trackId: ${e.message}")
        }
    }
    // == END FIX #4 ==

    private fun canPostNotifications(): Boolean {
        return try {
            NotificationManagerCompat.from(context).areNotificationsEnabled()
        } catch (_: Exception) {
            false
        }
    }

    private fun showDownloadCompletedNotification(trackId: String, title: String, artist: String?) {
        try {
            if (!canPostNotifications()) return
            val notificationManager = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
                ?: return

            // Ensure channel exists
            NotificationUtil.createNotificationChannel(
                context,
                AuraDownloadService.CHANNEL_ID,
                R.string.download_channel_name,
                R.string.download_channel_description,
                NotificationUtil.IMPORTANCE_LOW
            )

            val contentIntent = PendingIntent.getActivity(
                context,
                0,
                Intent(context, MainActivity::class.java).apply {
                    flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
                },
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )

            val message = if (!artist.isNullOrBlank() && artist != "Unknown Artist") {
                "$title • $artist"
            } else {
                title
            }

            val notification = downloadNotificationHelper.buildDownloadCompletedNotification(
                context,
                R.drawable.ic_notification,
                contentIntent,
                message
            )

            // Make completed notification dismissable on tap
            notification.flags = notification.flags or android.app.Notification.FLAG_AUTO_CANCEL

            val notificationId = TERMINAL_NOTIFICATION_ID_OFFSET + ((trackId.hashCode() and 0x7FFFFFFF) % 10000)
            notificationManager.notify(notificationId, notification)
            Log.d(TAG, "[DownloadTrace][Notification] Posted completed notification for trackId=$trackId id=$notificationId")
        } catch (e: SecurityException) {
            Log.d(TAG, "[DownloadTrace][Notification] Notification permission denied; skipping completed notification")
        } catch (e: Exception) {
            Log.w(TAG, "[DownloadTrace][Notification] Failed to show completed notification: ${e.message}")
        }
    }

    private fun showDownloadFailedNotification(trackId: String, title: String) {
        try {
            if (!canPostNotifications()) return
            val notificationManager = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
                ?: return

            // Ensure channel exists
            NotificationUtil.createNotificationChannel(
                context,
                AuraDownloadService.CHANNEL_ID,
                R.string.download_channel_name,
                R.string.download_channel_description,
                NotificationUtil.IMPORTANCE_LOW
            )

            val contentIntent = PendingIntent.getActivity(
                context,
                0,
                Intent(context, MainActivity::class.java).apply {
                    flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
                },
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )

            val notification = downloadNotificationHelper.buildDownloadFailedNotification(
                context,
                R.drawable.ic_notification,
                contentIntent,
                title
            )

            // Make failed notification dismissable on tap
            notification.flags = notification.flags or android.app.Notification.FLAG_AUTO_CANCEL

            val notificationId = TERMINAL_NOTIFICATION_ID_OFFSET + ((trackId.hashCode() and 0x7FFFFFFF) % 10000)
            notificationManager.notify(notificationId, notification)
            Log.d(TAG, "[DownloadTrace][Notification] Posted failed notification for trackId=$trackId id=$notificationId")
        } catch (e: SecurityException) {
            Log.d(TAG, "[DownloadTrace][Notification] Notification permission denied; skipping failed notification")
        } catch (e: Exception) {
            Log.w(TAG, "[DownloadTrace][Notification] Failed to show failed notification: ${e.message}")
        }
    }


    fun removeDownload(trackId: String) {
        Log.i(TAG, "[DownloadTrace] REMOVE trackId=$trackId")
        deleteLocalArtwork(trackId)
        // Media3 sends no event when it has no entry for this track, so clear the record here too.
        // Otherwise the next sync puts the track back in Downloads.
        scope.launch {
            AuraDatabase.getInstance(context).trackDao().updateDownloadStatus(trackId, false, null, null)
        }
        DownloadService.sendRemoveDownload(
            context,
            AuraDownloadService::class.java,
            trackId,
            false
        )
    }

    fun pauseDownload(trackId: String) {
        DownloadService.sendSetStopReason(
            context,
            AuraDownloadService::class.java,
            trackId,
            STOP_REASON_USER_PAUSED,
            false
        )
    }

    fun resumeDownload(trackId: String) {
        DownloadService.sendSetStopReason(
            context,
            AuraDownloadService::class.java,
            trackId,
            Download.STOP_REASON_NONE,
            false
        )
    }

    fun pauseAllDownloads() {
        for (dl in downloadManager.currentDownloads) {
            if (dl.state == Download.STATE_QUEUED ||
                dl.state == Download.STATE_DOWNLOADING ||
                dl.state == Download.STATE_RESTARTING
            ) {
                DownloadService.sendSetStopReason(
                    context,
                    AuraDownloadService::class.java,
                    dl.request.id,
                    STOP_REASON_QUEUE_PAUSED,
                    false
                )
            }
        }
    }

    fun resumeAllDownloads() {
        val cursor = try {
            downloadManager.downloadIndex.getDownloads(Download.STATE_STOPPED)
        } catch (_: Exception) {
            null
        } ?: return
        cursor.use {
            while (it.moveToNext()) {
                val dl = it.download
                if (dl.stopReason == STOP_REASON_QUEUE_PAUSED) {
                    DownloadService.sendSetStopReason(
                        context,
                        AuraDownloadService::class.java,
                        dl.request.id,
                        Download.STOP_REASON_NONE,
                        false
                    )
                }
            }
        }
    }

    /**
     * Media3's DownloadManager constructs with downloadsPaused=true until DownloadService
     * starts. After process restarts with persisted QUEUED/RESTARTING items, ensure the
     * service is started so active/queued downloads resume instead of staying stalled.
     */
    fun ensureDownloadServiceActive() {
        scope.launch(Dispatchers.Main) {
            try {
                val hasPendingActive = downloadManager.currentDownloads.any {
                    it.state == Download.STATE_QUEUED ||
                        it.state == Download.STATE_DOWNLOADING ||
                        it.state == Download.STATE_RESTARTING
                }
                if (downloadManager.downloadsPaused && hasPendingActive) {
                    try {
                        DownloadService.start(context, AuraDownloadService::class.java)
                    } catch (e: Exception) {
                        Log.w(TAG, "[DownloadTrace] DownloadService.start failed ($e); resuming DownloadManager directly")
                        downloadManager.resumeDownloads()
                    }
                }
            } catch (e: Exception) {
                Log.w(TAG, "[DownloadTrace] ensureDownloadServiceActive failed: ${e.message}")
            }
        }
    }

    fun getAllDownloadsSnapshot(): List<DownloadSnapshot> {
        ensureDownloadServiceActive()
        val list = mutableListOf<DownloadSnapshot>()
        val notMet = downloadManager.notMetRequirements
        val cursor = try {
            downloadManager.downloadIndex.getDownloads()
        } catch (_: Exception) {
            null
        } ?: return list
        cursor.use {
            while (it.moveToNext()) {
                val dl = it.download
                list.add(
                    DownloadSnapshot(
                        trackId = dl.request.id,
                        state = dl.state,
                        stateName = getEffectiveStateName(dl, notMet),
                        stopReason = dl.stopReason,
                        failureReason = dl.failureReason,
                        bytesDownloaded = dl.bytesDownloaded,
                        contentLength = dl.contentLength,
                        percentage = computePercent(dl),
                        notMetRequirements = notMet
                    )
                )
            }
        }
        return list
    }

    fun getDownload(trackId: String): Download? {
        return downloadManager.downloadIndex.getDownload(trackId)
    }

    fun isTrackDownloaded(trackId: String): Boolean {
        return isDownloadCompleteAndReadable(trackId)
    }

    fun getPlayableLegacyFile(trackId: String): File? {
        val mp3 = File(context.filesDir, "aura/audio/$trackId.mp3")
        if (mp3.exists() && mp3.isFile && mp3.canRead() && mp3.length() > 0L) return mp3
        val m4a = File(context.filesDir, "aura/audio/$trackId.m4a")
        if (m4a.exists() && m4a.isFile && m4a.canRead() && m4a.length() > 0L) return m4a
        return null
    }

    fun isCacheEntryComplete(
        cache: Cache,
        cacheKey: String,
        expectedLengthHint: Long = C.LENGTH_UNSET.toLong()
    ): Boolean {
        return try {
            val metaLength = ContentMetadata.getContentLength(cache.getContentMetadata(cacheKey))
            val targetLength = if (metaLength > 0L) metaLength else expectedLengthHint
            if (targetLength <= 0L) return false

            if (!cache.isCached(cacheKey, 0L, targetLength)) return false

            val spans = cache.getCachedSpans(cacheKey)
            if (spans.isEmpty()) return false

            var covered = 0L
            for (span in spans.sortedBy { it.position }) {
                if (span.position > covered) {
                    return false
                }
                if (span.position + span.length <= covered) {
                    continue
                }
                val f = span.file
                if (!span.isCached || f == null || !f.exists() || !f.isFile || !f.canRead() || f.length() < span.length) {
                    return false
                }
                covered = maxOf(covered, span.position + span.length)
                if (covered >= targetLength) {
                    return true
                }
            }
            covered >= targetLength
        } catch (e: Exception) {
            Log.w(TAG, "[CacheVerify] Failed verifying cache entry key=$cacheKey: ${e.message}")
            false
        }
    }

    fun isDownloadCompleteAndReadable(trackId: String): Boolean {
        if (getPlayableLegacyFile(trackId) != null) {
            return true
        }
        val dl = try { getDownload(trackId) } catch (_: Exception) { null }
        if (dl != null) {
            if (dl.state != Download.STATE_COMPLETED) {
                return false
            }
            val expectedLen = when {
                dl.contentLength > 0L -> dl.contentLength
                dl.bytesDownloaded > 0L -> dl.bytesDownloaded
                else -> C.LENGTH_UNSET.toLong()
            }
            return isCacheEntryComplete(downloadCache, trackId, expectedLen)
        }
        return isCacheEntryComplete(downloadCache, trackId)
    }

    fun savePlayerCacheMeta(trackId: String, quality: String, itag: Int? = null, format: String? = null) {
        val rep = PlayerCacheRepresentation(
            quality = quality.lowercase(),
            itag = itag,
            format = format,
            cachedAtMs = System.currentTimeMillis()
        )
        playerCacheMeta[trackId] = rep
        try {
            val json = org.json.JSONObject().apply {
                put("quality", rep.quality)
                if (itag != null) put("itag", itag)
                if (format != null) put("format", format)
                put("cachedAtMs", rep.cachedAtMs)
            }.toString()
            playerCacheMetaPrefs.edit().putString(trackId, json).apply()
        } catch (_: Exception) {}
    }

    fun getPlayerCacheMeta(trackId: String): PlayerCacheRepresentation? {
        playerCacheMeta[trackId]?.let { return it }
        val raw = playerCacheMetaPrefs.getString(trackId, null) ?: return null
        return try {
            val j = org.json.JSONObject(raw)
            PlayerCacheRepresentation(
                quality = j.optString("quality", ""),
                itag = if (j.has("itag")) j.optInt("itag") else null,
                format = j.optString("format").takeIf { it.isNotEmpty() },
                cachedAtMs = j.optLong("cachedAtMs", 0L)
            ).also {
                if (it.quality.isNotEmpty()) playerCacheMeta[trackId] = it
            }
        } catch (_: Exception) {
            null
        }
    }

    fun removePlayerCacheMeta(trackId: String) {
        playerCacheMeta.remove(trackId)
        try {
            playerCacheMetaPrefs.edit().remove(trackId).apply()
        } catch (_: Exception) {}
    }

    fun clearAllPlayerCacheMeta() {
        playerCacheMeta.clear()
        try {
            playerCacheMetaPrefs.edit().clear().apply()
        } catch (_: Exception) {}
    }

    fun isPlayerCachePlayable(
        trackId: String,
        requestedQuality: String?,
        isOnline: Boolean
    ): Boolean {
        if (!isCacheEntryComplete(playerCache, trackId)) {
            return false
        }
        if (!isOnline) {
            // Offline: any complete, readable playback cache entry is playable.
            return true
        }
        val meta = getPlayerCacheMeta(trackId)
        if (meta != null && !requestedQuality.isNullOrBlank() && meta.quality.isNotBlank() &&
            !meta.quality.equals(requestedQuality, ignoreCase = true)
        ) {
            Log.i(
                TAG,
                "[QualityTrace] Player cache representation mismatch for trackId=$trackId (cached=${meta.quality}, requested=$requestedQuality); evicting stale entry"
            )
            try {
                playerCache.removeResource(trackId)
            } catch (_: Exception) {}
            removePlayerCacheMeta(trackId)
            return false
        }
        return true
    }

    data class DownloadReconcileResult(
        val checkedCount: Int,
        val repairedCount: Int,
        val missingTrackIds: List<String>,
        val orphanedDownloadCount: Int
    )

    suspend fun reconcileDownloads(): DownloadReconcileResult = withContext(Dispatchers.IO) {
        val db = AuraDatabase.getInstance(context)
        val downloadedTracks = db.trackDao().getDownloadedTracks()
        var repaired = 0
        val missingIds = mutableListOf<String>()
        var orphanedCount = 0

        Log.i("AuraRestore", "[AuraRestore] Download reconciliation started. Inspecting ${downloadedTracks.size} Room records.")

        for (track in downloadedTracks) {
            val isComplete = isDownloadCompleteAndReadable(track.id)

            if (!isComplete) {
                Log.w("AuraRestore", "[AuraRestore] Reconciling missing/incomplete download: trackId=${track.id}")
                db.trackDao().updateDownloadStatus(track.id, false, null, null)
                missingIds.add(track.id)
                repaired++

                try {
                    val media3Download = downloadManager.downloadIndex.getDownload(track.id)
                    if (media3Download != null && media3Download.state == Download.STATE_COMPLETED) {
                        downloadManager.removeDownload(track.id)
                        orphanedCount++
                    }
                } catch (_: Exception) {}
            }
        }

        Log.i(
            "AuraRestore",
            "[AuraRestore] Download reconciliation complete: checked=${downloadedTracks.size}, repaired=$repaired, orphaned=$orphanedCount"
        )

        DownloadReconcileResult(
            checkedCount = downloadedTracks.size,
            repairedCount = repaired,
            missingTrackIds = missingIds,
            orphanedDownloadCount = orphanedCount
        )
    }

    fun cacheStreamUrl(
        videoId: String,
        url: String,
        format: String,
        quality: String? = null,
        userAgent: String? = null
    ) {
        val now = System.currentTimeMillis()
        val cached = CachedStreamUrl(
            url = url,
            format = format,
            client = "UnifiedStreamResolver",
            expiresAtMs = now + (5 * 3600 * 1000L),
            quality = quality,
            userAgent = userAgent?.takeIf { it.isNotBlank() }
        )
        val qKey = quality?.lowercase()
        if (qKey != null) {
            songUrlCache["$videoId:$qKey"] = cached
        }
        songUrlCache[videoId] = cached
        Log.i(TAG, "[DownloadTrace][URL_CACHED] Pre-cached stream URL for trackId=$videoId quality=$quality format=$format")
    }

    fun invalidateStreamUrl(videoId: String) {
        songUrlCache.remove(videoId)
        songUrlCache.keys.filter { it.startsWith("$videoId:") }.forEach {
            songUrlCache.remove(it)
        }
        Log.i(TAG, "[DownloadTrace][URL_INVALIDATED] Explicitly invalidated stream URLs for trackId=$videoId")
    }

    private fun getCachedStreamEntry(videoId: String, quality: String? = null): CachedStreamUrl? {
        val qKey = quality?.lowercase()
        val key = if (qKey != null) "$videoId:$qKey" else videoId
        val cached = songUrlCache[key] ?: if (quality == null) songUrlCache[videoId] else null
        if (cached != null) {
            if (System.currentTimeMillis() < cached.expiresAtMs) {
                // If a specific quality was requested and cached item has quality metadata, ensure they match
                if (quality != null && cached.quality != null && !cached.quality.equals(quality, ignoreCase = true)) {
                    Log.w(TAG, "[QualityTrace] Cached stream quality mismatch: requested=$quality cached=${cached.quality}, bypassing cache")
                    return null
                }
                return cached
            }
            songUrlCache.remove(key)
        }
        return null
    }

    fun getCachedStreamUrl(videoId: String, quality: String? = null): String? {
        return getCachedStreamEntry(videoId, quality)?.url
    }

    private fun Throwable?.isExpiredStreamError(): Boolean {
        var current = this
        while (current != null) {
            if (current is HttpDataSource.InvalidResponseCodeException &&
                (current.responseCode == 403 || current.responseCode == 410 || current.responseCode == 416)
            ) {
                return true
            }
            current = current.cause
        }
        return false
    }

    companion object {
        const val TERMINAL_NOTIFICATION_ID_OFFSET = 3000
        const val STOP_REASON_USER_PAUSED = 1
        const val STOP_REASON_QUEUE_PAUSED = 2

        @Volatile
        private var INSTANCE: DownloadUtil? = null

        fun getInstance(context: Context): DownloadUtil {
            return INSTANCE ?: synchronized(this) {
                INSTANCE ?: DownloadUtil(context.applicationContext).also { INSTANCE = it }
            }
        }

        fun getDownloadCache(context: Context): SimpleCache {
            return getInstance(context).downloadCache
        }
    }
}
