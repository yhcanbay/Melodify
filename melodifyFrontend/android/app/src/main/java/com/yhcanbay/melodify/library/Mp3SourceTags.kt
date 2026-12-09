package com.yhcanbay.melodify.library

import java.io.DataInputStream
import java.io.InputStream
import java.io.OutputStream
import java.nio.ByteBuffer

object Mp3SourceTags {
    fun tagSize(header: ByteArray): Int? {
        if (header.size != 10 || !header.copyOfRange(0, 3).contentEquals("ID3".toByteArray()) ||
            (6..9).any { header[it] < 0 }) return null
        return (6..9).fold(0) { size, index -> (size shl 7) or header[index].toInt() }
    }

    fun write(input: InputStream, output: OutputStream, url: String, sourceInfo: String, checkCanceled: () -> Unit) {
        val stream = DataInputStream(input)
        val header = ByteArray(10)
        stream.readFully(header)
        val size = tagSize(header)
        check(size != null && header[3] == 3.toByte() && header[5] == 0.toByte()) { "MP3 kaynak etiketleri yazılamadı." }
        val source = frame("WOAS", url.toByteArray(Charsets.ISO_8859_1))
        val comment = frame("COMM", "\u0000eng\u0000$url".toByteArray(Charsets.ISO_8859_1))
        val details = "\uFEFFYouTube metadata\u0000\uFEFF${sourceInfo.replace("/", "\\u002f")}".toByteArray(Charsets.UTF_16LE)
        val info = frame("TXXX", byteArrayOf(1) + details)
        var newSize = size + source.size + comment.size + info.size
        check(newSize <= 16 * 1024 * 1024) { "MP3 etiketleri çok büyük." }
        for (offset in 9 downTo 6) {
            header[offset] = (newSize and 0x7f).toByte()
            newSize = newSize ushr 7
        }
        output.write(header)
        output.write(source)
        output.write(comment)
        output.write(info)
        val buffer = ByteArray(65536)
        while (true) {
            checkCanceled()
            val count = stream.read(buffer)
            if (count < 0) break
            output.write(buffer, 0, count)
        }
    }

    private fun frame(id: String, body: ByteArray): ByteArray = ByteBuffer.allocate(10 + body.size)
        .put(id.toByteArray(Charsets.US_ASCII)).putInt(body.size).putShort(0).put(body).array()
}
