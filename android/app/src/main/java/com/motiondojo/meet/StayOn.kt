package com.motiondojo.meet

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings

/** The phone's own settings that can cut a class off once another app is open */
object StayOn {
    private fun free(c: Context) = c.getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(c.packageName)
    private fun dataSaver(c: Context) = c.getSystemService(ConnectivityManager::class.java).restrictBackgroundStatus == ConnectivityManager.RESTRICT_BACKGROUND_STATUS_ENABLED

    /** Android's question is asked once by itself. After that, only from the page's button. */
    fun shouldAsk(c: Context): Boolean {
        val memory = c.getSharedPreferences("problems", Context.MODE_PRIVATE)
        if (free(c) || memory.getBoolean("asked", false)) return false
        memory.edit().putBoolean("asked", true).apply()
        return true
    }

    /** Whichever setting is in the way. With neither, the app's own page, where phone makers put their extra battery rules. */
    @SuppressLint("BatteryLife")
    fun screens(c: Context): List<Intent> {
        val us = Uri.parse("package:${c.packageName}")
        return listOfNotNull(
            Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, us).takeIf { !free(c) },
            Intent(Settings.ACTION_IGNORE_BACKGROUND_DATA_RESTRICTIONS_SETTINGS, us).takeIf { dataSaver(c) },
            Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, us),
        )
    }

    fun phone(c: Context) = "${Build.MANUFACTURER} ${Build.MODEL}, Android ${Build.VERSION.RELEASE}, app ${BuildConfig.VERSION_CODE}, battery ${if (free(c)) "free" else "limited"}${if (dataSaver(c)) ", data saver on" else ""}"
}
