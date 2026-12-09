package com.yhcanbay.melodify.downloads

import java.net.URI
import java.text.Normalizer
import java.util.Locale

object DownloadInput {
    private val videoId = Regex("^[A-Za-z0-9_-]{11}$")

    fun query(value: String): String {
        val query = value.trim()
        require(query.isNotEmpty() && query.length <= 200 && query.none { it.isISOControl() }) {
            "Arama metni 1–200 karakter olmalı ve kontrol karakteri içermemeli."
        }
        return query
    }

    fun limit(value: Int): Int {
        require(value in 1..10) { "Arama sonuç sayısı 1–10 arasında olmalı." }
        return value
    }

    fun canonicalUrl(value: String): String =
        requireNotNull(sourceUrl(value)) { "Geçerli bir HTTPS YouTube video bağlantısı gerekli." }

    fun sourceUrl(value: String): String? {
        val uri = runCatching { URI(value.trim()) }.getOrNull() ?: return null
        if (!uri.scheme.equals("https", true) || uri.rawUserInfo != null || uri.port != -1) return null
        val host = uri.host?.lowercase(Locale.ROOT)
        val parts = uri.path.orEmpty().trim('/').split('/')
        val id = when {
            host == "youtu.be" -> parts.singleOrNull()
            host in setOf("youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com") ->
                when {
                    uri.path == "/watch" -> uri.rawQuery?.split('&')?.singleOrNull { it.startsWith("v=") }?.removePrefix("v=")
                    parts.size == 2 && parts[0] in setOf("shorts", "live", "embed", "v") -> parts[1]
                    else -> null
                }
            else -> null
        }
        return id?.takeIf(videoId::matches)?.let(::watchUrl)
    }

    fun watchUrl(id: String) = "https://www.youtube.com/watch?v=$id"

    fun fileStem(title: String): String {
        val clean = Normalizer.normalize(title, Normalizer.Form.NFC)
            .map { if (it.isISOControl() || it in "<>:\"/\\|?*") '_' else it }.joinToString("")
            .trim { it.isWhitespace() || it == '.' }
        var bytes = 0
        val stem = buildString {
            val points = clean.codePoints().iterator()
            while (points.hasNext()) {
                val character = String(Character.toChars(points.nextInt()))
                bytes += character.toByteArray(Charsets.UTF_8).size
                if (bytes > 220) break
                append(character)
            }
        }.trimEnd { it.isWhitespace() || it == '.' }.ifBlank { "Başlıksız parça" }
        return if (Regex("^(CON|PRN|AUX|NUL|CONIN\\$|CONOUT\\$|(COM|LPT)[1-9¹²³]) *(\\.|$)", RegexOption.IGNORE_CASE).containsMatchIn(stem)) "_$stem" else stem
    }
}
