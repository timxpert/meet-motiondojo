package com.motiondojo.meet

import android.Manifest.permission.CAMERA
import android.Manifest.permission.POST_NOTIFICATIONS
import android.Manifest.permission.RECORD_AUDIO
import android.annotation.SuppressLint
import android.app.Application
import android.content.Context
import android.content.Intent
import android.content.MutableContextWrapper
import android.content.pm.PackageManager.PERMISSION_GRANTED
import android.graphics.Bitmap
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Base64
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONObject

/** Meet's website, and what the app adds to it. During a class it stays alive without a window:
 *  behind other apps, and after the app is swiped away. The other half is src/lib/phone-app.ts. */
@SuppressLint("SetJavaScriptEnabled")
class ClassPage private constructor(private val app: Application) {
    private val main = Handler(Looper.getMainLooper())
    private val context = MutableContextWrapper(app)
    private var window: MainActivity? = null
    private var page: JavaScriptReplyProxy? = null
    private var asking: PermissionRequest? = null
    var inClass = false
        private set
    val web: WebView = AwakeView(context)

    /** The page is ready for another picture of the screen */
    @Volatile
    var hungry = false
        private set(is_) {
            field = is_
            if (is_) canShow()
        }

    /** Meet is what's on the screen. Nothing is shared then, or the class would see Meet inside Meet. */
    @Volatile
    var inFront = false
        set(is_) {
            if (field == is_) return
            field = is_
            tell(if (is_) "front" else "behind")
            if (inClass) tell("phone", StayOn.phone(app)) // the settings may have changed since the class began
            if (!is_) canShow()
        }

    /** Meet is in the small floating window: still on the screen, so phones that freeze apps in the background leave it alone */
    var small = false
        set(is_) {
            if (field == is_) return
            field = is_
            tell(if (is_) "small" else "full")
        }

    /** Told as soon as a picture may be sent, so none waits for the next look */
    @Volatile
    var canShow: () -> Unit = {}

    init {
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
        }
        web.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false)
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest): Boolean {
                if (!r.isForMainFrame || ours(r.url)) return false
                browse(r.url)
                return true
            }
            // A new page: whatever class the last one was in is gone
            override fun onPageStarted(v: WebView, url: String, icon: Bitmap?) = classIs(false)
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(r: PermissionRequest) {
                if (!ours(r.origin)) return r.deny()
                val missing = wanted(r).filter { !has(it) }
                val w = window
                if (missing.isEmpty() || w == null) return answer(r)
                asking = r
                // Asked together, so joining stops once. Without notifications, a class in the background can't show its Leave button.
                w.askDevices(if (Build.VERSION.SDK_INT >= 33 && !has(POST_NOTIFICATIONS)) missing + POST_NOTIFICATIONS else missing)
            }
        }
        // Recordings: the phone's browser saves them
        web.setDownloadListener { url, _, _, _, _ -> browse(Uri.parse(url)) }
        // Only Meet's own pages can reach the app
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER))
            WebViewCompat.addWebMessageListener(web, "MeetPhone", setOf(BuildConfig.MEET_URL)) { _, m, _, isMain, reply ->
                if (isMain) hear(JSONObject(m.data ?: "{}"), reply)
            }
        web.loadUrl(BuildConfig.MEET_URL)
    }

    private fun hear(m: JSONObject, reply: JavaScriptReplyProxy) {
        page = reply
        when (m.optString("type")) {
            "hello" -> Problems.last(app)?.let { tell("stopped", it) }
            "class" -> classIs(m.optBoolean("on"))
            "share" -> window?.askScreen() ?: tell("cancelled")
            "got" -> hungry = true
            "battery" -> window?.askToStayOn(true)
            "stop" -> ClassService.unshare()
            "send" -> window?.open(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, m.getString("text")), null))
        }
    }

    fun tell(type: String, why: String? = null) = post { it.postMessage(JSONObject().put("type", type).put("why", why).toString()) }

    /** A picture of the screen, as a JPEG */
    fun show(picture: ByteArray) {
        hungry = false
        post {
            if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_ARRAY_BUFFER)) it.postMessage(picture)
            else it.postMessage(JSONObject().put("type", "picture").put("jpeg", Base64.encodeToString(picture, Base64.NO_WRAP)).toString())
        }
    }

    private fun post(job: (JavaScriptReplyProxy) -> Unit) {
        main.post { page?.let(job) }
    }

    private fun classIs(on: Boolean) {
        if (inClass == on) return
        inClass = on
        keepScreenOn()
        window?.canFloat()
        if (on) {
            ClassService.start(app)
            tell("phone", StayOn.phone(app))
            if (StayOn.shouldAsk(app)) window?.askToStayOn(false)
            return
        }
        ClassService.stop(app)
        if (window == null) close() // the class ended with no window open: nothing left to keep
    }

    /** The small window is a strip while sharing, so it covers less of what's being shown */
    fun shapeChanged() {
        main.post { window?.canFloat() }
    }

    private fun keepScreenOn() {
        window?.window?.run { if (inClass) addFlags(FLAG_KEEP_SCREEN_ON) else clearFlags(FLAG_KEEP_SCREEN_ON) }
    }

    fun devicesAnswered() {
        asking?.let(::answer)
        asking = null
        if (inClass) ClassService.start(app) // it may use the microphone behind other apps now
    }

    fun has(permission: String) = app.checkSelfPermission(permission) == PERMISSION_GRANTED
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
    private fun browse(u: Uri) = runCatching { app.startActivity(Intent(Intent.ACTION_VIEW, u).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }

    fun enter(a: MainActivity): View {
        window = a
        context.baseContext = a
        (web.parent as? ViewGroup)?.removeView(web)
        keepScreenOn()
        return web
    }

    fun exit(a: MainActivity) {
        if (window !== a) return // a newer window already has it
        window = null
        small = false
        inFront = false
        (web.parent as? ViewGroup)?.removeView(web)
        context.baseContext = app
        if (!inClass) close()
    }

    private fun close() {
        if (now !== this) return
        now = null
        page = null
        main.post { web.destroy() }
    }

    /** Android puts a page to sleep when nobody can see it. A class has to go on. */
    private inner class AwakeView(c: Context) : WebView(c) {
        override fun onWindowVisibilityChanged(v: Int) = super.onWindowVisibilityChanged(if (inClass) View.VISIBLE else v)
    }

    companion object {
        var now: ClassPage? = null
            private set

        fun open(c: Context): ClassPage = now ?: run {
            val app = c.applicationContext as Application
            Problems.watch(app)
            ClassPage(app).also { now = it }
        }
    }
}
