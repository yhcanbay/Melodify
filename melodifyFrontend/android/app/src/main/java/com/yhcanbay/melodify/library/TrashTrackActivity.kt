package com.yhcanbay.melodify.library

import android.app.Activity
import android.os.Build
import android.os.Bundle
import android.provider.MediaStore
import androidx.activity.ComponentActivity
import androidx.activity.result.IntentSenderRequest
import androidx.activity.result.contract.ActivityResultContracts

class TrashTrackActivity : ComponentActivity() {
    private val trash = registerForActivityResult(ActivityResultContracts.StartIntentSenderForResult()) { result ->
        setResult(result.resultCode)
        finish()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (savedInstanceState != null) return
        val uri = intent.data
        try {
            check(Build.VERSION.SDK_INT >= 30 && uri?.authority == MediaStore.AUTHORITY)
            val request = MediaStore.createTrashRequest(contentResolver, listOf(requireNotNull(uri)), true)
            trash.launch(IntentSenderRequest.Builder(request).build())
        } catch (_: Exception) {
            setResult(Activity.RESULT_FIRST_USER)
            finish()
        }
    }
}
