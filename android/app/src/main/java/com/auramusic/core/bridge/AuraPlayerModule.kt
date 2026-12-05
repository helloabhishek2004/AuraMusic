package com.auramusic.core.bridge

import android.app.Activity
import android.app.admin.DevicePolicyManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.view.WindowManager
import com.auramusic.core.botguard.PoTokenManager
import com.auramusic.core.botguard.VisitorDataManager
import com.auramusic.core.db.AuraDatabase
import com.auramusic.core.history.PlaybackHistoryManager
import com.auramusic.core.playback.AuraDeviceAdminReceiver
import com.auramusic.core.playback.AuraPlayer
import com.auramusic.core.playback.AuraPlaybackState
import com.auramusic.core.playback.AuraSleepTimerState
import com.auramusic.core.playback.PlaybackEvent
import com.auramusic.core.playback.TrackMetadata
import com.auramusic.core.stream.AndroidVrStreamResolver
import com.auramusic.core.stream.InnerTubeStreamResolver
import com.auramusic.core.stream.UnifiedStreamResolver
import com.auramusic.core.youtube.AuraYouTubeEngine
import com.facebook.react.bridge.*
import com.facebook.react.modules.core.DeviceEventManagerModule
import kotlinx.coroutines.*

class AuraPlayerModule(reactContext: ReactApplicationContext) : ReactContextBaseJavaModule(reactContext) {
    override fun getName() = "AuraPlayerModule"

    private val streamResolver by lazy { UnifiedStreamResolver.getInstance(reactApplicationContext) }
    private val player by lazy { AuraPlayer.getInstance(reactApplicationContext, streamResolver) }
    private val database by lazy { AuraDatabase.getInstance(reactApplicationContext) }
    private val historyManager by lazy { PlaybackHistoryManager(database) }

    private val moduleScope = CoroutineScope(Dispatchers.Main + SupervisorJob())


    private var isListening = false
    private val mainHandler = Handler(Looper.getMainLooper())
    private var pendingAdminPromise: Promise? = null
    private val REQUEST_CODE_DEVICE_ADMIN = 7101

