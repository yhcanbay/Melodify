package com.yhcanbay.melodify.playlists

import android.content.Context
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.yhcanbay.melodify.data.MelodifyDao
import com.yhcanbay.melodify.data.MelodifyDatabase
import com.yhcanbay.melodify.data.PlaylistEntity
import com.yhcanbay.melodify.data.PlaylistRemovalEntity
import com.yhcanbay.melodify.data.TrackEntity
import com.yhcanbay.melodify.history.ListeningHistory
import com.yhcanbay.melodify.library.LibraryRules
import org.json.JSONArray
import org.json.JSONObject
import java.text.ParsePosition
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.UUID

object PlaylistRepository {
    private const val FAVORITES = "Beğendiklerim"
    private val videoId = Regex("^[A-Za-z0-9_-]{11}$")

    fun snapshot(context: Context): JSObject {
        val dao = MelodifyDatabase.get(context).melodify()
        val library = dao.selectedLibrary()
        val playlists = JSArray()
        if (library != null) {
            val tracks = PlaylistTracks(dao.tracks(library.id))
            dao.playlists(library.id).forEach { playlist ->
                val items = entries(playlist)
                playlists.put(JSObject().put("id", playlist.id).put("libraryId", library.id)
                    .put("name", playlist.name).put("description", playlist.description)
                    .put("createdAt", timestamp(playlist.createdAt)).put("updatedAt", timestamp(playlist.updatedAt))
                    .put("trackIds", JSArray(items.map { it.id }))
                    .put("entries", JSArray().apply {
                        items.forEach { item ->
                            val match = tracks.resolve(item)
                            put(serialize(item.copy(trackId = match?.id, youtubeId = item.youtubeId ?: match?.youtubeId)))
                        }
                    }))
            }
        }
        return JSObject().put("availability", JSObject().put("state", "available").put("message", "Çalma listeleri"))
            .put("playlists", playlists)
    }

    fun dispatch(context: Context, command: JSONObject) {
        val db = MelodifyDatabase.get(context)
        db.runInTransaction {
            val dao = db.melodify()
            val libraryId = requireLibrary(dao, command.requiredText("libraryId", 120))
            val type = command.requiredText("type", 40)
            val now = System.currentTimeMillis()
            when (type) {
                "create" -> dao.savePlaylist(PlaylistEntity(libraryId, "pl_${UUID.randomUUID()}",
                    command.requiredText("name", 100), command.description(), now, now, "[]"))
                "toggleFavorite" -> toggleFavorite(dao, libraryId, command.requiredText("trackId", 80), now)
                "update", "delete", "addTrack", "removeTrack", "reorder" -> {
                    val playlist = dao.playlist(libraryId, command.requiredText("playlistId", 200)) ?: error("Çalma listesi bulunamadı.")
                    if (type == "delete") {
                        if (command.has("cloudAccount")) {
                            val account = ListeningHistory.accountKey(command.getJSONObject("cloudAccount"))
                            ListeningHistory.requireCurrentAccount(context, account)
                            dao.queuePlaylistRemoval(PlaylistRemovalEntity(account, playlist.id))
                        }
                        dao.deletePlaylist(libraryId, playlist.id)
                    } else edit(dao, playlist, type, command, maxOf(now, playlist.updatedAt + 1))
                }
                else -> error("Çalma listesi komutu geçersiz.")
            }
        }
    }

    fun pendingRemovals(context: Context, account: JSONObject): List<String> {
        val key = ListeningHistory.accountKey(account)
        ListeningHistory.requireCurrentAccount(context, key)
        return MelodifyDatabase.get(context).melodify().pendingPlaylistRemovals(key)
    }

    fun markRemovalsSynced(context: Context, account: JSONObject, ids: JSONArray) {
        require(ids.length() <= 100) { "Bir istekte en fazla 100 liste işaretlenebilir." }
        val key = ListeningHistory.accountKey(account)
        ListeningHistory.requireCurrentAccount(context, key)
        val values = (0 until ids.length()).map { ids.getString(it) }
        require(values.all { it.isNotBlank() && it.length <= 200 }) { "Çalma listesi kimliği geçersiz." }
        if (values.isNotEmpty()) MelodifyDatabase.get(context).melodify().markPlaylistRemovalsSynced(key, values)
    }

    fun restore(context: Context, libraryId: String, payload: JSONArray, account: JSONObject): Int {
        require(payload.length() <= 1000) { "Bir istekte en fazla 1000 liste geri yüklenebilir." }
        val key = ListeningHistory.accountKey(account)
        val incoming = (0 until payload.length()).map { index -> parseCloud(libraryId, payload.getJSONObject(index)) }
        val db = MelodifyDatabase.get(context)
        var restored = 0
        db.runInTransaction {
            val dao = db.melodify()
            requireLibrary(dao, libraryId)
            ListeningHistory.requireCurrentAccount(context, key)
            val removed = dao.pendingPlaylistRemovals(key).toSet()
            for (playlist in incoming) {
                if (playlist.id in removed) continue
                val existing = dao.playlist(libraryId, playlist.id)
                if (existing != null && existing.updatedAt >= playlist.updatedAt) continue
                dao.savePlaylist(playlist)
                restored++
            }
        }
        return restored
    }

