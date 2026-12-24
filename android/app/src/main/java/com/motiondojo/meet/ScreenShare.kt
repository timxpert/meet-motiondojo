package com.motiondojo.meet

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.PixelFormat
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.Image
import android.media.ImageReader
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.os.Handler
import android.os.HandlerThread
import android.os.Looper
import android.os.SystemClock
import android.util.DisplayMetrics
import android.util.Log
import android.view.Display
import java.io.ByteArrayOutputStream

private const val GAP = 100L

/** Takes pictures of the screen, up to 10 a second, and hands them to the page. `ended` is called when Android stops it. */
class ScreenShare(c: Context, consent: Intent, private val page: ClassPage, private val ended: () -> Unit) {
    private data class Size(val width: Int, val height: Int, val dpi: Int)

    private val display = c.getSystemService(DisplayManager::class.java).getDisplay(Display.DEFAULT_DISPLAY)
    private val projection: MediaProjection = c.getSystemService(MediaProjectionManager::class.java).getMediaProjection(Activity.RESULT_OK, consent)!!
    private val thread = HandlerThread("screen").apply { start() }
    private val work = Handler(thread.looper)
    private var size = measure()
    private var reader = readerFor(size)
    private var copy: VirtualDisplay? = null
    private var sentAt = 0L
    @Volatile
    private var stopped = false
    /** The newest thing on the screen. Older ones are thrown away the moment it arrives, so nothing old is ever sent. */
    private var newest: Image? = null
    private val look = Runnable { take() }

    init {
        // Android 14 refuses to start without someone listening for the end
        projection.registerCallback(object : MediaProjection.Callback() {
            override fun onStop() {
                if (!stopped) ended()
            }
        }, Handler(Looper.getMainLooper()))
        try {
            copy = projection.createVirtualDisplay("Dojo Meet", size.width, size.height, size.dpi, DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR, reader.surface, null, null)
        } catch (e: Exception) {
            stop()
            throw e
        }
        page.canShow = { work.post(look) }
        work.post(look)
    }

    /** Sends the newest picture if the page is ready for one. Runs when the screen changes, when the page asks, and
     *  a few times a second in case the phone was turned. */
    private fun take() {
        work.removeCallbacks(look)
        if (stopped) return
        val began = SystemClock.uptimeMillis()
        val rest = sentAt + GAP - began
        try {
            fitScreen()
            // If the page never answers (it was reloading), try again after a moment
            if (rest <= 0 && !page.inFront && (page.hungry || began - sentAt > 3000)) newest?.let { image ->
                newest = null
                sentAt = began
                page.show(image.use(::jpeg))
            }
        } catch (e: Exception) {
            Log.e("Meet", "screen picture", e) // the next one may be fine
        }
        work.postDelayed(look, if (newest != null && rest > 0) rest else 250)
    }

    private fun jpeg(image: Image): ByteArray {
        val p = image.planes[0]
        val row = Bitmap.createBitmap(p.rowStride / p.pixelStride, image.height, Bitmap.Config.ARGB_8888)
        row.copyPixelsFromBuffer(p.buffer)
        val picture = if (row.width == image.width) row else Bitmap.createBitmap(row, 0, 0, image.width, image.height)
        val out = ByteArrayOutputStream(200_000)
        picture.compress(Bitmap.CompressFormat.JPEG, 80, out)
        picture.recycle()
        row.recycle()
        return out.toByteArray()
    }

    /** The phone was turned on its side, or back */
    private fun fitScreen() {
        val s = measure()
        if (s == size) return
        size = s
        newest?.close()
        newest = null
        val old = reader
        reader = readerFor(s)
        copy?.resize(s.width, s.height, s.dpi)
        copy?.surface = reader.surface
        old.close()
    }

    /** 720 on the short side: sharp enough to read menus, light enough for mobile data */
    @Suppress("DEPRECATION")
    private fun measure(): Size {
        val m = DisplayMetrics()
        display.getRealMetrics(m)
        val scale = (720f / minOf(m.widthPixels, m.heightPixels)).coerceAtMost(1f)
        fun even(n: Int) = (n * scale).toInt() / 2 * 2
        return Size(even(m.widthPixels), even(m.heightPixels), (m.densityDpi * scale).toInt())
    }
    private fun readerFor(s: Size) = ImageReader.newInstance(s.width, s.height, PixelFormat.RGBA_8888, 3).apply {
        setOnImageAvailableListener({
            it.acquireLatestImage()?.let { image ->
                newest?.close()
                newest = image
                take()
            }
        }, work)
    }

    fun stop() {
        if (stopped) return
        stopped = true
        page.canShow = {}
        work.post {
            newest?.close()
            newest = null
            copy?.release()
            reader.close()
            projection.stop()
            thread.quitSafely()
        }
    }
}