    private val activityEventListener = object : BaseActivityEventListener() {
        override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
            if (requestCode == REQUEST_CODE_DEVICE_ADMIN) {
                val granted = player.isScreenOffPermissionGranted()
                if (granted) {
                    player.setSleepTimerTurnOffScreen(true)
                } else {
                    player.setSleepTimerTurnOffScreen(false)
                }
                pendingAdminPromise?.resolve(granted)
                pendingAdminPromise = null
            }
        }
    }

    init {
        reactApplicationContext.addActivityEventListener(activityEventListener)
    }

    private fun ensureListeners() {
        if (isListening) return
        isListening = true

        player.addStateListener { state ->
            sendEvent("onPlaybackStateChanged", Arguments.createMap().apply {
                putBoolean("isPlaying", state.isPlaying)
                putString("currentTrackId", state.currentTrackId)
                putInt("currentMediaIndex", state.currentMediaIndex)
                putDouble("positionMs", state.positionMs.toDouble())
                putDouble("durationMs", state.durationMs.toDouble())
                putBoolean("isBuffering", state.isBuffering)
                putString("error", state.error)
            })
        }

        player.addEventListener { event, trackId ->
            historyManager.onPlaybackEvent(event, trackId)
            sendEvent("onTrackChanged", Arguments.createMap().apply {
                putString("event", event.name)
                putString("trackId", trackId)
            })
        }

        player.addLikeToggleListener { trackId, isLiked ->
            val map = Arguments.createMap().apply {
                putString("trackId", trackId)
                putBoolean("isLiked", isLiked)
            }
            sendEvent("onNotificationLikeToggled", map)
        }

        player.addSleepTimerListener { timerState ->
            if (timerState.reason == "expired") {
                reactApplicationContext.currentActivity?.let { act ->
                    act.runOnUiThread {
                        try {
                            act.window?.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                        } catch (_: Exception) {}
                    }
                }
            }
            sendEvent("onSleepTimerChanged", sleepTimerToMap(timerState))
        }
        sendEvent("onSleepTimerChanged", sleepTimerToMap(player.getSleepTimerState("sync")))
    }

    private fun sleepTimerToMap(state: AuraSleepTimerState): WritableMap {
        return Arguments.createMap().apply {
            putBoolean("active", state.active)
            putString("mode", state.mode)
            putDouble("durationMs", state.durationMs.toDouble())
            putDouble("remainingMs", state.remainingMs.toDouble())
            putDouble("endAtEpochMs", state.endAtEpochMs.toDouble())
            putString("reason", state.reason)
            putBoolean("turnOffScreen", state.turnOffScreen)
            putBoolean("screenOffPermissionGranted", state.screenOffPermissionGranted)
        }
    }

    @ReactMethod
    fun playTrack(videoId: String, localUrl: String? = null) {
        mainHandler.post {
            ensureListeners()
            player.playTrack(videoId, localUrl)
        }
    }

    @ReactMethod
    fun pause() {
        mainHandler.post { player.pause() }
    }

    @ReactMethod
    fun resume() {
        mainHandler.post { player.resume() }
    }

    @ReactMethod
    fun seekTo(positionMs: Double) {
        mainHandler.post { player.seekTo(positionMs.toLong()) }
    }

    @ReactMethod
    fun skipNext() {
        mainHandler.post { player.skipNext() }
    }

    @ReactMethod
    fun skipPrevious() {
        mainHandler.post { player.skipPrevious() }
    }
    
    @ReactMethod
    fun saveTrackMetadata(id: String, title: String, artist: String, album: String?, duration: Int, artworkUrl: String?) {
        historyManager.saveTrackMetadata(id, title, artist, album, duration, artworkUrl)
        mainHandler.post {
            player.saveTrackMetadata(id, title, artist, album, duration, artworkUrl)
        }
    }

    @ReactMethod
    fun saveTracksMetadata(tracks: ReadableArray) {
        val metaList = mutableListOf<TrackMetadata>()
        for (i in 0 until tracks.size()) {
            val map = tracks.getMap(i) ?: continue
            val id = if (map.hasKey("id")) map.getString("id") ?: "" else ""
            if (id.isEmpty()) continue
            val title = if (map.hasKey("title")) map.getString("title") ?: id else id
            val artist = if (map.hasKey("artist")) map.getString("artist") ?: "Unknown Artist" else "Unknown Artist"
            val album = if (map.hasKey("album")) map.getString("album") else null
            val duration = if (map.hasKey("duration")) map.getInt("duration") else 240
            val artworkUrl = if (map.hasKey("artworkUrl")) map.getString("artworkUrl") else (if (map.hasKey("art")) map.getString("art") else null)

            historyManager.saveTrackMetadata(id, title, artist, album, duration, artworkUrl)
            metaList.add(TrackMetadata(id, title, artist, album, duration, artworkUrl))
        }
        if (metaList.isNotEmpty()) {
            mainHandler.post {
                player.saveTracksMetadata(metaList)
            }
        }
    }

    @ReactMethod
    fun setQueue(trackIds: ReadableArray) {
        val ids = mutableListOf<String>()
        for (i in 0 until trackIds.size()) {
            trackIds.getString(i)?.let { ids.add(it) }
        }
        mainHandler.post { player.setQueue(ids) }
    }

    @ReactMethod
    fun appendQueue(trackIds: ReadableArray) {
        val ids = mutableListOf<String>()
        for (i in 0 until trackIds.size()) {
            trackIds.getString(i)?.let { ids.add(it) }
        }
        mainHandler.post { player.appendQueue(ids) }
    }

    @ReactMethod
    fun setRepeatMode(mode: String) {
        mainHandler.post { player.setRepeatMode(mode) }
    }

    @ReactMethod
    fun setTrackLiked(trackId: String, isLiked: Boolean) {
        mainHandler.post {
            player.setTrackLiked(trackId, isLiked)
        }
    }

    @ReactMethod
    fun syncLikedTrackIds(trackIds: ReadableArray) {
        val ids = mutableListOf<String>()
        for (i in 0 until trackIds.size()) {
            trackIds.getString(i)?.let { ids.add(it) }
        }
        mainHandler.post {
            player.syncLikedTrackIds(ids)
        }
    }

    @ReactMethod
    fun setVolume(volume: Double) {
        mainHandler.post { player.setVolume(volume.toFloat()) }
    }

    @ReactMethod
    fun stop() {
        mainHandler.post { player.stop() }
    }

    @ReactMethod
    fun getState(promise: Promise) {
        mainHandler.post {
            val state = player.getState()
            val map = Arguments.createMap().apply {
                putBoolean("isPlaying", state.isPlaying)
                putString("currentTrackId", state.currentTrackId)
                putDouble("positionMs", state.positionMs.toDouble())
                putDouble("durationMs", state.durationMs.toDouble())
                putBoolean("isBuffering", state.isBuffering)
                putString("error", state.error)
            }
            promise.resolve(map)
        }
    }

    @ReactMethod
    fun clearNativeCache(promise: Promise) {
        moduleScope.launch(Dispatchers.IO) {
            try {
                val deletedBytes = AuraPlayer.clearMediaCache(reactApplicationContext)
                withContext(Dispatchers.Main) {
                    val map = Arguments.createMap().apply {
                        putBoolean("success", true)
                        putDouble("deletedBytes", deletedBytes.toDouble())
                    }
                    promise.resolve(map)
                }
            } catch (e: Exception) {
                withContext(Dispatchers.Main) {
                    promise.reject("CLEAR_CACHE_ERROR", e.message, e)
                }
            }
        }
    }

    @ReactMethod
    fun setStreamingQuality(quality: String, promise: Promise) {
        mainHandler.post {
            try {
                player.setStreamingQuality(quality)
                promise.resolve(true)
            } catch (e: Exception) {
                promise.reject("SET_QUALITY_ERROR", e.message, e)
            }
        }
    }

    @ReactMethod
    fun setStreamingQualityConfig(wifiQuality: String, cellularQuality: String, promise: Promise) {
        mainHandler.post {
            try {
                player.setStreamingQualityConfig(wifiQuality, cellularQuality)
                promise.resolve(true)
            } catch (e: Exception) {
                promise.reject("SET_QUALITY_CONFIG_ERROR", e.message, e)
            }
        }
    }

    @ReactMethod
    fun setCacheLimit(bytes: Double, promise: Promise) {
        try {
            AuraPlayer.setCacheLimit(reactApplicationContext, bytes.toLong())
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("SET_CACHE_LIMIT_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun getAudioSessionId(promise: Promise) {
        mainHandler.post {
            try {
                val sessionId = player.getAudioSessionId()
                promise.resolve(sessionId)
            } catch (e: Exception) {
                promise.reject("GET_SESSION_ERROR", e.message, e)
            }
        }
    }

    @ReactMethod
    fun setNormalizeVolume(enabled: Boolean, promise: Promise) {
        mainHandler.post {
            try {
                player.setNormalizeVolume(enabled)
                promise.resolve(true)
            } catch (e: Exception) {
                promise.reject("ERR_NORMALIZE_VOLUME", e.message, e)
            }
        }
    }

    @ReactMethod
    fun openSystemEqualizer(promise: Promise) {
        mainHandler.post {
            try {
                val opened = player.openSystemEqualizer()
                promise.resolve(opened)
            } catch (e: Exception) {
                promise.reject("ERR_SYS_EQ", e.message, e)
            }
        }
    }

    @ReactMethod
    fun setSleepTimer(durationMs: Double, promise: Promise) {
        ensureListeners()
        mainHandler.post {
            try {
                val state = player.setSleepTimer(durationMs.toLong())
                promise.resolve(sleepTimerToMap(state))
            } catch (e: Exception) {
                promise.reject("ERR_SLEEP_TIMER_SET", e.message, e)
            }
        }
    }

    @ReactMethod
    fun setSleepTimerEndOfTrack(promise: Promise) {
        ensureListeners()
        mainHandler.post {
            try {
                val state = player.setSleepTimerEndOfTrack()
                promise.resolve(sleepTimerToMap(state))
            } catch (e: Exception) {
                promise.reject("ERR_SLEEP_TIMER_EOT", e.message, e)
            }
        }
    }

    @ReactMethod
    fun cancelSleepTimer(promise: Promise) {
        ensureListeners()
        mainHandler.post {
            try {
                val state = player.cancelSleepTimer()
                promise.resolve(sleepTimerToMap(state))
            } catch (e: Exception) {
                promise.reject("ERR_SLEEP_TIMER_CANCEL", e.message, e)
            }
        }
    }

    @ReactMethod
    fun getSleepTimerState(promise: Promise) {
        ensureListeners()
        mainHandler.post {
            try {
                val state = player.getSleepTimerState("sync")
                promise.resolve(sleepTimerToMap(state))
            } catch (e: Exception) {
                promise.reject("ERR_SLEEP_TIMER_GET", e.message, e)
            }
        }
    }

    @ReactMethod
    fun setSleepTimerTurnOffScreen(enabled: Boolean, promise: Promise) {
        ensureListeners()
        mainHandler.post {
            try {
                val state = player.setSleepTimerTurnOffScreen(enabled)
                promise.resolve(sleepTimerToMap(state))
            } catch (e: Exception) {
                promise.reject("ERR_SLEEP_TIMER_SCREEN", e.message, e)
            }
        }
    }

    @ReactMethod
    fun requestScreenOffPermission(promise: Promise) {
        ensureListeners()
        if (player.isScreenOffPermissionGranted()) {
            mainHandler.post {
                player.setSleepTimerTurnOffScreen(true)
                promise.resolve(true)
            }
            return
        }

        val activity = reactApplicationContext.currentActivity
        if (activity == null) {
            promise.resolve(false)
            return
        }

        pendingAdminPromise?.resolve(false)
        pendingAdminPromise = promise

        try {
            val intent = Intent(DevicePolicyManager.ACTION_ADD_DEVICE_ADMIN).apply {
                putExtra(
                    DevicePolicyManager.EXTRA_DEVICE_ADMIN,
                    ComponentName(reactApplicationContext, AuraDeviceAdminReceiver::class.java)
                )
                putExtra(
                    DevicePolicyManager.EXTRA_ADD_EXPLANATION,
                    "Allow AuraMusic Sleep Timer to turn off and lock the screen when playback stops."
                )
            }
            activity.startActivityForResult(intent, REQUEST_CODE_DEVICE_ADMIN)
        } catch (e: Exception) {
            pendingAdminPromise = null
            promise.reject("ERR_SCREEN_OFF_PERM", e.message, e)
        }
    }

    private fun sendEvent(eventName: String, params: WritableMap) {
        reactApplicationContext
            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit(eventName, params)
    }
}

