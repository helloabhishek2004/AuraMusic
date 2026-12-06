package com.auramusic.core.lyrics.provider

import com.auramusic.core.lyrics.models.LyricsResult
import com.auramusic.core.lyrics.parser.LyricsParser
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject
import java.util.concurrent.TimeUnit

class LyricsOvhProvider : LyricsProvider {
    override val name = "lyrics.ovh"
    private val client = OkHttpClient.Builder().callTimeout(4, TimeUnit.SECONDS).build()

    override suspend fun getLyrics(
        trackId: String,
        title: String,
        artist: String,
        durationSeconds: Int,
        album: String?
    ): LyricsResult? {
        if (artist.isBlank() || title.isBlank()) return null
        val url = "https://api.lyrics.ovh/v1/".toHttpUrl().newBuilder()
            .addPathSegment(artist.trim())
            .addPathSegment(title.trim())
            .build()
        val request = Request.Builder().url(url).header("Accept", "application/json").build()
        return client.newCall(request).execute().use { response ->
            if (!response.isSuccessful) return null
            val body = response.body ?: return null
            val raw = JSONObject(body.string()).optString("lyrics").trim()
            if (raw.isBlank()) return null
            val (synced, lines) = LyricsParser.parse(raw)
            LyricsResult(trackId, title, artist, synced, 0.75, lines, raw, name)
        }
    }
}
