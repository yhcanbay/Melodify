package com.yhcanbay.melodify.history

import android.content.Context
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.yhcanbay.melodify.data.ListeningEventEntity
import com.yhcanbay.melodify.data.MelodifyDatabase
import com.yhcanbay.melodify.downloads.DownloadInput
import org.json.JSONObject
import java.net.URI
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.UUID
import java.util.concurrent.CopyOnWriteArraySet
import java.util.concurrent.Executors

object ListeningHistory {
    val worker = Executors.newSingleThreadExecutor()
    private val observers = CopyOnWriteArraySet<() -> Unit>()
    private val uuid = Regex("^[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$")
    @Volatile private var writeError = false

    private fun preferences(context: Context) = context.getSharedPreferences("melodify-listening", Context.MODE_PRIVATE)

    fun accountKey(account: JSONObject): String {
        val project = account.opt("projectUrl") as? String ?: error("Supabase proje adresi gerekli.")
        val uri = URI(project)
        require(uri.scheme == "https" && uri.host != null && uri.rawUserInfo == null &&
            uri.rawPath.isEmpty() && uri.rawQuery == null && uri.rawFragment == null) { "Supabase proje adresi geçersiz." }
        val user = account.opt("userId") as? String ?: error("Dinleme hesabı gerekli.")
        require(uuid.matches(user)) { "Dinleme hesabı geçersiz." }
        return "$project#${user.lowercase(Locale.ROOT)}"
    }

    fun setAccount(context: Context, key: String?) {
        preferences(context).edit().putString("account", key).apply()
    }

    fun requireCurrentAccount(context: Context, key: String) {
        require(preferences(context).getString("account", null) == key) { "Bulut hesabı değişti." }
    }

    fun record(context: Context, video: String) {
        val url = DownloadInput.sourceUrl(video) ?: return
        val playedAt = System.currentTimeMillis()
        val key = preferences(context).getString("account", null)
        worker.execute {
            try {
                database(context).recordListeningEvent(ListeningEventEntity(UUID.randomUUID().toString(), url, playedAt, key))
                writeError = false
            } catch (_: Exception) { writeError = true }
            observers.forEach { it() }
        }
    }

    fun subscribe(listener: () -> Unit): () -> Unit {
        observers.add(listener)
        return { observers.remove(listener) }
    }

    fun snapshot(context: Context) = JSObject().apply {
        val dao = database(context)
        put("total", dao.listeningTotal())
        put("recent", events(dao.recentListeningEvents()))
        put("writeError", writeError)
    }

    fun pending(context: Context, key: String): JSArray {
        requireCurrentAccount(context, key)
        return events(database(context).claimListeningEvents(key))
    }

    fun mark(context: Context, key: String, ids: List<String>) {
        require(ids.size <= 100 && ids.all(uuid::matches)) { "Dinleme kaydı kimliği geçersiz." }
        if (ids.isNotEmpty()) database(context).markListeningSynced(key, ids)
    }

    private fun database(context: Context) = MelodifyDatabase.get(context).melodify()

    private fun events(list: List<ListeningEventEntity>) = JSArray().apply {
        val format = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.ROOT).apply { timeZone = TimeZone.getTimeZone("UTC") }
        list.forEach { entry -> put(JSObject().put("id", entry.id).put("videoUrl", entry.videoUrl).put("playedAt", format.format(Date(entry.playedAt)))) }
    }
}
