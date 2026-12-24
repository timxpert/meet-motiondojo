package com.motiondojo.meet

import android.Manifest.permission.CAMERA
import android.Manifest.permission.RECORD_AUDIO
import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager.PERMISSION_GRANTED
import android.net.Uri
import android.os.Bundle
import android.view.View
import android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.ComponentActivity
import androidx.activity.addCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONObject

/** Meet's website, plus the one thing a website can't do on a phone: show the screen */
class MainActivity : ComponentActivity() {
    private lateinit var web: WebView
    private lateinit var screen: ScreenShare
    private var pass: JSONObject? = null
    private var page: JavaScriptReplyProxy? = null
    private var asking: PermissionRequest? = null

    private val devices = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        asking?.let(::answer)
        asking = null
    }
    private val consent = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
        val p = pass
        pass = null
        val data = r.data
        if (r.resultCode != RESULT_OK || data == null || p == null) tell("cancelled")
        else screen.start(p.getString("token"), p.getString("name"), data)
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        screen = ScreenShare(application) { type, why -> runOnUiThread { tell(type, why) } }
        web = ClassView(this)
        setContentView(web)
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
        }
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest): Boolean {
                if (!r.isForMainFrame || ours(r.url)) return false
                open(r.url)
                return true
            }
            override fun doUpdateVisitedHistory(v: WebView, url: String, reload: Boolean) {
                if (inClass()) window.addFlags(FLAG_KEEP_SCREEN_ON) else window.clearFlags(FLAG_KEEP_SCREEN_ON)
            }
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(r: PermissionRequest) {
                if (!ours(r.origin)) return r.deny()
                val missing = wanted(r).filter { !has(it) }
                if (missing.isEmpty()) return answer(r)
                asking = r
                devices.launch(missing.toTypedArray())
            }
        }
        // Recordings: the phone's browser saves them
        web.setDownloadListener { url, _, _, _, _ -> open(Uri.parse(url)) }
        // Only Meet's own pages can reach the app
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER))
            WebViewCompat.addWebMessageListener(web, "MeetApp", setOf(BuildConfig.MEET_URL)) { _, m, _, main, reply ->
                if (main) hear(JSONObject(m.data ?: "{}"), reply)
            }
        onBackPressedDispatcher.addCallback(this) {
            // Going back from a class would drop it, so it stays open behind other apps instead
            if (inClass() || !web.canGoBack()) moveTaskToBack(true) else web.goBack()
        }
        web.loadUrl(BuildConfig.MEET_URL)
    }

    private fun hear(m: JSONObject, reply: JavaScriptReplyProxy) {
        page = reply
        when (m.optString("type")) {
            "share" -> {
                pass = m
                consent.launch(ScreenShare.question(this))
            }
            "stop" -> screen.stop()
            "send" -> startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, m.getString("text")), null))
        }
    }

    private fun tell(type: String, why: String? = null) {
        page?.postMessage(JSONObject().put("type", type).put("why", why).toString())
    }

    private fun has(permission: String) = checkSelfPermission(permission) == PERMISSION_GRANTED
    private fun wanted(r: PermissionRequest) = r.resources.mapNotNull {
        when (it) {
            PermissionRequest.RESOURCE_AUDIO_CAPTURE -> RECORD_AUDIO
            PermissionRequest.RESOURCE_VIDEO_CAPTURE -> CAMERA
            else -> null
        }
    }
    private fun answer(r: PermissionRequest) {
        val ok = r.resources.filter { (it == PermissionRequest.RESOURCE_AUDIO_CAPTURE && has(RECORD_AUDIO)) || (it == PermissionRequest.RESOURCE_VIDEO_CAPTURE && has(CAMERA)) }
        if (ok.isEmpty()) r.deny() else r.grant(ok.toTypedArray())
    }

    private fun ours(u: Uri) = Uri.parse(BuildConfig.MEET_URL).let { it.scheme == u.scheme && it.authority == u.authority }
    private fun inClass() = web.url?.let { Uri.parse(it).path?.startsWith("/room/") } == true
    private fun open(u: Uri) = runCatching { startActivity(Intent(Intent.ACTION_VIEW, u)) }

    override fun onDestroy() {
        screen.stop()
        web.destroy()
        super.onDestroy()
    }

    /** Android puts a page to sleep when another app covers it. While sharing, the teacher's voice has to go on. */
    private inner class ClassView(c: Context) : WebView(c) {
        override fun onWindowVisibilityChanged(v: Int) = super.onWindowVisibilityChanged(if (screen.on) View.VISIBLE else v)
    }
}
