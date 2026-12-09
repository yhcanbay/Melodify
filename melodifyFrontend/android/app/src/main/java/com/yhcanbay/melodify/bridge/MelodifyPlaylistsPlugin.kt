package com.yhcanbay.melodify.bridge

import com.getcapacitor.JSObject
import com.getcapacitor.JSArray
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.yhcanbay.melodify.playlists.PlaylistRepository
import java.util.concurrent.Executors

@CapacitorPlugin(name = "MelodifyPlaylists")
class MelodifyPlaylistsPlugin : FoundationPlugin() {
    private val worker = Executors.newSingleThreadExecutor()

    override fun snapshot() = PlaylistRepository.snapshot(context)

    @PluginMethod
    fun dispatch(call: PluginCall) = write(call) {
        PlaylistRepository.dispatch(context, call.data)
        JSObject()
    }

    @PluginMethod
    fun restoreCloud(call: PluginCall) = write(call) {
        val id = call.data.opt("libraryId") as? String ?: error("Kitaplık kimliği gerekli.")
        val playlists = call.data.optJSONArray("playlists") ?: error("Bulut listeleri gerekli.")
        JSObject().put("restored", PlaylistRepository.restore(context, id, playlists, call.data))
    }

    @PluginMethod
    fun getPendingRemovals(call: PluginCall) = complete(call, false) {
        JSObject().put("ids", JSArray(PlaylistRepository.pendingRemovals(context, call.data)))
    }

    @PluginMethod
    fun markRemovalsSynced(call: PluginCall) = complete(call, false) {
        PlaylistRepository.markRemovalsSynced(context, call.data, call.data.optJSONArray("ids") ?: error("Liste kimlikleri gerekli."))
        JSObject()
    }

    override fun handleOnDestroy() { worker.shutdown() }

    private fun write(call: PluginCall, action: () -> JSObject) = complete(call, true, action)

    private fun complete(call: PluginCall, notify: Boolean, action: () -> JSObject) {
        worker.execute {
            try {
                val result = action()
                if (notify) notifyListeners("snapshotChanged", JSObject())
                call.resolve(result)
            } catch (failure: Exception) {
                call.reject(failure.message ?: "Çalma listesi kaydedilemedi.", "PLAYLIST_FAILED")
            }
        }
    }
}
