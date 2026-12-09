package com.yhcanbay.melodify.library

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.DocumentsContract
import com.getcapacitor.JSObject
import com.yhcanbay.melodify.downloads.DownloadInput
import com.yhcanbay.melodify.downloads.ToolCancellation
import java.io.File
import java.util.UUID

object DownloadDestination {
    private const val preferencesName = "melodify-download-probe"

    fun selected(context: Context): JSObject? {
        val preferences = context.getSharedPreferences(preferencesName, Context.MODE_PRIVATE)
        val stored = preferences.getString("treeUri", null) ?: return null
        val uri = Uri.parse(stored)
        val granted = context.contentResolver.persistedUriPermissions.any {
            it.uri == uri && it.isReadPermission && it.isWritePermission
        }
        return JSObject().apply {
            put("id", preferences.getString("folderId", ""))
            put("treeUri", stored)
            put("name", preferences.getString("name", "İndirme klasörü"))
            put("access", if (granted) "granted" else "revoked")
        }
    }

    fun remember(context: Context, uri: Uri, flags: Int): JSObject {
        require(uri.scheme == "content" && DocumentsContract.isTreeUri(uri)) { "Geçerli bir klasör seçin." }
        val accessFlags = flags and (Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
        require(accessFlags == (Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)) {
            "Klasör için okuma ve yazma erişimi gerekli."
        }
        context.contentResolver.takePersistableUriPermission(uri, accessFlags)
        val root = DocumentsContract.buildDocumentUriUsingTree(uri, DocumentsContract.getTreeDocumentId(uri))
        val name = context.contentResolver.query(root, arrayOf(DocumentsContract.Document.COLUMN_DISPLAY_NAME), null, null, null)?.use {
            if (it.moveToFirst()) it.getString(0) else null
        } ?: "İndirme klasörü"
        val preferences = context.getSharedPreferences(preferencesName, Context.MODE_PRIVATE)
        val id = if (preferences.getString("treeUri", null) == uri.toString()) {
            preferences.getString("folderId", null) ?: UUID.randomUUID().toString()
        } else UUID.randomUUID().toString()
        check(preferences.edit().putString("treeUri", uri.toString()).putString("folderId", id).putString("name", name).commit()) {
            "Klasör seçimi kaydedilemedi."
        }
        return selected(context) ?: error("Klasör seçimi okunamadı.")
    }

    data class Published(val uri: Uri, val reused: Boolean)

    fun target(context: Context, targetId: String, libraryTarget: Boolean): Uri {
        val tree = if (libraryTarget) {
            LibraryRepository.selectedLibrary()?.takeIf { it.id == targetId && it.access == "granted" }?.treeUri
        } else {
            selected(context)?.takeIf { it.getString("id") == targetId && it.getString("access") == "granted" }?.getString("treeUri")
        }?.let(Uri::parse) ?: error("Geçerli bir hedef klasör seçin.")
        require(context.contentResolver.persistedUriPermissions.any { it.uri == tree && it.isReadPermission && it.isWritePermission }) {
            "Hedef klasör için okuma ve yazma izni gerekli. Klasörü yeniden seçin."
        }
        return tree
    }

    fun save(context: Context, tree: Uri, source: File, title: String, sourceUrl: String, cancellation: ToolCancellation): Published {
        val resolver = context.contentResolver
        val treeId = DocumentsContract.getTreeDocumentId(tree)
        val children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, treeId)
        val existing = linkedMapOf<String, Pair<String, Uri>>()
        resolver.query(children, arrayOf(DocumentsContract.Document.COLUMN_DISPLAY_NAME, DocumentsContract.Document.COLUMN_DOCUMENT_ID), null, null, null)?.use {
            while (it.moveToNext()) {
                val name = it.getString(0) ?: continue
                existing[name.lowercase()] = name to DocumentsContract.buildDocumentUriUsingTree(tree, it.getString(1))
            }
        } ?: error("Hedef klasör okunamadı.")
        val stem = DownloadInput.fileStem(title)
        val baseNames = Regex(Regex.escape(stem) + "(?:_[0-9]+)?\\.mp3", RegexOption.IGNORE_CASE)
        val videoId = sourceUrl.substringAfter("v=")
        for ((name, uri) in existing.values) {
            cancellation.throwIfCanceled()
            if (baseNames.matches(name) || LibraryRules.youtubeId(name) == videoId) {
                val taggedUrl = runCatching { resolver.openInputStream(uri)?.use(TrackMetadata::readSource) }.getOrNull()
                if ((taggedUrl ?: LibraryRules.youtubeId(name)?.let(DownloadInput::watchUrl)) == sourceUrl) return Published(uri, true)
            }
        }
        var fileName = "$stem.mp3"
        var suffix = 1
        while (fileName.lowercase() in existing) fileName = "${stem}_${suffix++}.mp3"
        cancellation.throwIfCanceled()
        val root = DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree))
        val pending = DocumentsContract.createDocument(context.contentResolver, root, "audio/mpeg", ".melodify-${UUID.randomUUID()}.part")
            ?: error("Hedef klasörde dosya oluşturulamadı.")
        try {
            context.contentResolver.openOutputStream(pending, "w")?.use { output ->
                source.inputStream().use { input ->
                    val buffer = ByteArray(65536)
                    while (true) {
                        cancellation.throwIfCanceled()
                        val count = input.read(buffer)
                        if (count < 0) break
                        output.write(buffer, 0, count)
                    }
                    output.flush()
                }
            } ?: error("Hedef dosya yazma için açılamadı.")
            cancellation.throwIfCanceled()
            val uri = DocumentsContract.renameDocument(resolver, pending, fileName)
                ?: error("Tamamlanan dosya adlandırılamadı.")
            return Published(uri, false)
        } catch (failure: Exception) {
            // The user's permission excludes deletion in the selected folder.
            throw IllegalStateException("Kaydetme tamamlanamadı; hedefteki yarım dosya otomatik silinmedi. ${failure.message}", failure)
        }
    }
}
