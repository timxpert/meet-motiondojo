package com.motiondojo.meet

import android.Manifest.permission.RECORD_AUDIO
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager.PERMISSION_GRANTED
import android.content.pm.ServiceInfo
import android.os.Build
import android.util.Log

/** Keeps the microphone working while the teacher is in another app. Android cuts it off otherwise. */
class VoiceService : Service() {
    override fun onBind(i: Intent?) = null

    override fun onStartCommand(i: Intent?, flags: Int, id: Int): Int {
        getSystemService(NotificationManager::class.java).createNotificationChannel(NotificationChannel("class", "In class", NotificationManager.IMPORTANCE_LOW))
        val back = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        val note = Notification.Builder(this, "class").setSmallIcon(android.R.drawable.presence_video_online).setContentTitle("You’re sharing your screen").setContentText("Tap to go back to the class").setContentIntent(back).setOngoing(true).build()
        try {
            if (Build.VERSION.SDK_INT >= 30) startForeground(7, note, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE) else startForeground(7, note)
        } catch (e: Exception) {
            Log.e("Meet", "voice in the background", e) // the screen is still shared
            stopSelf()
        }
        return START_NOT_STICKY
    }

    companion object {
        fun start(c: Context) {
            if (c.checkSelfPermission(RECORD_AUDIO) == PERMISSION_GRANTED) runCatching { c.startService(Intent(c, VoiceService::class.java)) }
        }
        fun stop(c: Context) = c.stopService(Intent(c, VoiceService::class.java))
    }
}
