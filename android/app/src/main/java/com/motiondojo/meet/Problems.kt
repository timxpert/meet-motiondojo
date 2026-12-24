package com.motiondojo.meet

import android.app.ActivityManager
import android.app.Application
import android.app.ApplicationExitInfo
import android.content.Context
import android.os.Build
import android.os.Process
import java.io.File

/** Remembers why the app stopped, so the page can report it the next time a class is opened */
object Problems {
    private var watching = false
    private fun file(c: Context) = File(c.filesDir, "stopped.txt")
    private fun memory(c: Context) = c.getSharedPreferences("problems", Context.MODE_PRIVATE)
    private fun phone() = "Android ${Build.VERSION.SDK_INT} v${BuildConfig.VERSION_CODE}"

    fun watch(app: Application) {
        if (watching) return
        watching = true
        val usual = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { t, e ->
            runCatching { file(app).writeText(describe(e)) }
            if (usual != null) usual.uncaughtException(t, e) else Process.killProcess(Process.myPid())
        }
    }

    private fun describe(e: Throwable): String {
        val root = generateSequence(e) { it.cause }.last()
        val where = root.stackTrace.firstOrNull { it.className.startsWith("com.motiondojo") }
        return "${phone()} ${root.javaClass.simpleName} ${where?.fileName}:${where?.lineNumber} ${root.message}"
    }

    /** Told once per stop. Null if it closed normally. */
    fun last(app: Application): String? {
        val f = file(app)
        val written = if (f.exists()) f.readText() else null
        f.delete()
        val told = memory(app).getLong("told", 0)
        memory(app).edit().putLong("told", System.currentTimeMillis()).apply()
        if (written != null || Build.VERSION.SDK_INT < 30) return written
        // A crash outside our own code leaves no text, but Android keeps a note of it
        val e = app.getSystemService(ActivityManager::class.java).getHistoricalProcessExitReasons(null, 0, 1).firstOrNull() ?: return null
        val bad = e.reason in listOf(ApplicationExitInfo.REASON_CRASH, ApplicationExitInfo.REASON_CRASH_NATIVE, ApplicationExitInfo.REASON_ANR)
        return if (bad && e.timestamp > told) "${phone()} reason ${e.reason} ${e.description}" else null
    }
}
