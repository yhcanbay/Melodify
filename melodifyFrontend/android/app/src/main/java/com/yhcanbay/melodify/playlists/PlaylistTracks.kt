package com.yhcanbay.melodify.playlists

import com.yhcanbay.melodify.data.TrackEntity
import java.util.Locale

internal data class PlaylistEntry(
    val id: String, val title: String, val fileName: String, val extension: String,
    val addedAt: String?, val youtubeId: String?, val trackId: String?,
)

internal class PlaylistTracks(tracks: List<TrackEntity>) {
    private val available = tracks.filterNot { it.missing }
    private val ids = available.associateBy { it.id }
    private val videos = available.filter { it.youtubeId != null }.groupBy { it.youtubeId }
    private val names = available.groupBy { it.fileName.lowercase(Locale.ROOT) }

    fun resolve(entry: PlaylistEntry): TrackEntity? {
        val exact = ids[entry.trackId]
        if (exact != null && (entry.youtubeId == null || exact.youtubeId == entry.youtubeId)) return exact
        if (entry.youtubeId != null) return videos[entry.youtubeId]?.firstOrNull()
        return names[entry.fileName.lowercase(Locale.ROOT)]?.singleOrNull()
    }
}
