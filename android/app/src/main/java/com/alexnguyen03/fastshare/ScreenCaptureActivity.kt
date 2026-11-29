package com.alexnguyen03.fastshare

import android.app.Activity
import android.content.Intent
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Bundle

/** Requests standard user consent via MediaProjectionManager for a single screenshot. */
class ScreenCaptureActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    disableTransition()
    super.onCreate(savedInstanceState)
    if (savedInstanceState != null) {
      return
    }
    val manager = getSystemService(MEDIA_PROJECTION_SERVICE) as? MediaProjectionManager
    if (manager == null) {
      FastShareCaptureService.onCaptureCancelled()
      finishQuietly()
      return
    }
    try {
      @Suppress("DEPRECATION")
      startActivityForResult(manager.createScreenCaptureIntent(), REQ_CAPTURE)
    } catch (_: Exception) {
      FastShareCaptureService.onCaptureCancelled()
      finishQuietly()
    }
  }

  @Suppress("DEPRECATION")
  override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
    super.onActivityResult(requestCode, resultCode, data)
    if (requestCode == REQ_CAPTURE && resultCode == RESULT_OK && data != null) {
      FastShareCaptureService.startProjectionCapture(this, resultCode, data)
    } else {
      FastShareCaptureService.onCaptureCancelled()
    }
    finishQuietly()
  }

  private fun disableTransition() {
    if (Build.VERSION.SDK_INT >= 34) {
      overrideActivityTransition(OVERRIDE_TRANSITION_OPEN, 0, 0)
      overrideActivityTransition(OVERRIDE_TRANSITION_CLOSE, 0, 0)
    } else {
      @Suppress("DEPRECATION")
      overridePendingTransition(0, 0)
    }
  }

  private fun finishQuietly() {
    finish()
    disableTransition()
  }

  companion object {
    private const val REQ_CAPTURE = 4766
  }
}
