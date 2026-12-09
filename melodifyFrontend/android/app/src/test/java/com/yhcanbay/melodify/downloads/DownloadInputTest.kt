package com.yhcanbay.melodify.downloads

import org.junit.Assert.assertEquals
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import com.yhcanbay.melodify.library.Mp3SourceTags
import java.io.ByteArrayOutputStream

class DownloadInputTest {
    @Test
    fun preservesTurkishSearchAndTreatsOptionsAsQueryText() {
        assertEquals("şarkı Türkçe", DownloadInput.query("  şarkı Türkçe  "))
        assertEquals("--exec test", DownloadInput.query("--exec test"))
    }

    @Test
    fun rejectsEmptyLongOrControlContainingSearches() {
        listOf("", " ", "x".repeat(201), "şarkı\u0000test", "şarkı\ntest").forEach { value ->
            assertThrows(IllegalArgumentException::class.java) { DownloadInput.query(value) }
        }
        assertThrows(IllegalArgumentException::class.java) { DownloadInput.limit(0) }
        assertThrows(IllegalArgumentException::class.java) { DownloadInput.limit(11) }
    }

    @Test
    fun canonicalizesOnlyAllowedYoutubeSources() {
        val expected = "https://www.youtube.com/watch?v=BaW_jenozKc"
        assertEquals(expected, DownloadInput.canonicalUrl("https://youtu.be/BaW_jenozKc"))
        assertEquals(expected, DownloadInput.canonicalUrl("https://m.youtube.com/watch?v=BaW_jenozKc&list=ignored"))
        assertEquals(expected, DownloadInput.canonicalUrl("https://music.youtube.com/shorts/BaW_jenozKc"))
    }

    @Test
    fun rejectsForeignHostsFilePathsCredentialsPortsAndMalformedIds() {
        listOf(
            "file:///data/private.mp3", "http://www.youtube.com/watch?v=BaW_jenozKc",
            "https://youtube.com.attacker.test/watch?v=BaW_jenozKc", "https://attacker.test/watch?v=BaW_jenozKc",
            "https://user@www.youtube.com/watch?v=BaW_jenozKc", "https://www.youtube.com:443/watch?v=BaW_jenozKc",
            "https://www.youtube.com/watch?v=../file", "https://youtu.be/BaW_jenozKc/other",
            "https://www.youtube.com/watch?v=BaW_jenozKc&v=BaW_jenozKc",
        ).forEach { value -> assertThrows(IllegalArgumentException::class.java) { DownloadInput.canonicalUrl(value) } }
    }

    @Test
    fun namesDownloadsFromTheTitleWithoutSplittingUnicode() {
        assertEquals("Bir_ Şarkı", DownloadInput.fileStem(" ..Bir: Şarkı. "))
        assertEquals("_CON", DownloadInput.fileStem("CON"))
        assertEquals("Başlıksız parça", DownloadInput.fileStem(" ... "))
        assertEquals("🎵".repeat(55), DownloadInput.fileStem("🎵".repeat(80)))
    }

    @Test
    fun writesSourceFramesWithoutRewritingAudio() {
        val audio = byteArrayOf(0xff.toByte(), 0xfb.toByte(), 1, 2, 3)
        val input = byteArrayOf(73, 68, 51, 3, 0, 0, 0, 0, 0, 0) + audio
        val output = ByteArrayOutputStream()
        val url = "https://www.youtube.com/watch?v=BaW_jenozKc"
        Mp3SourceTags.write(input.inputStream(), output, url, "{\"title\":\"Şarkı\"}") {}
        val tagged = output.toByteArray()
        val size = Mp3SourceTags.tagSize(tagged.copyOf(10))!!
        assertEquals("WOAS", String(tagged, 10, 4))
        assertTrue(String(tagged, Charsets.ISO_8859_1).contains(url))
        assertArrayEquals(audio, tagged.copyOfRange(10 + size, tagged.size))
    }
}
