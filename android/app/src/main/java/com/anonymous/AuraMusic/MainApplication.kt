package com.anonymous.AuraMusic

import android.app.Application
import android.app.UiModeManager
import android.content.res.Configuration
import android.os.Build

import com.facebook.react.PackageList
import com.facebook.react.ReactApplication
import com.facebook.react.ReactNativeApplicationEntryPoint.loadReactNative
import com.facebook.react.ReactPackage
import com.facebook.react.ReactHost
import com.facebook.react.common.ReleaseLevel
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint

import expo.modules.ApplicationLifecycleDispatcher
import expo.modules.ExpoReactHostFactory

class MainApplication : Application(), ReactApplication {

  override val reactHost: ReactHost by lazy {
    ExpoReactHostFactory.getDefaultReactHost(
      context = applicationContext,
      packageList =
        PackageList(this).packages.apply {
          add(AuraAudioSessionPackage())
          add(com.auramusic.core.bridge.AuraCorePackage())
        }
    )
  }

  override fun onCreate() {
    super.onCreate()
    // AuraMusic is always dark; without this, sheets get a white strip behind the system buttons in light mode
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      getSystemService(UiModeManager::class.java)?.setApplicationNightMode(UiModeManager.MODE_NIGHT_YES)
    }
    DefaultNewArchitectureEntryPoint.releaseLevel = ReleaseLevel.STABLE
    loadReactNative(this)
    ApplicationLifecycleDispatcher.onApplicationCreate(this)
    com.auramusic.core.power.AppVisibility.register(this)
    com.auramusic.core.download.DownloadHydrationManager.getInstance(this).start()
  }

  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    ApplicationLifecycleDispatcher.onConfigurationChanged(this, newConfig)
  }
}

