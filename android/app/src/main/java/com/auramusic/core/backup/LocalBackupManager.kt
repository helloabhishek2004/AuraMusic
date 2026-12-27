package com.auramusic.core.backup

import android.content.ContentResolver
import android.content.ContentValues
import android.content.Context
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.util.Log
import androidx.room.withTransaction
import com.auramusic.core.db.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.InputStream
import java.security.MessageDigest
import java.text.SimpleDateFormat
import java.util.*

private const val TAG = "LocalBackupManager"
private const val APP_DOCS_SUBDIR = "AuraMusic"
private const val BACKUP_FILE_NAME = "backup.json"
private const val PREVIOUS_FILE_NAME = "previous-$BACKUP_FILE_NAME"
private const val PREVIOUS_KEEP_MS = 24 * 60 * 60 * 1000L
private const val SCHEMA_VERSION = 1

data class BackupMetadata(
    val exists: Boolean,
    val schemaVersion: Int = 0,
    val exportedAt: String = "",
    val timestamp: Long = 0L,
    val appVersion: String = "",
    val songCount: Int = 0,
    val playlistCount: Int = 0,
    val historyCount: Int = 0,
    val hasSettings: Boolean = false,
    val fileSize: Long = 0L,
    val checksumValid: Boolean = false,
    val uriString: String? = null,
    val permissionRequired: Boolean = false
)

data class ImportResult(
    val success: Boolean,
    val message: String,
    val clientSettingsJson: String? = null,
    val permissionRequired: Boolean = false
)

class LocalBackupManager(private val context: Context) {

    private val contentResolver: ContentResolver get() = context.contentResolver
    private val database: AuraDatabase by lazy { AuraDatabase.getInstance(context) }

    /**
     * Compute SHA-256 hash of a string.
     */
    private fun sha256(input: String): String {
        val digest = MessageDigest.getInstance("SHA-256")
        val bytes = digest.digest(input.toByteArray(Charsets.UTF_8))
        return bytes.joinToString("") { "%02x".format(it) }
    }

    /**
     * Formats current time as ISO 8601 string.
     */
    private fun nowIso(): String {
        val sdf = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
        sdf.timeZone = TimeZone.getTimeZone("UTC")
        return sdf.format(Date())
    }

    /**
     * Resolves the app version safely.
     */
    private fun getAppVersion(): String {
        return try {
            val pInfo = context.packageManager.getPackageInfo(context.packageName, 0)
            pInfo.versionName.orEmpty()
        } catch (_: Exception) {
            ""
        }
    }

