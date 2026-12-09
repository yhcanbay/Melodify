package com.yhcanbay.melodify.data

import com.getcapacitor.JSObject
import org.json.JSONObject

object MobileContract {
    const val VERSION = 1

    fun notImplemented(message: String): JSObject = JSObject().apply {
        put("state", "not-implemented")
        put("message", message)
    }

    fun track(track: TrackEntity) = JSObject().apply {
        put("id", track.id); put("libraryId", track.libraryId); put("contentUri", track.contentUri)
        put("fileName", track.fileName); put("relativePath", track.relativePath); put("title", track.title)
        put("artist", track.artist ?: JSONObject.NULL); put("durationMs", track.durationMs ?: JSONObject.NULL)
        put("youtubeId", track.youtubeId ?: JSONObject.NULL); put("access", if (track.missing) "missing" else "available")
        put("modifiedTimeMs", track.modifiedTimeMs); put("sizeBytes", track.sizeBytes)
        put("album", track.album ?: JSONObject.NULL); put("albumArtist", track.albumArtist ?: JSONObject.NULL)
        put("genre", track.genre ?: JSONObject.NULL); put("composer", track.composer ?: JSONObject.NULL)
        put("year", track.year ?: JSONObject.NULL); put("webpageUrl", track.webpageUrl ?: JSONObject.NULL)
    }
}
