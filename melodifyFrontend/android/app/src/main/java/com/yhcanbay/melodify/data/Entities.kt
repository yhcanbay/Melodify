package com.yhcanbay.melodify.data

import androidx.room.Entity
import androidx.room.ColumnInfo
import androidx.room.ForeignKey
import androidx.room.Index
import androidx.room.PrimaryKey

@Entity(tableName = "libraries", indices = [Index(value = ["treeUri"], unique = true)])
data class LibraryEntity(
    @PrimaryKey val id: String,
    val treeUri: String,
    val name: String,
    val selected: Boolean,
    val access: String,
    val scannedAt: Long?,
)

@Entity(
    tableName = "tracks",
    indices = [Index("libraryId"), Index(value = ["libraryId", "documentId"], unique = true)],
    foreignKeys = [ForeignKey(entity = LibraryEntity::class, parentColumns = ["id"], childColumns = ["libraryId"])],
)
data class TrackEntity(
    @PrimaryKey val id: String,
    val libraryId: String,
    val documentId: String,
    val parentDocumentId: String,
    val contentUri: String,
    val fileName: String,
    val relativePath: String,
    val title: String,
    val artist: String?,
    val durationMs: Long?,
    val youtubeId: String?,
    val modifiedTimeMs: Long,
    val sizeBytes: Long,
    val missing: Boolean,
    val album: String? = null,
    val albumArtist: String? = null,
    val genre: String? = null,
    val composer: String? = null,
    val year: Int? = null,
    val webpageUrl: String? = null,
    @ColumnInfo(defaultValue = "0") val metadataVersion: Int = 0,
)

@Entity(tableName = "download_jobs", indices = [Index("updatedAt")])
data class DownloadJobEntity(
    @PrimaryKey val id: String,
    val stage: String,
    val payload: String,
    val updatedAt: Long,
)

@Entity(tableName = "playback_recovery")
data class PlaybackRecoveryEntity(
    @PrimaryKey val id: String = "current",
    val payload: String,
    val updatedAt: Long,
)

@Entity(tableName = "listening_events", indices = [Index(value = ["accountKey", "synced", "playedAt"])])
data class ListeningEventEntity(
    @PrimaryKey val id: String,
    val videoUrl: String,
    val playedAt: Long,
    val accountKey: String?,
    val synced: Boolean = false,
)

@Entity(
    tableName = "playlists", primaryKeys = ["libraryId", "id"],
    foreignKeys = [ForeignKey(entity = LibraryEntity::class, parentColumns = ["id"], childColumns = ["libraryId"])],
)
data class PlaylistEntity(
    val libraryId: String,
    val id: String,
    val name: String,
    val description: String,
    val createdAt: Long,
    val updatedAt: Long,
    val entries: String,
)

@Entity(tableName = "playlist_removals", primaryKeys = ["accountKey", "playlistId"])
data class PlaylistRemovalEntity(val accountKey: String, val playlistId: String)
