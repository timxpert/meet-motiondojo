package com.motiondojo.meet

import android.media.projection.MediaProjectionConfig
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.addCallback
import androidx.activity.result.contract.ActivityResultContracts

/** The window. The class itself lives in ClassPage, which can outlast it. */
class MainActivity : ComponentActivity() {
    private lateinit var page: ClassPage

    private val devices = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { page.devicesAnswered() }
    private val consent = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
        val data = r.data
        if (r.resultCode != RESULT_OK || data == null) page.tell("cancelled") else ClassService.share(this, data)
    }

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        page = ClassPage.open(this)
        setContentView(page.enter(this))
        onBackPressedDispatcher.addCallback(this) {
            // Going back from a class would drop it, so it stays open behind other apps instead
            if (page.inClass || !page.web.canGoBack()) moveTaskToBack(true) else page.web.goBack()
        }
    }

    fun askDevices(permissions: List<String>) = devices.launch(permissions.toTypedArray())

    /** Android's "share your screen?" question */
    fun askScreen() {
        val m = getSystemService(MediaProjectionManager::class.java)
        // Newer phones offer one app only, which would freeze as soon as the teacher switches to another
        consent.launch(if (Build.VERSION.SDK_INT >= 34) m.createScreenCaptureIntent(MediaProjectionConfig.createConfigForDefaultDisplay()) else m.createScreenCaptureIntent())
    }

    // Not onResume and onPause: Android's own questions pause Meet while it's still showing
    override fun onStart() {
        super.onStart()
        page.inFront = true
    }
    override fun onStop() {
        page.inFront = false
        super.onStop()
    }

    override fun onDestroy() {
        page.exit(this)
        super.onDestroy()
    }
}
