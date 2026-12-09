package com.yhcanbay.melodify.library

import android.content.Context
import android.media.MediaMetadataRetriever
import android.net.Uri
import androidx.media3.common.util.UnstableApi
import androidx.media3.extractor.metadata.id3.CommentFrame
import androidx.media3.extractor.metadata.id3.Id3Decoder
import androidx.media3.extractor.metadata.id3.TextInformationFrame
import androidx.media3.extractor.metadata.id3.UrlLinkFrame
import com.yhcanbay.melodify.downloads.DownloadInput
import java.io.DataInputStream
import java.io.InputStream

@UnstableApi
object TrackMetadata {
    const val VERSION = 1
    data class Tags(
        val title: String? = null, val artist: String? = null, val album: String? = null,
        val albumArtist: String? = null, val genre: String? = null, val composer: String? = null,
        val year: Int? = null, val durationMs: Long? = null, val webpageUrl: String? = null,
    )

    fun read(context: Context, uri: Uri, fileName: String): Tags {
        val source = if (fileName.endsWith(".mp3", true)) {
            runCatching { context.contentResolver.openInputStream(uri)?.use(::readSource) }.getOrNull()
        } else null
        val retriever = MediaMetadataRetriever()
        return try {
            retriever.setDataSource(context, uri)
            fun value(key: Int) = retriever.extractMetadata(key)?.trim()?.takeIf(String::isNotEmpty)
            Tags(
                title = value(MediaMetadataRetriever.METADATA_KEY_TITLE), artist = value(MediaMetadataRetriever.METADATA_KEY_ARTIST),
                album = value(MediaMetadataRetriever.METADATA_KEY_ALBUM), albumArtist = value(MediaMetadataRetriever.METADATA_KEY_ALBUMARTIST),
                genre = value(MediaMetadataRetriever.METADATA_KEY_GENRE), composer = value(MediaMetadataRetriever.METADATA_KEY_COMPOSER),
                year = value(MediaMetadataRetriever.METADATA_KEY_YEAR)?.take(4)?.toIntOrNull()?.takeIf { it > 0 },
                durationMs = value(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull()?.takeIf { it >= 0 }, webpageUrl = source,
            )
        } catch (_: Exception) { Tags(webpageUrl = source) }
        finally { runCatching { retriever.release() } }
    }

    fun readSource(input: InputStream): String? {
        val stream = DataInputStream(input)
        val header = ByteArray(10)
        try { stream.readFully(header) } catch (_: java.io.EOFException) { return null }
        val size = Mp3SourceTags.tagSize(header)?.takeIf { it <= 16 * 1024 * 1024 } ?: return null
        val tag = header.copyOf(size + header.size)
        stream.readFully(tag, header.size, size)
        val metadata = Id3Decoder(Id3Decoder.NO_ARTWORK_PREDICATE).decode(tag, tag.size) ?: return null
        val candidates = (0 until metadata.length()).mapNotNull { index ->
            when (val frame = metadata.get(index)) {
                is UrlLinkFrame -> frame.url.takeIf { frame.id in setOf("WOAS", "WAS") }
                is TextInformationFrame -> frame.values.firstOrNull().takeIf { frame.description.equals("purl", true) }
                is CommentFrame -> frame.text
                else -> null
            }
        }
        return candidates.firstNotNullOfOrNull(DownloadInput::sourceUrl)
    }
}
