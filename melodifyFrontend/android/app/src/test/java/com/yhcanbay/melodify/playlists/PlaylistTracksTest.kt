package com.yhcanbay.melodify.playlists

import com.yhcanbay.melodify.data.TrackEntity
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class PlaylistTracksTest {
    private fun track(id: String, name: String, video: String? = null, missing: Boolean = false) =
        TrackEntity(id, "library", id, "parent", "content://music/$id", name, name, name, null, null, video, 1, 1, missing)

    @Test fun videoIdentityWinsWhenTheFileWasRenamed() {
        val legacy = track("legacy", "Şarkı.mp3", "AAAAAAAAAAA")
        val renamed = track("renamed", "Yeni ad.mp3", "BBBBBBBBBBB")
        val resolver = PlaylistTracks(listOf(legacy, renamed))
        assertEquals(renamed, resolver.resolve(PlaylistEntry("entry", "Şarkı", legacy.fileName, "mp3", null, "BBBBBBBBBBB", legacy.id)))
        assertNull(resolver.resolve(PlaylistEntry("entry", "Şarkı", legacy.fileName, "mp3", null, "CCCCCCCCCCC", null)))
    }

    @Test fun aFilenameOnlyMatchRequiresOneAvailableCandidate() {
        val first = track("one", "Şarkı.mp3")
        val second = track("two", "şarkı.mp3")
        val entry = PlaylistEntry("entry", "Şarkı", "şarkı.mp3", "mp3", null, null, null)
        assertNull(PlaylistTracks(listOf(first, second)).resolve(entry))
        assertEquals(first, PlaylistTracks(listOf(first, second.copy(missing = true))).resolve(entry))
    }
}