    /**
     * Scans for Documents/AuraMusic/backup.json using MediaStore on API 29+ or File on API < 29.
     * Returns BackupMetadata if found and readable, or empty metadata if not.
     */
    suspend fun checkForBackup(): BackupMetadata = withContext(Dispatchers.IO) {
        try {
            val docsDir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOCUMENTS)
            val auraDir = File(docsDir, APP_DOCS_SUBDIR)
            val backupFile = File(auraDir, BACKUP_FILE_NAME)

            val opened = openBestBackup()
            if (opened == null) {
                if (backupFile.exists() && backupFile.length() > 0) {
                    Log.i(TAG, "[checkForBackup] Backup file exists at ${backupFile.absolutePath} but direct access requires permission.")
                    return@withContext BackupMetadata(
                        exists = true,
                        hasSettings = true,
                        fileSize = backupFile.length(),
                        permissionRequired = true,
                        uriString = backupFile.absolutePath
                    )
                }
                return@withContext BackupMetadata(exists = false)
            }

            val (content, fileSize, uriString) = opened
            val root = JSONObject(content)
            val schemaVersion = root.optInt("schemaVersion", 1)
            val exportedAt = root.optString("exportedAt", "")
            val appVersion = root.optString("appVersion", "")
            val declaredChecksum = root.optString("checksum", "")

            // Validate checksum over data string
            val dataObj = root.optJSONObject("data")
            val computedChecksum = if (dataObj != null) sha256(dataObj.toString()) else ""
            val checksumValid = declaredChecksum.isNotEmpty() && declaredChecksum == computedChecksum

            var songCount = 0
            var playlistCount = 0
            var historyCount = 0
            var hasSettings = false

            if (dataObj != null) {
                val likedSongs = dataObj.optJSONArray("likedSongs")
                val allTracks = dataObj.optJSONArray("tracks")
                val likedIdsCount = dataObj.optJSONObject("clientPayload")?.optJSONObject("likedTrackIds")?.length() ?: 0
                songCount = maxOf(likedSongs?.length() ?: allTracks?.length() ?: 0, likedIdsCount)

                val playlists = dataObj.optJSONArray("playlists")
                playlistCount = playlists?.length() ?: 0

                val history = dataObj.optJSONArray("history")
                historyCount = history?.length() ?: 0

                hasSettings = dataObj.has("settings") || dataObj.has("userPreferences")
            }

            val timestamp = try {
                val sdf = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
                sdf.timeZone = TimeZone.getTimeZone("UTC")
                sdf.parse(exportedAt)?.time ?: 0L
            } catch (_: Exception) {
                0L
            }

            Log.i(TAG, "[checkForBackup] Found valid backup: songs=$songCount, playlists=$playlistCount, checksumValid=$checksumValid")

            BackupMetadata(
                exists = true,
                schemaVersion = schemaVersion,
                exportedAt = exportedAt,
                timestamp = timestamp,
                appVersion = appVersion,
                songCount = songCount,
                playlistCount = playlistCount,
                historyCount = historyCount,
                hasSettings = hasSettings,
                fileSize = fileSize,
                checksumValid = checksumValid,
                uriString = uriString,
                permissionRequired = false
            )
        } catch (e: Exception) {
            Log.w(TAG, "[checkForBackup] Error scanning for backup: ${e.message}")
            BackupMetadata(exists = false)
        }
    }

    private data class OpenedBackup(val content: String, val size: Long, val uri: String, val name: String)

    private fun isIntact(content: String): Boolean = try {
        val root = JSONObject(content)
        val data = root.optJSONObject("data")
        data != null && root.optString("checksum") == sha256(data.toString())
    } catch (_: Exception) {
        false
    }

    /**
     * Reads the newest backup that is whole: backup.json, then one that was being written,
     * then the previous one. A damaged file is returned only when nothing better exists.
     */
    private fun openBestBackup(): OpenedBackup? {
        var damaged: OpenedBackup? = null
        for (name in listOf(BACKUP_FILE_NAME, stagingBackupFileName(), PREVIOUS_FILE_NAME)) {
            val (stream, size, uri) = openBackupInputStream(name) ?: continue
            val content = try {
                stream.bufferedReader(Charsets.UTF_8).use { it.readText() }
            } catch (e: Exception) {
                Log.w(TAG, "[openBestBackup] Could not read $name: ${e.message}")
                continue
            }
            if (content.isBlank()) continue
            val opened = OpenedBackup(content, size, uri, name)
            if (isIntact(content)) return opened
            Log.w(TAG, "[openBestBackup] $name is damaged, trying an older one")
            if (damaged == null) damaged = opened
        }
        return damaged
    }

    /**
     * Opens an InputStream for one backup file from Scoped Storage / Documents.
     */
    private fun openBackupInputStream(targetName: String): Triple<InputStream, Long, String>? {
        val docsDir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOCUMENTS)
        val auraDir = File(docsDir, APP_DOCS_SUBDIR)
        val backupFile = File(auraDir, targetName)

        // Trigger media scan so MediaStore can discover externally placed / reinstalled files
        if (backupFile.exists()) {
            try {
                MediaScannerConnection.scanFile(context, arrayOf(backupFile.absolutePath), null, null)
            } catch (_: Exception) {}
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val projection = arrayOf(
                MediaStore.MediaColumns._ID,
                MediaStore.MediaColumns.DISPLAY_NAME,
                MediaStore.MediaColumns.SIZE,
                MediaStore.MediaColumns.RELATIVE_PATH
            )
            val selection = "${MediaStore.MediaColumns.DISPLAY_NAME} = ? AND ${MediaStore.MediaColumns.IS_PENDING} = 0"
            val selectionArgs = arrayOf(targetName)

            val volumeUris = listOf(
                MediaStore.Files.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY),
                MediaStore.Files.getContentUri(MediaStore.VOLUME_EXTERNAL)
            )

            run {
                for (queryUri in volumeUris) {
                    try {
                        contentResolver.query(queryUri, projection, selection, selectionArgs, "${MediaStore.MediaColumns.DATE_MODIFIED} DESC")?.use { cursor ->
                            val relPathIdx = cursor.getColumnIndex(MediaStore.MediaColumns.RELATIVE_PATH)
                            val nameIdx = cursor.getColumnIndex(MediaStore.MediaColumns.DISPLAY_NAME)
                            while (cursor.moveToNext()) {
                                val name = if (nameIdx >= 0) cursor.getString(nameIdx) ?: "" else ""
                                if (name != targetName) continue
                                val relPath = if (relPathIdx >= 0) cursor.getString(relPathIdx) ?: "" else ""
                                if (relPath.contains(APP_DOCS_SUBDIR, ignoreCase = true) || relPath.contains("Documents", ignoreCase = true)) {
                                    val id = cursor.getLong(cursor.getColumnIndexOrThrow(MediaStore.MediaColumns._ID))
                                    val size = cursor.getLong(cursor.getColumnIndexOrThrow(MediaStore.MediaColumns.SIZE))
                                    val fileUri = Uri.withAppendedPath(queryUri, id.toString())
                                    try {
                                        val stream = contentResolver.openInputStream(fileUri)
                                        if (stream != null) {
                                            Log.i(TAG, "[openBackupInputStream] Opened backup via MediaStore URI ($targetName): $fileUri")
                                            return Triple(stream, size, fileUri.toString())
                                        }
                                    } catch (se: Exception) {
                                        Log.w(TAG, "[openBackupInputStream] MediaStore openInputStream failed for $fileUri: ${se.message}")
                                    }
                                }
                            }
                        }
                    } catch (e: Exception) {
                        Log.w(TAG, "[openBackupInputStream] MediaStore query failed on $queryUri: ${e.message}")
                    }
                }
            }
        }

        // Direct File access (granted via MANAGE_EXTERNAL_STORAGE, API <= 29, or direct access)
        try {
            if (backupFile.exists() && backupFile.length() > 0) {
                val fis = FileInputStream(backupFile)
                Log.i(TAG, "[openBackupInputStream] Opened backup directly from file: ${backupFile.absolutePath}")
                return Triple(fis, backupFile.length(), backupFile.absolutePath)
            }
        } catch (e: Exception) {
            Log.w(TAG, "[openBackupInputStream] Direct file access denied: ${e.message}")
        }

        return null
    }

    /**
     * Exports Room DB and User Preferences to Documents/AuraMusic/backup.json
     * with atomic file writing and SHA-256 verification.
     */
    suspend fun exportBackup(clientSettingsJson: String? = null): BackupMetadata = withContext(Dispatchers.IO) {
        Log.i(TAG, "[exportBackup] Starting local scoped storage backup...")

        // 1. Gather all database entities (metadata only, no media binaries)
        val trackDao = database.trackDao()
        val playlistDao = database.playlistDao()
        val historyDao = database.historyDao()

        val tracks = trackDao.getAllTracks()
        val playlists = playlistDao.getAllPlaylists()
        val historyEntries = historyDao.getAllHistory()

        val tracksArray = JSONArray()
        val likedSongsArray = JSONArray()
        for (t in tracks) {
            val trackJson = JSONObject().apply {
                put("id", t.id)
                put("title", t.title)
                put("artist", t.artist)
                put("album", t.album ?: "")
                put("albumId", t.albumId ?: "")
                put("artistId", t.artistId ?: "")
                put("duration", t.duration)
                put("artworkUrl", t.artworkUrl ?: "")
                put("createdAt", t.createdAt)
                put("lastPlayedAt", t.lastPlayedAt ?: 0L)
                put("playCount", t.playCount)
                put("isDownloaded", false) // Never restore download state blindly
            }
            tracksArray.put(trackJson)
        }

        val playlistsArray = JSONArray()
        for (p in playlists) {
            val pJson = JSONObject().apply {
                put("id", p.id)
                put("title", p.title)
                put("description", p.description ?: "")
                put("mood", p.mood ?: "")
                put("coverArt", p.coverArt ?: "")
                put("createdAt", p.createdAt)
                put("updatedAt", p.updatedAt)
                put("pinned", p.pinned)
                put("liked", p.liked)
                put("gradientPrimary", p.gradientPrimary ?: "")
                put("gradientSecondary", p.gradientSecondary ?: "")

                val trackDetails = playlistDao.getPlaylistTracksWithDetails(p.id)
                val tracksInPlaylist = JSONArray()
                for (td in trackDetails) {
                    val cr = td.crossRef
                    val t = td.track
                    val ptJson = JSONObject().apply {
                        put("trackId", cr.trackId)
                        put("position", cr.position)
                        put("addedAt", cr.addedAt)
                        if (t != null) {
                            put("title", t.title)
                            put("artist", t.artist)
                            put("album", t.album ?: "")
                            put("artworkUrl", t.artworkUrl ?: "")
                            put("duration", t.duration)
                        }
                    }
                    tracksInPlaylist.put(ptJson)
                }
                put("tracks", tracksInPlaylist)
            }
            playlistsArray.put(pJson)
        }

        val historyArray = JSONArray()
        for (h in historyEntries) {
            val hJson = JSONObject().apply {
                put("id", h.id)
                put("trackId", h.trackId)
                put("timestamp", h.timestamp)
                put("listenDuration", h.listenDuration)
                put("completed", h.completed)
                put("skipped", h.skipped)
            }
            historyArray.put(hJson)
        }

        // SharedPreferences settings (strictly excluding any credential/token keys)
        val prefs = context.getSharedPreferences("aura_player_prefs", Context.MODE_PRIVATE)
        val prefsJson = JSONObject()
        prefs.all.forEach { (k, v) ->
            if (v != null && !isSensitivePreferenceKey(k)) {
                prefsJson.put(k, v)
            }
        }

        // Parse any additional client settings passed from React Native (e.g., Zustand store states)
        val mergedSettings = if (!clientSettingsJson.isNullOrBlank()) {
            try {
                val clientObj = JSONObject(clientSettingsJson)
                // Merge prefs (defensively skipping credential/token keys)
                val keys = clientObj.keys()
                while (keys.hasNext()) {
                    val k = keys.next()
                    if (!isSensitivePreferenceKey(k)) {
                        prefsJson.put(k, clientObj.get(k))
                    }
                }
                prefsJson
            } catch (_: Exception) {
                prefsJson
            }
        } else {
            prefsJson
        }

        val clientPayloadObj = if (!clientSettingsJson.isNullOrBlank()) {
            try { JSONObject(clientSettingsJson) } catch (_: Exception) { null }
        } else null
        val likedIdsCount = clientPayloadObj?.optJSONObject("likedTrackIds")?.length() ?: 0
        val effectiveSongCount = maxOf(tracks.size, likedIdsCount)

        // 2. Assemble Data Object
        val dataObject = JSONObject().apply {
            put("tracks", tracksArray)
            put("playlists", playlistsArray)
            put("history", historyArray)
            put("settings", mergedSettings)
            if (clientPayloadObj != null) {
                put("clientPayload", clientPayloadObj)
            }
        }

        val dataString = dataObject.toString()
        val checksum = sha256(dataString)
        val exportedAt = nowIso()
        val appVersion = getAppVersion()

        // 3. Assemble Root Payload
        val rootPayload = JSONObject().apply {
            put("schemaVersion", SCHEMA_VERSION)
            put("exportedAt", exportedAt)
            put("appVersion", appVersion)
            put("checksum", checksum)
            put("data", dataObject)
        }

        val fullPayloadString = rootPayload.toString(2)
        val payloadBytes = fullPayloadString.toByteArray(Charsets.UTF_8)

        // 4. Atomic Write to Documents/AuraMusic/backup.json
        writePayloadToDocuments(payloadBytes)

        Log.i(TAG, "[exportBackup] Backup export successful. Size: ${payloadBytes.size} bytes. Tracks: ${tracks.size}, Playlists: ${playlists.size}")

        BackupMetadata(
            exists = true,
            schemaVersion = SCHEMA_VERSION,
            exportedAt = exportedAt,
            timestamp = System.currentTimeMillis(),
            appVersion = appVersion,
            songCount = effectiveSongCount,
            playlistCount = playlists.size,
            historyCount = historyEntries.size,
            hasSettings = true,
            fileSize = payloadBytes.size.toLong(),
            checksumValid = true
        )
    }

    private fun isSensitivePreferenceKey(key: String): Boolean {
        val normalized = key.lowercase(Locale.US)
        return normalized.contains("token") ||
            normalized.contains("secret") ||
            normalized.contains("password") ||
            normalized.contains("cookie") ||
            normalized.contains("credential") ||
            normalized.contains("oauth") ||
            normalized.contains("auth_") ||
            normalized == "auth"
    }

    private fun stagingBackupFileName(): String {
        val base = if (BACKUP_FILE_NAME.endsWith(".json", ignoreCase = true)) {
            BACKUP_FILE_NAME.dropLast(5)
        } else {
            BACKUP_FILE_NAME
        }
        return "$base.staging.json"
    }

    private fun findMediaStoreUris(displayName: String): List<Uri> {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return emptyList()
        val projection = arrayOf(MediaStore.MediaColumns._ID, MediaStore.MediaColumns.RELATIVE_PATH)
        val selection = "${MediaStore.MediaColumns.DISPLAY_NAME} = ? AND ${MediaStore.MediaColumns.RELATIVE_PATH} LIKE ?"
        val selectionArgs = arrayOf(displayName, "%$APP_DOCS_SUBDIR%")
        val queryUri = MediaStore.Files.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
        val result = mutableListOf<Uri>()
        contentResolver.query(queryUri, projection, selection, selectionArgs, "${MediaStore.MediaColumns.DATE_MODIFIED} DESC")?.use { cursor ->
            while (cursor.moveToNext()) {
                val id = cursor.getLong(cursor.getColumnIndexOrThrow(MediaStore.MediaColumns._ID))
                result.add(Uri.withAppendedPath(queryUri, id.toString()))
            }
        }
        return result
    }

    private fun sizeAndAge(uri: Uri): Pair<Long, Long> {
        val projection = arrayOf(MediaStore.MediaColumns.SIZE, MediaStore.MediaColumns.DATE_MODIFIED)
        contentResolver.query(uri, projection, null, null, null)?.use { cursor ->
            if (cursor.moveToFirst()) {
                return Pair(cursor.getLong(0), System.currentTimeMillis() - cursor.getLong(1) * 1000L)
            }
        }
        return Pair(0L, Long.MAX_VALUE)
    }

    /**
     * One older backup is kept beside the newest one. It moves on once a day, or at once when the
     * library suddenly shrinks, and is never swapped for one that holds far less.
     */
    private fun shouldKeep(oldSize: Long, newSize: Long, previousSize: Long, previousAge: Long): Boolean = when {
        oldSize <= 0L -> false
        previousSize <= 0L -> true
        previousSize > oldSize * 2 -> false
        oldSize > newSize * 2 -> true
        else -> previousAge > PREVIOUS_KEEP_MS
    }

    private fun keepAsPrevious(oldUri: Uri?, newSize: Long): Uri? {
        if (oldUri == null) return null
        return try {
            val previous = findMediaStoreUris(PREVIOUS_FILE_NAME)
            val (previousSize, previousAge) = previous.firstOrNull()?.let { sizeAndAge(it) } ?: Pair(0L, Long.MAX_VALUE)
            if (!shouldKeep(sizeAndAge(oldUri).first, newSize, previousSize, previousAge)) return null
            previous.forEach { contentResolver.delete(it, null, null) }
            val renamed = ContentValues().apply { put(MediaStore.MediaColumns.DISPLAY_NAME, PREVIOUS_FILE_NAME) }
            if (contentResolver.update(oldUri, renamed, null, null) > 0) oldUri else null
        } catch (e: Exception) {
            Log.w(TAG, "[keepAsPrevious] Could not keep the older backup: ${e.message}")
            null
        }
    }

    /**
     * Atomically writes payload to Documents/AuraMusic/backup.json via staged MediaStore or temp File,
     * preserving the previous valid backup if writing or verification is interrupted.
     */
    private fun writePayloadToDocuments(payloadBytes: ByteArray) {
        if (payloadBytes.isEmpty()) {
            error("Refusing to write empty backup payload")
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val relativePath = "${Environment.DIRECTORY_DOCUMENTS}/$APP_DOCS_SUBDIR/"
            val queryUri = MediaStore.Files.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
            val stagingName = stagingBackupFileName()

            // Remove any leftover interrupted staging files before creating a fresh one.
            findMediaStoreUris(stagingName).forEach { staleUri ->
                try {
                    contentResolver.delete(staleUri, null, null)
                } catch (_: Exception) {}
            }

            val existingUris = findMediaStoreUris(BACKUP_FILE_NAME)
            val contentValues = ContentValues().apply {
                put(MediaStore.MediaColumns.DISPLAY_NAME, stagingName)
                put(MediaStore.MediaColumns.MIME_TYPE, "application/json")
                put(MediaStore.MediaColumns.RELATIVE_PATH, relativePath)
                put(MediaStore.MediaColumns.IS_PENDING, 1)
            }

            val stagingUri = contentResolver.insert(queryUri, contentValues)
                ?: error("Failed to create MediaStore staging entry in Documents/$APP_DOCS_SUBDIR")

            try {
                contentResolver.openOutputStream(stagingUri, "w")?.use { output ->
                    output.write(payloadBytes)
                    output.flush()
                    if (output is FileOutputStream) {
                        output.fd.sync()
                    }
                } ?: error("Failed to open output stream for staging backup URI")

                val verifiedSize = contentResolver.openInputStream(stagingUri)?.use { input ->
                    val bytes = input.readBytes()
                    if (bytes.size != payloadBytes.size) {
                        error("Staging backup size mismatch: expected=${payloadBytes.size}, actual=${bytes.size}")
                    }
                    bytes.size
                } ?: error("Failed to verify staged backup readability")

                // Replace the old backup ONLY after staging file is 100% written, synced, and verified.
                val kept = keepAsPrevious(existingUris.firstOrNull(), payloadBytes.size.toLong())
                existingUris.filter { it != kept }.forEach { oldUri ->
                    try {
                        contentResolver.delete(oldUri, null, null)
                    } catch (e: Exception) {
                        Log.w(TAG, "[writePayloadToDocuments] Failed deleting previous URI $oldUri: ${e.message}")
                    }
                }

                val publishValues = ContentValues().apply {
                    put(MediaStore.MediaColumns.DISPLAY_NAME, BACKUP_FILE_NAME)
                    put(MediaStore.MediaColumns.IS_PENDING, 0)
                }
                val updatedRows = contentResolver.update(stagingUri, publishValues, null, null)
                if (updatedRows <= 0) {
                    val finalizeOnly = ContentValues().apply {
                        put(MediaStore.MediaColumns.IS_PENDING, 0)
                    }
                    contentResolver.update(stagingUri, finalizeOnly, null, null)
                    error("Failed to promote staged backup $stagingUri to $BACKUP_FILE_NAME")
                }

                Log.i(TAG, "[writePayloadToDocuments] Atomically committed staged backup ($verifiedSize bytes): $stagingUri")
            } catch (e: Exception) {
                try {
                    contentResolver.delete(stagingUri, null, null)
                } catch (_: Exception) {}
                throw e
            }
        } else {
            // Direct atomic temp-file swap for older Android versions
            val docsDir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOCUMENTS)
            val auraDir = File(docsDir, APP_DOCS_SUBDIR)
            if (!auraDir.exists()) auraDir.mkdirs()

            val tempFile = File(auraDir, "$BACKUP_FILE_NAME.tmp")
            val targetFile = File(auraDir, BACKUP_FILE_NAME)
            val backupCopy = File(auraDir, "$BACKUP_FILE_NAME.bak")

            try {
                FileOutputStream(tempFile).use { fos ->
                    fos.write(payloadBytes)
                    fos.flush()
                    fos.fd.sync()
                }
                if (tempFile.length() != payloadBytes.size.toLong()) {
                    error("Staged backup file size mismatch: expected=${payloadBytes.size}, actual=${tempFile.length()}")
                }

                val previousFile = File(auraDir, PREVIOUS_FILE_NAME)
                val previousAge = System.currentTimeMillis() - previousFile.lastModified()
                if (shouldKeep(targetFile.length(), payloadBytes.size.toLong(), previousFile.length(), previousAge)) {
                    try {
                        targetFile.copyTo(previousFile, overwrite = true)
                    } catch (e: Exception) {
                        Log.w(TAG, "[writePayloadToDocuments] Could not keep the older backup: ${e.message}")
                    }
                }

                if (!tempFile.renameTo(targetFile)) {
                    if (targetFile.exists()) {
                        targetFile.copyTo(backupCopy, overwrite = true)
                    }
                    try {
                        tempFile.copyTo(targetFile, overwrite = true)
                        tempFile.delete()
                        if (backupCopy.exists()) backupCopy.delete()
                    } catch (copyErr: Exception) {
                        if (backupCopy.exists()) {
                            backupCopy.copyTo(targetFile, overwrite = true)
                            backupCopy.delete()
                        }
                        throw copyErr
                    }
                }
                Log.i(TAG, "[writePayloadToDocuments] Atomically wrote backup file directly to ${targetFile.absolutePath}")
            } catch (e: Exception) {
                if (tempFile.exists()) tempFile.delete()
                throw e
            }
        }
    }

    /**
     * Imports and unpacks Documents/AuraMusic/backup.json into Room database and preferences
     * inside a single atomic database transaction. If any error occurs, cleanly rolls back.
     */
    suspend fun importBackup(): ImportResult = withContext(Dispatchers.IO) {
        val opened = openBestBackup()
        if (opened == null) {
            val docsDir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOCUMENTS)
            val auraDir = File(docsDir, APP_DOCS_SUBDIR)
            val backupFile = File(auraDir, BACKUP_FILE_NAME)
            if (backupFile.exists() && backupFile.length() > 0) {
                return@withContext ImportResult(
                    false,
                    "Storage permission required to read Documents/$APP_DOCS_SUBDIR/$BACKUP_FILE_NAME across app re-installs. Please grant All Files Access or select the backup file.",
                    permissionRequired = true
                )
            }
            return@withContext ImportResult(false, "No backup file found in Documents/$APP_DOCS_SUBDIR/$BACKUP_FILE_NAME")
        }

        return@withContext importBackupFromInputStream(opened.content.byteInputStream(Charsets.UTF_8))
    }

    suspend fun importBackupFromUri(uri: Uri): ImportResult = withContext(Dispatchers.IO) {
        val inputStream = try {
            contentResolver.openInputStream(uri)
        } catch (e: Exception) {
            Log.e(TAG, "[importBackupFromUri] Failed to open URI: $uri", e)
            null
        } ?: return@withContext ImportResult(false, "Failed to open selected backup file: $uri")

        return@withContext importBackupFromInputStream(inputStream)
    }

    suspend fun importBackupFromInputStream(inputStream: InputStream): ImportResult = withContext(Dispatchers.IO) {
        val rawJson = try {
            inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
        } catch (e: Exception) {
            return@withContext ImportResult(false, "Error reading backup file: ${e.message}")
        }

        if (rawJson.isBlank()) {
            return@withContext ImportResult(false, "Backup file is empty")
        }

        val root = try {
            JSONObject(rawJson)
        } catch (e: Exception) {
            Log.e(TAG, "[importBackup] Not a readable backup: ${e.message}")
            return@withContext ImportResult(false, "This file is not an AuraMusic backup, or it is damaged")
        }
        if (root.optInt("schemaVersion", 1) > SCHEMA_VERSION) {
            return@withContext ImportResult(false, "This backup was made by a newer version of AuraMusic. Update the app, then restore it.")
        }
        val declaredChecksum = root.optString("checksum", "")
        val dataObj = root.optJSONObject("data")
            ?: return@withContext ImportResult(false, "Missing data block in backup payload")

        // Verify SHA-256 Checksum
        val computedChecksum = sha256(dataObj.toString())
        if (declaredChecksum.isNotEmpty() && declaredChecksum != computedChecksum) {
            Log.e(TAG, "[importBackup] Checksum mismatch! Declared=$declaredChecksum, Computed=$computedChecksum")
            return@withContext ImportResult(false, "Backup file checksum verification failed (corrupted or truncated file)")
        }

        // Database Transactional Restore
        try {
            database.withTransaction {
                val trackDao = database.trackDao()
                val playlistDao = database.playlistDao()
                val historyDao = database.historyDao()

                // 1. Unpack Tracks
                val tracksArray = dataObj.optJSONArray("tracks")
                if (tracksArray != null && tracksArray.length() > 0) {
                    // Songs already on this phone keep their download and any plays since the backup.
                    val present = trackDao.getAllTracks().associateBy { it.id }
                    val tracksToInsert = mutableListOf<TrackEntity>()
                    for (i in 0 until tracksArray.length()) {
                        val tj = tracksArray.getJSONObject(i)
                        val known = present[tj.getString("id")]
                        val track = TrackEntity(
                            id = tj.getString("id"),
                            title = tj.optString("title", "Unknown Title"),
                            artist = tj.optString("artist", "Unknown Artist"),
                            album = tj.optString("album").takeIf { it.isNotEmpty() },
                            duration = tj.optInt("duration", 0),
                            artworkUrl = tj.optString("artworkUrl").takeIf { it.isNotEmpty() },
                            createdAt = tj.optLong("createdAt", System.currentTimeMillis()),
                            lastPlayedAt = maxOf(tj.optLong("lastPlayedAt", 0L), known?.lastPlayedAt ?: 0L).takeIf { it > 0 },
                            playCount = maxOf(tj.optInt("playCount", 0), known?.playCount ?: 0),
                            isDownloaded = known?.isDownloaded ?: false, // Never set downloaded without physical media
                            downloadedAt = known?.downloadedAt,
                            contentLength = known?.contentLength,
                            albumId = tj.optString("albumId").takeIf { it.isNotEmpty() },
                            artistId = tj.optString("artistId").takeIf { it.isNotEmpty() }
                        )
                        tracksToInsert.add(track)
                    }
                    trackDao.upsertAll(tracksToInsert)
                    Log.i(TAG, "[importBackup] Restored ${tracksToInsert.size} tracks into Room.")
                }

                // 2. Unpack Playlists & CrossRefs
                val playlistsArray = dataObj.optJSONArray("playlists")
                if (playlistsArray != null && playlistsArray.length() > 0) {
                    val playlistsToInsert = mutableListOf<PlaylistEntity>()
                    val crossRefsToInsert = mutableListOf<PlaylistTrackCrossRef>()

                    for (i in 0 until playlistsArray.length()) {
                        val pj = playlistsArray.getJSONObject(i)
                        val pId = pj.getString("id")
                        val playlist = PlaylistEntity(
                            id = pId,
                            title = pj.optString("title", "Playlist"),
                            description = pj.optString("description").takeIf { it.isNotEmpty() },
                            mood = pj.optString("mood").takeIf { it.isNotEmpty() },
                            coverArt = pj.optString("coverArt").takeIf { it.isNotEmpty() },
                            createdAt = pj.optLong("createdAt", System.currentTimeMillis()),
                            updatedAt = pj.optLong("updatedAt", System.currentTimeMillis()),
                            pinned = pj.optBoolean("pinned", false),
                            liked = pj.optBoolean("liked", false),
                            gradientPrimary = pj.optString("gradientPrimary").takeIf { it.isNotEmpty() },
                            gradientSecondary = pj.optString("gradientSecondary").takeIf { it.isNotEmpty() }
                        )
                        playlistsToInsert.add(playlist)

                        // Songs added since the backup stay, after the ones being restored
                        val current = playlistDao.getTracksForPlaylist(pId)
                        playlistDao.clearPlaylistTracks(pId)
                        val restoredIds = mutableSetOf<String>()

                        val tracksInPlaylist = pj.optJSONArray("tracks")
                        if (tracksInPlaylist != null) {
                            for (j in 0 until tracksInPlaylist.length()) {
                                val pt = tracksInPlaylist.getJSONObject(j)
                                val trackId = pt.getString("trackId")
                                val position = pt.optInt("position", j)
                                val addedAt = pt.optLong("addedAt", System.currentTimeMillis())
                                crossRefsToInsert.add(PlaylistTrackCrossRef(pId, trackId, position, addedAt))
                                restoredIds.add(trackId)
                            }
                        }
                        val next = crossRefsToInsert.filter { it.playlistId == pId }.maxOfOrNull { it.position + 1 } ?: 0
                        current.filter { it.trackId !in restoredIds }.forEachIndexed { index, extra ->
                            crossRefsToInsert.add(extra.copy(position = next + index))
                        }
                    }

                    playlistDao.upsertPlaylists(playlistsToInsert)
                    if (crossRefsToInsert.isNotEmpty()) {
                        playlistDao.insertPlaylistTracks(crossRefsToInsert)
                    }
                    Log.i(TAG, "[importBackup] Restored ${playlistsToInsert.size} playlists and ${crossRefsToInsert.size} track cross-refs.")
                }

                // 3. Unpack History
                val historyArray = dataObj.optJSONArray("history")
                if (historyArray != null && historyArray.length() > 0) {
                    val historyToInsert = mutableListOf<HistoryEntity>()
                    for (i in 0 until historyArray.length()) {
                        val hj = historyArray.getJSONObject(i)
                        val h = HistoryEntity(
                            id = hj.optString("id", UUID.randomUUID().toString()),
                            trackId = hj.getString("trackId"),
                            timestamp = hj.optLong("timestamp", System.currentTimeMillis()),
                            listenDuration = hj.optLong("listenDuration", 0L),
                            completed = hj.optBoolean("completed", false),
                            skipped = hj.optBoolean("skipped", false)
                        )
                        historyToInsert.add(h)
                    }
                    historyDao.insertAll(historyToInsert)
                    Log.i(TAG, "[importBackup] Restored ${historyToInsert.size} history items.")
                }
            }

            // 4. Restore Preferences into SharedPreferences
            val settingsObj = dataObj.optJSONObject("settings")
            if (settingsObj != null) {
                val prefs = context.getSharedPreferences("aura_player_prefs", Context.MODE_PRIVATE)
                val editor = prefs.edit()
                val keys = settingsObj.keys()
                while (keys.hasNext()) {
                    val k = keys.next()
                    val v = settingsObj.get(k)
                    when (v) {
                        is Boolean -> editor.putBoolean(k, v)
                        is Int -> editor.putInt(k, v)
                        is Long -> editor.putLong(k, v)
                        is Double -> editor.putFloat(k, v.toFloat())
                        is String -> editor.putString(k, v)
                    }
                }
                editor.apply()
                Log.i(TAG, "[importBackup] Restored user preferences into aura_player_prefs.")
            }

            val clientPayloadStr = dataObj.optJSONObject("clientPayload")?.toString()
            ImportResult(true, "Restore completed successfully", clientPayloadStr)
        } catch (e: Exception) {
            Log.e(TAG, "[importBackup] Transaction failed and rolled back cleanly: ${e.message}", e)
            ImportResult(false, "Restore failed: ${e.message}")
        }
    }
}
