package com.auramusic.core.power

import android.app.Activity
import android.app.Application
import android.os.Bundle

/** Whether any of the app's screens is showing, so background work can slow down when none is. */
object AppVisibility : Application.ActivityLifecycleCallbacks {
    private var started = 0

    @Volatile
    var isVisible = false
        private set

    fun register(application: Application) = application.registerActivityLifecycleCallbacks(this)

    override fun onActivityStarted(activity: Activity) {
        started++
        isVisible = true
    }

    override fun onActivityStopped(activity: Activity) {
        started = (started - 1).coerceAtLeast(0)
        isVisible = started > 0
    }

    override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) = Unit
    override fun onActivityResumed(activity: Activity) = Unit
    override fun onActivityPaused(activity: Activity) = Unit
    override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) = Unit
    override fun onActivityDestroyed(activity: Activity) = Unit
}
