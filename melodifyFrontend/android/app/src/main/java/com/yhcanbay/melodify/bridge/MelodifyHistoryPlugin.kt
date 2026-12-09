package com.yhcanbay.melodify.bridge

import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.yhcanbay.melodify.history.ListeningHistory
import org.json.JSONObject

@CapacitorPlugin(name = "MelodifyHistory")
class MelodifyHistoryPlugin : Plugin() {
    private var unsubscribe: (() -> Unit)? = null

    override fun load() {
        unsubscribe = ListeningHistory.subscribe { notifyListeners("historyChanged", JSObject()) }
    }

    @PluginMethod
    fun getSnapshot(call: PluginCall) = run(call) { ListeningHistory.snapshot(context) }

    @PluginMethod
    fun setAccount(call: PluginCall) = run(call) {
        val account = call.data.opt("account")
        val key = if (account == JSONObject.NULL) null
            else ListeningHistory.accountKey(account as? JSONObject ?: error("Dinleme hesabı gerekli."))
        ListeningHistory.setAccount(context, key)
        JSObject()
    }

    @PluginMethod
    fun getPending(call: PluginCall) = run(call) {
        JSObject().put("events", ListeningHistory.pending(context, ListeningHistory.accountKey(call.data)))
    }

    @PluginMethod
    fun markSynced(call: PluginCall) = run(call) {
        val ids = call.data.optJSONArray("ids") ?: error("Dinleme kayıtları gerekli.")
        require(ids.length() <= 100) { "En fazla 100 kayıt işaretlenebilir." }
        ListeningHistory.mark(context, ListeningHistory.accountKey(call.data), (0 until ids.length()).map { ids.getString(it) })
        JSObject()
    }

    override fun handleOnDestroy() { unsubscribe?.invoke() }

    private fun run(call: PluginCall, action: () -> JSObject) {
        ListeningHistory.worker.execute {
            try { call.resolve(action()) }
            catch (failure: Exception) { call.reject(failure.message ?: "Dinleme geçmişine erişilemedi.", "HISTORY_FAILED") }
        }
    }
}
