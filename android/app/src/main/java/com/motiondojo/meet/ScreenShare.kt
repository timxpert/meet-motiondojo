package com.motiondojo.meet

import android.app.Activity
import android.app.Application
import android.content.Context
import android.content.Intent
import android.media.projection.MediaProjectionConfig
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.util.Log
import live.hms.video.error.HMSException
import live.hms.video.media.settings.HMSAudioTrackSettings
import live.hms.video.media.settings.HMSTrackSettings
import live.hms.video.media.tracks.HMSTrack
import live.hms.video.sdk.HMSActionResultListener
import live.hms.video.sdk.HMSSDK
import live.hms.video.sdk.HMSUpdateListener
import live.hms.video.sdk.models.HMSConfig
import live.hms.video.sdk.models.HMSMessage
import live.hms.video.sdk.models.HMSPeer
import live.hms.video.sdk.models.HMSRoom
import live.hms.video.sdk.models.enums.HMSPeerUpdate
import live.hms.video.sdk.models.enums.HMSRoomUpdate
import live.hms.video.sdk.models.enums.HMSTrackUpdate
import live.hms.video.sdk.models.trackchangerequest.HMSChangeTrackStateRequest
import live.hms.video.sdk.models.HMSRoleChangeRequest

/** Sends the phone's screen into the class, from beside the web page that's already in it */
class ScreenShare(private val app: Application, private val tell: (type: String, why: String?) -> Unit) {
    private var sdk: HMSSDK? = null
    val on get() = sdk != null

    fun start(token: String, name: String, consent: Intent) {
        stop()
        val s = HMSSDK.Builder(app)
            // The page plays the class and holds the microphone. This half must leave the phone's sound alone.
            .setTrackSettings(HMSTrackSettings.Builder().audio(HMSAudioTrackSettings.Builder().setDisableInternalAudioManager(true).build()).build())
            .build()
        sdk = s
        VoiceService.start(app)
        s.join(HMSConfig(name, token), object : HMSUpdateListener {
            override fun onJoin(room: HMSRoom) {
                if (sdk !== s) return
                s.startScreenshare(object : HMSActionResultListener {
                    override fun onSuccess() = tell("sharing", null)
                    override fun onError(error: HMSException) = fail(s, error)
                }, consent)
            }
            override fun onError(error: HMSException) {
                if (error.isTerminal) fail(s, error)
            }
            override fun onChangeTrackStateRequest(details: HMSChangeTrackStateRequest) {}
            override fun onMessageReceived(message: HMSMessage) {}
            override fun onPeerUpdate(type: HMSPeerUpdate, peer: HMSPeer) {}
            override fun onRoleChangeRequest(request: HMSRoleChangeRequest) {}
            override fun onRoomUpdate(type: HMSRoomUpdate, hmsRoom: HMSRoom) {}
            override fun onTrackUpdate(type: HMSTrackUpdate, track: HMSTrack, peer: HMSPeer) {}
        })
    }

    private fun fail(s: HMSSDK, e: HMSException) {
        Log.e("Meet", "screen share: ${e.code} ${e.message} ${e.description}")
        if (sdk !== s) return
        stop()
        tell("failed", "screen share ${e.code}: ${e.message}")
    }

    fun stop() {
        val s = sdk ?: return
        sdk = null
        s.leave(null)
        VoiceService.stop(app)
    }

    companion object {
        /** Android's "share your screen?" question */
        fun question(a: Activity): Intent {
            val m = a.getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
            // Newer phones offer one app only, which would freeze as soon as the teacher switches to another
            return if (Build.VERSION.SDK_INT >= 34) m.createScreenCaptureIntent(MediaProjectionConfig.createConfigForDefaultDisplay()) else m.createScreenCaptureIntent()
        }
    }
}
