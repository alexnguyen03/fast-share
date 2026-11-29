package com.alexnguyen03.fastshare

import android.app.ActivityOptions
import android.app.PendingIntent
import android.content.Intent
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService

/** Quick Settings tile that opens the one-frame screenshot flow and sends to the editor. */
class FastShareTileService : TileService() {
  override fun onStartListening() {
    super.onStartListening()
    qsTile?.apply {
      state = Tile.STATE_INACTIVE
      updateTile()
    }
  }

  override fun onClick() {
    super.onClick()
    val launch = Runnable {
      FastShareCaptureService.instance?.beginCaptureWait()
      val intent = Intent(this, ScreenCaptureActivity::class.java).apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
      }
      if (Build.VERSION.SDK_INT >= 34) {
        val mode = if (Build.VERSION.SDK_INT >= 36) {
          ActivityOptions.MODE_BACKGROUND_ACTIVITY_START_ALLOW_ALWAYS
        } else {
          @Suppress("DEPRECATION")
          ActivityOptions.MODE_BACKGROUND_ACTIVITY_START_ALLOWED
        }
        val options = ActivityOptions.makeBasic().apply {
          setPendingIntentBackgroundActivityStartMode(mode)
        }
        val pi = PendingIntent.getActivity(
          this,
          4767,
          intent,
          PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
          options.toBundle(),
        )
        startActivityAndCollapse(pi)
      } else {
        @Suppress("DEPRECATION")
        startActivityAndCollapse(intent)
      }
    }
    if (isLocked) {
      unlockAndRun(launch)
    } else {
      launch.run()
    }
  }
}