    private fun edit(dao: MelodifyDao, playlist: PlaylistEntity, type: String, command: JSONObject, now: Long) {
        if (type == "update") {
            dao.savePlaylist(playlist.copy(name = command.requiredText("name", 100), description = command.description(), updatedAt = now))
            return
        }
        val items = entries(playlist)
        val next = when (type) {
            "addTrack" -> {
                val track = requireTrack(dao, playlist.libraryId, command.requiredText("trackId", 80))
                val resolver = PlaylistTracks(dao.tracks(playlist.libraryId))
                if (items.any { resolver.resolve(it)?.id == track.id }) return
                require(items.size < 10000) { "Bir liste en fazla 10.000 parça içerebilir." }
                items + fromTrack(track, now)
            }
            "removeTrack" -> {
                val id = command.requiredText("trackId", 80)
                items.filterNot { it.id == id || it.trackId == id }
            }
            else -> {
                val order = command.optJSONArray("trackIds") ?: error("Parça sırası gerekli.")
                val byId = items.associateBy { it.id }
                require(order.length() == byId.size) { "Liste değişti. Sıralamayı yeniden dene." }
                val ids = (0 until order.length()).map { order.getString(it) }
                require(ids.toSet() == byId.keys) { "Parça sırası geçersiz." }
                ids.map(byId::getValue)
            }
        }
        if (next != items) dao.savePlaylist(playlist.copy(entries = encode(next), updatedAt = now))
    }

    private fun toggleFavorite(dao: MelodifyDao, libraryId: String, trackId: String, now: Long) {
        val track = requireTrack(dao, libraryId, trackId)
        val current = dao.playlists(libraryId).firstOrNull { it.name.trim().equals(FAVORITES, true) }
            ?: PlaylistEntity(libraryId, "pl_${UUID.randomUUID()}", FAVORITES, "", now, now - 1, "[]")
        val items = entries(current)
        val resolver = PlaylistTracks(dao.tracks(libraryId))
        val remaining = items.filterNot { resolver.resolve(it)?.id == trackId }
        require(remaining.size < 10000) { "Bir liste en fazla 10.000 parça içerebilir." }
        val next = if (remaining.size != items.size) remaining else items + fromTrack(track, now)
        dao.savePlaylist(current.copy(entries = encode(next), updatedAt = maxOf(now, current.updatedAt + 1)))
    }

    private fun requireLibrary(dao: MelodifyDao, id: String): String {
        require(dao.selectedLibrary()?.let { it.id == id && it.access == "granted" } == true) { "Önce erişilebilir bir kitaplık seçin." }
        return id
    }

    private fun requireTrack(dao: MelodifyDao, libraryId: String, id: String) =
        dao.track(id)?.takeIf { it.libraryId == libraryId && !it.missing } ?: error("Parça seçili kitaplıkta bulunamadı.")

    private fun fromTrack(track: TrackEntity, now: Long) = PlaylistEntry(UUID.randomUUID().toString(), track.title,
        track.fileName, track.fileName.substringAfterLast('.', ""), timestamp(now), track.youtubeId, track.id)

    private fun parseCloud(libraryId: String, payload: JSONObject): PlaylistEntity {
        val id = payload.requiredText("id", 200)
        val name = payload.requiredText("name", 1000)
        val created = parseDate(payload.requiredText("createdAt", 40))
        val updated = parseDate(payload.requiredText("updatedAt", 40))
        val tracks = payload.optJSONArray("tracks") ?: error("Bulut listesinin parçaları geçersiz.")
        require(tracks.length() <= 10000) { "Bir liste en fazla 10.000 parça içerebilir." }
        val items = (0 until tracks.length()).map { index ->
            val track = tracks.getJSONObject(index)
            val fileName = track.text("fileName").orEmpty().substringAfterLast('/').substringAfterLast('\\')
            val addedAt = track.text("addedAt")?.let { runCatching { timestamp(parseDate(it)) }.getOrNull() }
            PlaylistEntry(UUID.randomUUID().toString(), track.text("title").orEmpty(), fileName,
                track.text("extension").orEmpty().take(12), addedAt,
                track.text("youtubeId")?.takeIf(videoId::matches) ?: LibraryRules.youtubeId(fileName), null)
        }
        return PlaylistEntity(libraryId, id, name, payload.text("description").orEmpty(), created, updated, encode(items))
    }

    private fun JSONObject.text(key: String): String? = (opt(key) as? String)?.trim()
    private fun JSONObject.requiredText(key: String, limit: Int): String = text(key)?.takeIf { it.isNotEmpty() && it.length <= limit }
        ?: error("Çalma listesi alanı geçersiz: $key")
    private fun JSONObject.description(): String = text("description").orEmpty().also {
        require(it.length <= 1000) { "Açıklama en fazla 1000 karakter olabilir." }
    }

    private fun timestamp(value: Long): String = formatter().format(Date(value))
    private fun formatter() = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.ROOT).apply {
        timeZone = TimeZone.getTimeZone("UTC"); isLenient = false
    }
    private fun parseDate(value: String): Long {
        val position = ParsePosition(0)
        val date = formatter().parse(value, position)
        require(date != null && position.index == value.length) { "Çalma listesi tarihi geçersiz." }
        return date.time
    }
    private fun entries(playlist: PlaylistEntity): List<PlaylistEntry> {
        val array = JSONArray(playlist.entries)
        return (0 until array.length()).map { index ->
            val raw = array.getJSONObject(index)
            PlaylistEntry(raw.getString("id"), raw.getString("title"), raw.getString("fileName"), raw.getString("extension"),
                raw.text("addedAt"), raw.text("youtubeId"), raw.text("trackId"))
        }
    }
    private fun encode(items: List<PlaylistEntry>) = JSONArray().apply { items.forEach { put(serialize(it)) } }.toString()
    private fun serialize(entry: PlaylistEntry) = JSObject().put("id", entry.id).put("title", entry.title)
        .put("fileName", entry.fileName).put("extension", entry.extension).put("addedAt", entry.addedAt ?: JSONObject.NULL)
        .put("youtubeId", entry.youtubeId ?: JSONObject.NULL).put("trackId", entry.trackId ?: JSONObject.NULL)
}
