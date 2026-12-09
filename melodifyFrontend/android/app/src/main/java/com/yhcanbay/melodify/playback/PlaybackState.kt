package com.yhcanbay.melodify.playback

import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import java.util.concurrent.CopyOnWriteArraySet
import org.json.JSONObject

object PlaybackState {
    private data class Snapshot(val data: JSObject, val positionMs: Long)

    private val listeners = CopyOnWriteArraySet<() -> Unit>()
    @Volatile private var cached = Snapshot(initial(), 0)
    @Volatile var engine: NativePlayback? = null

    fun snapshot(): JSObject {
        val current = cached
        return JSObject.fromJSONObject(current.data).put("positionMs", current.positionMs)
    }

    fun position(): JSObject {
        val current = cached
        return JSObject().put("currentTrackId", current.data.opt("currentTrackId")).put("positionMs", current.positionMs)
    }

    fun updatePosition(positionMs: Long) { cached = cached.copy(positionMs = positionMs) }

    fun publish(snapshot: JSObject) {
        cached = Snapshot(snapshot, snapshot.optLong("positionMs"))
        listeners.forEach { it() }
    }

    fun connectionFailed(message: String) { publish(snapshot().apply { put("restoring", false); put("error", message) }) }

    fun subscribe(listener: () -> Unit): () -> Unit { listeners.add(listener); return { listeners.remove(listener) } }

    private fun initial(): JSObject = JSObject().apply {
        put("availability", JSObject().apply { put("state", "available"); put("message", "Native oynatıcı hazırlanıyor.") })
        put("queue", JSArray())
        put("currentTrackId", JSONObject.NULL)
        put("isPlaying", false)
        put("positionMs", 0)
        put("durationMs", 0)
        put("repeat", "off")
        put("shuffle", false)
        put("volume", 1.0)
        put("error", JSONObject.NULL)
        put("restoring", true)
        put("repeatPass", 0)
    }
}
