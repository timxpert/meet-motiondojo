package com.motiondojo.meet

import android.Manifest.permission.CAMERA
import android.Manifest.permission.RECORD_AUDIO
import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA
import android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
import android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION
import android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
import android.net.wifi.WifiManager
import android.os.Build
import android.os.PowerManager
import android.util.Log
import androidx.core.content.IntentCompat

/** Tells Android a class is on, so its sound, microphone, camera and screen carry on behind other apps */
class ClassService : Service() {
    private var screen: ScreenShare? = null
    private lateinit var awake: PowerManager.WakeLock
    private lateinit var wifi: WifiManager.WifiLock

    override fun onBind(i: Intent?) = null

    @SuppressLint("WakelockTimeout") // released in onDestroy, when the class is over
    override fun onCreate() {
        now = this
        awake = getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "meet:class").apply { acquire() }
        // Without this, Wi-Fi may doze when the screen goes off
        @Suppress("DEPRECATION")
        wifi = applicationContext.getSystemService(WifiManager::class.java).createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "meet:class").apply { acquire() }
    }

    override fun onStartCommand(i: Intent?, flags: Int, id: Int): Int {
        val page = ClassPage.now
        if (page == null || !page.inClass) stopSelf()
        else if (i?.action == LEAVE) page.tell("leave")
        else {
            val consent = i?.let { IntentCompat.getParcelableExtra(it, SCREEN, Intent::class.java) }
            if (consent != null) share(page, consent) else show(page, screen != null)
        }
        return START_NOT_STICKY
    }

    /** Android wants this order: a yes from the person, then the service marked as sharing, then the screen */
    private fun share(page: ClassPage, consent: Intent) {
        try {
            screen?.stop()
            screen = null
            check(show(page, true)) { "Android didn’t allow it" }
            screen = ScreenShare(this, consent, page) {
                stopScreen()
                page.tell("ended")
            }
            page.tell("sharing")
            page.shapeChanged()
        } catch (e: Exception) {
            Log.e("Meet", "screen share", e)
            stopScreen()
            page.tell("failed", e.message ?: e.javaClass.simpleName)
        }
    }

    private fun stopScreen() {
        screen?.stop()
        screen = null
        ClassPage.now?.shapeChanged()
        // Only the words change. Asking for the service again from behind another app could cost the microphone.
        getSystemService(NotificationManager::class.java).notify(NOTE, note(false))
    }

    /** False if Android refused. Without a screen, sound alone is tried next, which any app may do. */
    private fun show(page: ClassPage, sharing: Boolean): Boolean {
        var types = FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
        if (Build.VERSION.SDK_INT >= 30) {
            if (page.has(RECORD_AUDIO)) types = types or FOREGROUND_SERVICE_TYPE_MICROPHONE
            if (page.has(CAMERA)) types = types or FOREGROUND_SERVICE_TYPE_CAMERA
        }
        if (sharing) types = types or FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION
        return front(note(sharing), types) || (!sharing && front(note(false), FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK))
    }

    private fun front(n: Notification, types: Int): Boolean = try {
        if (Build.VERSION.SDK_INT >= 29) startForeground(NOTE, n, types) else startForeground(NOTE, n)
        true
    } catch (e: Exception) {
        Log.e("Meet", "service types $types", e)
        false
    }

    private fun note(sharing: Boolean): Notification {
        getSystemService(NotificationManager::class.java).createNotificationChannel(NotificationChannel("class", "In class", NotificationManager.IMPORTANCE_LOW))
        val back = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        val leave = PendingIntent.getService(this, 1, Intent(this, ClassService::class.java).setAction(LEAVE), PendingIntent.FLAG_IMMUTABLE)
        return Notification.Builder(this, "class").setSmallIcon(android.R.drawable.presence_video_online)
            .setContentTitle(if (sharing) "You’re sharing your screen" else "You’re in class").setContentText("Tap to go back")
            .setContentIntent(back).setOngoing(true)
            .addAction(Notification.Action.Builder(null, "Leave", leave).build()).build()
    }

    override fun onDestroy() {
        screen?.stop()
        awake.release()
        wifi.release()
        now = null
    }

    companion object {
        private const val NOTE = 7
        private const val LEAVE = "leave"
        private const val SCREEN = "screen"
        private var now: ClassService? = null

        val sharing get() = now?.screen != null

        fun start(c: Context) {
            runCatching { c.startService(Intent(c, ClassService::class.java)) }.onFailure { Log.e("Meet", "service", it) }
        }
        fun share(c: Context, consent: Intent) {
            c.startService(Intent(c, ClassService::class.java).putExtra(SCREEN, consent))
        }
        fun unshare() {
            now?.stopScreen()
        }
        fun stop(c: Context) {
            c.stopService(Intent(c, ClassService::class.java))
        }
    }
}
