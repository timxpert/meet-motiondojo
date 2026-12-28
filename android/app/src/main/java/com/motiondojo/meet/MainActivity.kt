package com.motiondojo.meet

import android.app.PictureInPictureParams
import android.content.Intent
import android.content.pm.PackageManager.FEATURE_PICTURE_IN_PICTURE
import android.content.res.Configuration
import android.media.projection.MediaProjectionConfig
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Bundle
import android.util.Log
import android.util.Rational
import androidx.activity.ComponentActivity
import androidx.activity.addCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.lifecycle.Lifecycle

/** The window. The class itself lives in ClassPage, which can outlast it. */
class MainActivity : ComponentActivity() {
    private lateinit var page: ClassPage
    /** One of Android's questions, or a share menu, is on its way. Leaving for that isn't leaving Meet. */
    private var asking = false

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
            if (page.inClass) float() || moveTaskToBack(true) else if (page.web.canGoBack()) page.web.goBack() else moveTaskToBack(true)
        }
    }

    private fun ask(open: () -> Unit) {
        asking = true
        canFloat()
        open()
    }

    fun askDevices(permissions: List<String>) = ask { devices.launch(permissions.toTypedArray()) }

    fun askToStayOn(orSettings: Boolean) = ask {
        val screens = StayOn.screens(this)
        for (s in if (orSettings) screens else screens.take(1)) if (runCatching { startActivity(s) }.isSuccess) return@ask
    }

    fun open(i: Intent) = ask { startActivity(i) }

    private fun shape() = PictureInPictureParams.Builder().setAspectRatio(if (ClassService.sharing) Rational(2, 1) else Rational(9, 16))
    private fun mayFloat() = page.inClass && !asking && packageManager.hasSystemFeature(FEATURE_PICTURE_IN_PICTURE)

    /** Tells Android 12 and newer whether leaving Meet should make it a small window */
    fun canFloat() {
        if (Build.VERSION.SDK_INT >= 31) runCatching { setPictureInPictureParams(shape().setAutoEnterEnabled(mayFloat()).build()) }.onFailure { Log.e("Meet", "small window", it) }
    }
    private fun float() = mayFloat() && runCatching { enterPictureInPictureMode(shape().build()) }.getOrDefault(false)

    override fun onUserLeaveHint() {
        super.onUserLeaveHint()
        if (Build.VERSION.SDK_INT < 31) float()
    }
    override fun onPictureInPictureModeChanged(small: Boolean, c: Configuration) {
        super.onPictureInPictureModeChanged(small, c)
        page.small = small
        page.inFront = !small && lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)
    }
    override fun onResume() {
        super.onResume()
        if (isInPictureInPictureMode) return
        asking = false
        canFloat()
    }

    /** Android's "share your screen?" question */
    fun askScreen() {
        val m = getSystemService(MediaProjectionManager::class.java)
        // Newer phones offer one app only, which would freeze as soon as the teacher switches to another
        ask { consent.launch(if (Build.VERSION.SDK_INT >= 34) m.createScreenCaptureIntent(MediaProjectionConfig.createConfigForDefaultDisplay()) else m.createScreenCaptureIntent()) }
    }

    // Not onResume and onPause: Android's own questions pause Meet while it's still showing
    override fun onStart() {
        super.onStart()
        page.inFront = !isInPictureInPictureMode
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
