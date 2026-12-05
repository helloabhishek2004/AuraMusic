package com.auramusic.core.playback

import android.app.admin.DeviceAdminReceiver
import android.content.Context
import android.content.Intent
import android.util.Log

/**
 * Device Admin receiver used strictly for optional Sleep Timer screen-off locking
 * when the user grants Screen Lock permission for sleep timer expiry.
 */
class AuraDeviceAdminReceiver : DeviceAdminReceiver() {
    override fun onEnabled(context: Context, intent: Intent) {
        super.onEnabled(context, intent)
        Log.i("NativeCore", "[SleepTimer] Screen lock Device Admin enabled")
    }

    override fun onDisabled(context: Context, intent: Intent) {
        super.onDisabled(context, intent)
        Log.i("NativeCore", "[SleepTimer] Screen lock Device Admin disabled")
    }
}
