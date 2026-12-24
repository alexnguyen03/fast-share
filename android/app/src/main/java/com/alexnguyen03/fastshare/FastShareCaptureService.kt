package com.alexnguyen03.fastshare

import android.app.Activity
import android.app.ActivityOptions
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.ContentResolver
import android.content.ContentUris
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.content.res.Configuration
import android.database.ContentObserver
import android.graphics.Bitmap
import android.graphics.PixelFormat
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.ImageReader
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.provider.MediaStore
import android.provider.Settings
import android.util.DisplayMetrics
import android.util.Log
import android.view.WindowManager
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import org.json.JSONObject
import java.io.File
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

class FastShareCaptureService : Service() {
  private val mainHandler = Handler(Looper.getMainLooper())
  private var scheduler: ScheduledExecutorService? = null
  private var debouncedCheck: ScheduledFuture<*>? = null
  private var observer: ContentObserver? = null

  private var handle: EdgeHandle? = null
  private var panel: CapturePanel? = null
  private var bubble: ScreenshotBubble? = null
  private var appForeground = false
  private var screenInteractive = true
  @Volatile private var capturing = false
  @Volatile private var projectionActive = false
  @Volatile private var foregroundPromoted = false

  @Volatile private var lastScreenshotId: Long = -1L
  @Volatile private var lastFileTimestamp: Long = 0L
  @Volatile private var forceOpenUntil: Long = 0L

  private val screenReceiver = object : BroadcastReceiver() {
    override fun onReceive(context: Context?, intent: Intent?) {
      when (intent?.action) {
        Intent.ACTION_SCREEN_OFF -> screenInteractive = false
        Intent.ACTION_SCREEN_ON, Intent.ACTION_USER_PRESENT -> screenInteractive = true
      }
      evaluateOverlay()
    }
  }

  override fun onCreate() {
    super.onCreate()
    instance = this
    appForeground = MainActivity.isForeground
    screenInteractive = (getSystemService(POWER_SERVICE) as? PowerManager)?.isInteractive ?: true
    // Attach the overlay synchronously first so Android 15+ sees an active alert window
    // before evaluating startForeground() during background START_STICKY recreation.
    refreshOverlaySync()
    if (!tryPromoteForeground(includeProjection = false)) {
      if (handle != null) {
        mainHandler.postDelayed({
          if (!foregroundPromoted && handle != null) {
            tryPromoteForeground(includeProjection = false)
          }
        }, 350)
      } else if (!MainActivity.isForeground) {
        stopSelf()
        return
      }
    }
    val exec = Executors.newSingleThreadScheduledExecutor()
    scheduler = exec
    exec.execute {
      lastScreenshotId = queryLatestScreenshotId(this)
      lastFileTimestamp = latestScreenshotFile()?.lastModified() ?: System.currentTimeMillis()
    }
    registerMediaObserver()
    ContextCompat.registerReceiver(
      this,
      screenReceiver,
      IntentFilter().apply {
        addAction(Intent.ACTION_SCREEN_OFF)
        addAction(Intent.ACTION_SCREEN_ON)
        addAction(Intent.ACTION_USER_PRESENT)
      },
      ContextCompat.RECEIVER_NOT_EXPORTED,
    )
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    when (intent?.action) {
      ACTION_CAPTURE_NOW -> requestCapture(this)
      ACTION_PROJECTION_READY -> {
        val resultCode = intent.getIntExtra(EXTRA_RESULT_CODE, Activity.RESULT_CANCELED)
        val resultData = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
          intent.getParcelableExtra(EXTRA_RESULT_DATA, Intent::class.java)
        } else {
          @Suppress("DEPRECATION")
          intent.getParcelableExtra(EXTRA_RESULT_DATA)
        }
        if (resultCode == Activity.RESULT_OK && resultData != null) {
          captureSingleFrame(resultCode, resultData)
          return START_STICKY
        }
        cancelCaptureWait()
      }
      ACTION_POLL_BURST -> {
        pollBurst()
        if (!shouldRun(this)) {
          scheduler?.schedule({ stopIfIdle() }, 4500, TimeUnit.MILLISECONDS)
        }
      }
      else -> refreshOverlay()
    }
    if (!shouldRun(this) && !projectionActive && System.currentTimeMillis() >= forceOpenUntil) {
      stopSelf()
      return START_NOT_STICKY
    }
    return START_STICKY
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    refreshOverlay()
  }

  override fun onTaskRemoved(rootIntent: Intent?) {
    MainActivity.isForeground = false
    appForeground = false
    mainHandler.post {
      if (handle == null) {
        refreshOverlaySync()
      } else {
        evaluateOverlay()
      }
    }
    super.onTaskRemoved(rootIntent)
  }

  override fun onDestroy() {
    foregroundPromoted = false
    runCatching { unregisterReceiver(screenReceiver) }
    removeOverlay()
    observer?.let { contentResolver.unregisterContentObserver(it) }
    observer = null
    debouncedCheck?.cancel(false)
    debouncedCheck = null
    scheduler?.shutdownNow()
    scheduler = null
    if (instance === this) {
      instance = null
    }
    super.onDestroy()
  }

  fun refreshOverlay() {
    mainHandler.post {
      refreshOverlaySync()
    }
  }

  private fun refreshOverlaySync() {
    removeOverlay()
    if (OverlayPrefs.enabled(this) && Settings.canDrawOverlays(this)) {
      val p = CapturePanel(
        this,
        { requestCapture(this) },
        ::sendLatest,
        ::sendClipboard,
        ::openApp,
      )
      panel = p
      handle = EdgeHandle(this) { p.show(it) }.also { it.show() }
      evaluateOverlay()
    } else {
      stopIfIdle()
    }
  }

  private fun onSyncRequested() {
    mainHandler.post {
      appForeground = MainActivity.isForeground
      refreshOverlaySync()
      if (MainActivity.isForeground && !foregroundPromoted && shouldRun(this)) {
        tryPromoteForeground(includeProjection = false)
      }
    }
  }

  fun onAppForeground(foreground: Boolean) {
    appForeground = foreground
    mainHandler.post { evaluateOverlay() }
  }

  fun beginCaptureWait() {
    capturing = true
    mainHandler.post { evaluateOverlay() }
  }

  fun cancelCaptureWait() {
    capturing = false
    mainHandler.post {
      evaluateOverlay()
      stopIfIdle()
    }
  }

  private fun removeOverlay() {
    panel?.dismiss(animate = false)
    handle?.remove()
    panel = null
    handle = null
    dismissBubble()
  }

  private fun evaluateOverlay() {
    val visible = screenInteractive && !appForeground && !capturing
    handle?.setVisible(visible)
    if (!visible) {
      panel?.dismiss(animate = false)
      dismissBubble()
    }
  }

  /** Shown after a screenshot lands in the inbox instead of opening the app outright. */
  private fun showBubble() {
    MainActivity.onExternalInboxWritten()
    mainHandler.post {
      if (!Settings.canDrawOverlays(this) || appForeground) {
        openSendPanel(this, mainHandler)
        return@post
      }
      dismissBubble()
      bubble = ScreenshotBubble(
        this,
        onEdit = { openSendPanel(this, mainHandler) },
        onSend = ::sendInboxNatively,
      ).also { it.show() }
    }
  }

  private fun dismissBubble() {
    bubble?.dismiss(animate = false)
    bubble = null
  }

  /** Bubble action: send without opening the app. Only a problem the app can fix falls back to it. */
  private fun sendInboxNatively() {
    val exec = scheduler ?: run {
      openSendPanel(this, mainHandler)
      return
    }
    exec.execute {
      val result = runCatching { NativeBridge.sendInbox(dataDir.absolutePath, null) }
        .getOrNull()
        ?.let { raw -> runCatching { JSONObject(raw) }.getOrNull() }
      mainHandler.post { onNativeSendFinished(result) }
    }
  }

  private fun onNativeSendFinished(result: JSONObject?) {
    if (result?.optBoolean("ok", false) == true) {
      val name = result.optString("pcName", "")
      val text = when (result.optString("receipt", "received")) {
        "copied" -> "Copied, ready to paste."
        "stored" -> "Stored in history."
        else -> "Received."
      }
      updateNotification(if (name.isEmpty()) "Sent" else "Sent to $name", text)
      return
    }
    when (result?.optString("code", "internal")) {
      // The app already took the inbox; there is nothing left to send.
      "no-inbox" -> Unit
      // Only the app can fix these: nothing paired, a key that is no longer trusted, a broken install.
      "no-host", "not-trusted", "expired", "internal" -> openSendPanel(this, mainHandler)
      // The network or the image failed. The files stay in the inbox, so Edit still works.
      else -> updateNotification("Couldn't send", "Tap to open TossIt and try again.")
    }
  }

  private fun stopIfIdle() {
    if (!shouldRun(this) && !projectionActive && System.currentTimeMillis() >= forceOpenUntil) {
      stopSelf()
    }
  }

  private fun sendClipboard() {
    val intent = Intent(this, MainActivity::class.java).apply {
      action = MainActivity.ACTION_SEND_CLIPBOARD
      addFlags(
        Intent.FLAG_ACTIVITY_NEW_TASK or
          Intent.FLAG_ACTIVITY_REORDER_TO_FRONT or
          Intent.FLAG_ACTIVITY_SINGLE_TOP,
      )
    }
    launchActivityFromService(this, intent)
  }

  private fun openApp() {
    val intent = Intent(this, MainActivity::class.java).apply {
      addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT)
    }
    launchActivityFromService(this, intent)
  }

  private fun captureSingleFrame(resultCode: Int, resultData: Intent) {
    projectionActive = true
    capturing = true
    evaluateOverlay()
    try {
      promoteForeground(includeProjection = true)
    } catch (_: Exception) {
      finishProjectionCapture()
      return
    }
    val manager = getSystemService(MEDIA_PROJECTION_SERVICE) as? MediaProjectionManager
    val projection = try {
      manager?.getMediaProjection(resultCode, resultData)
    } catch (_: Exception) {
      null
    }
    if (projection == null) {
      finishProjectionCapture()
      return
    }

    val done = AtomicBoolean(false)
    var virtualDisplay: VirtualDisplay? = null
    var reader: ImageReader? = null

    val cleanup = Runnable {
      if (!done.compareAndSet(false, true)) return@Runnable
      runCatching { reader?.setOnImageAvailableListener(null, null) }
      runCatching { virtualDisplay?.release() }
      runCatching { reader?.close() }
      runCatching { projection.stop() }
      finishProjectionCapture()
    }

    projection.registerCallback(
      object : MediaProjection.Callback() {
        override fun onStop() {
          cleanup.run()
        }
      },
      mainHandler,
    )

    // Wait briefly so the system consent dialog finishes fading out before reading pixels.
    mainHandler.postDelayed({
      if (done.get()) return@postDelayed
      val (width, height, densityDpi) = screenMetrics()
      if (width <= 0 || height <= 0) {
        cleanup.run()
        return@postDelayed
      }
      val imageReader = ImageReader.newInstance(width, height, PixelFormat.RGBA_8888, 2)
      reader = imageReader
      imageReader.setOnImageAvailableListener({ ir ->
        val img = try {
          ir.acquireLatestImage()
        } catch (_: Exception) {
          null
        } ?: return@setOnImageAvailableListener

        if (!done.compareAndSet(false, true)) {
          img.close()
          return@setOnImageAvailableListener
        }
        val bitmap = try {
          val plane = img.planes[0]
          val pixelStride = plane.pixelStride
          val rowStride = plane.rowStride
          val rowPadding = rowStride - pixelStride * width
          val padded = Bitmap.createBitmap(
            width + (rowPadding / pixelStride).coerceAtLeast(0),
            height,
            Bitmap.Config.ARGB_8888,
          )
          padded.copyPixelsFromBuffer(plane.buffer)
          if (padded.width == width) {
            padded
          } else {
            Bitmap.createBitmap(padded, 0, 0, width, height).also { padded.recycle() }
          }
        } catch (_: Exception) {
          null
        } finally {
          img.close()
          runCatching { ir.setOnImageAvailableListener(null, null) }
          runCatching { virtualDisplay?.release() }
          runCatching { ir.close() }
          runCatching { projection.stop() }
        }

        val exec = scheduler
        if (bitmap != null && exec != null && !exec.isShutdown) {
          exec.execute {
            val wrote = try {
              Inbox.write(dataDir, listOf(bitmap), lossless = true)
            } finally {
              bitmap.recycle()
            }
            mainHandler.post {
              finishProjectionCapture()
              if (wrote) {
                showBubble()
              }
            }
          }
        } else {
          bitmap?.recycle()
          finishProjectionCapture()
        }
      }, mainHandler)

      try {
        virtualDisplay = projection.createVirtualDisplay(
          "fast-share-shot",
          width,
          height,
          densityDpi,
          DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
          imageReader.surface,
          null,
          mainHandler,
        )
      } catch (_: Exception) {
        cleanup.run()
        return@postDelayed
      }

      // Safety bound so MediaProjection is always released even on static or protected screens.
      mainHandler.postDelayed(cleanup, 2000)
    }, 160)
  }

  private fun finishProjectionCapture() {
    projectionActive = false
    capturing = false
    mainHandler.post {
      evaluateOverlay()
      if (shouldRun(this)) {
        tryPromoteForeground(includeProjection = false)
      } else {
        stopSelf()
      }
    }
  }

  private fun tryPromoteForeground(includeProjection: Boolean): Boolean {
    return try {
      promoteForeground(includeProjection)
      foregroundPromoted = true
      true
    } catch (e: Exception) {
      Log.w(TAG, "startForeground not allowed in current state", e)
      false
    }
  }

  private fun screenMetrics(): Triple<Int, Int, Int> {
    val wm = getSystemService(WINDOW_SERVICE) as WindowManager
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      val bounds = wm.currentWindowMetrics.bounds
      Triple(bounds.width(), bounds.height(), resources.configuration.densityDpi)
    } else {
      val dm = DisplayMetrics()
      @Suppress("DEPRECATION")
      wm.defaultDisplay.getRealMetrics(dm)
      Triple(dm.widthPixels, dm.heightPixels, dm.densityDpi)
    }
  }

  private fun promoteForeground(includeProjection: Boolean) {
    val channelId = CHANNEL_ID
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val nm = getSystemService(NotificationManager::class.java)
      val channel = NotificationChannel(
        channelId,
        "Fast Share Quick Capture",
        NotificationManager.IMPORTANCE_LOW,
      ).apply {
        description = "Keeps the Fast Share quick capture handle or screenshot watcher ready"
        setShowBadge(false)
      }
      nm?.createNotificationChannel(channel)
    }
    val notification = buildNotification("Fast Share ready", "Quick capture is active")

    if (Build.VERSION.SDK_INT >= 34) {
      val fgsType = if (includeProjection) {
        ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE or
          ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION
      } else {
        ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
      }
      startForeground(NOTIF_ID, notification, fgsType)
    } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && includeProjection) {
      startForeground(
        NOTIF_ID,
        notification,
        ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION,
      )
    } else {
      startForeground(NOTIF_ID, notification)
    }
  }

  private fun buildNotification(title: String, text: String): Notification {
    val openIntent = Intent(this, MainActivity::class.java).apply {
      addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
    }
    val pendingIntent = PendingIntent.getActivity(
      this,
      0,
      openIntent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
    return NotificationCompat.Builder(this, CHANNEL_ID)
      .setSmallIcon(android.R.drawable.ic_menu_share)
      .setContentTitle(title)
      .setContentText(text)
      .setPriority(NotificationCompat.PRIORITY_LOW)
      .setOngoing(true)
      .setContentIntent(pendingIntent)
      .build()
  }

  /** Replaces the ongoing notification's text without touching the foreground state. */
  private fun updateNotification(title: String, text: String) {
    val nm = getSystemService(NotificationManager::class.java) ?: return
    runCatching { nm.notify(NOTIF_ID, buildNotification(title, text)) }
  }

  private fun registerMediaObserver() {
    val contentObserver = object : ContentObserver(mainHandler) {
      override fun onChange(selfChange: Boolean, uri: Uri?) {
        super.onChange(selfChange, uri)
        val exec = scheduler ?: return
        debouncedCheck?.cancel(false)
        debouncedCheck = exec.schedule({ checkForNewScreenshot() }, 250, TimeUnit.MILLISECONDS)
      }
    }
    contentResolver.registerContentObserver(
      MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
      true,
      contentObserver,
    )
    observer = contentObserver
  }

  private fun latestScreenshotFile(): File? {
    return try {
      val dirs = listOf(
        File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES), "Screenshots"),
        File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DCIM), "Screenshots"),
      )
      dirs
        .filter { it.exists() && it.isDirectory }
        .flatMap { dir ->
          dir.listFiles()?.filter { file ->
            file.isFile &&
              !file.name.startsWith(".") &&
              file.length() > 1024 &&
              (file.name.endsWith(".png", true) || file.name.endsWith(".jpg", true) || file.name.endsWith(".jpeg", true))
          } ?: emptyList()
        }
        .maxByOrNull { it.lastModified() }
    } catch (_: Exception) {
      null
    }
  }

  @Synchronized
  private fun checkForNewScreenshot() {
    val open = OverlayPrefs.openOnScreenshot(this) || System.currentTimeMillis() < forceOpenUntil
    if (!open) return

    val latestId = queryLatestScreenshotId(this)
    if (latestId > 0L && latestId != lastScreenshotId) {
      lastScreenshotId = latestId
      val uri = ContentUris.withAppendedId(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, latestId)
      if (Inbox.writeUris(this, dataDir, listOf(uri))) {
        lastFileTimestamp = latestScreenshotFile()?.lastModified() ?: System.currentTimeMillis()
        showBubble()
        return
      }
    }

    val newestFile = latestScreenshotFile()
    if (newestFile != null && newestFile.lastModified() > lastFileTimestamp) {
      lastFileTimestamp = newestFile.lastModified()
      if (Inbox.writeFile(dataDir, newestFile)) {
        lastScreenshotId = queryLatestScreenshotId(this).coerceAtLeast(lastScreenshotId)
        showBubble()
      }
    }
  }

  /** Panel action: send the newest screenshot already in the gallery. */
  fun sendLatest() {
    scheduler?.execute {
      val id = queryLatestScreenshotId(this)
      val uri = ContentUris.withAppendedId(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, id)
      if (id > 0L && Inbox.writeUris(this, dataDir, listOf(uri))) {
        showBubble()
      }
    }
  }

  fun pollBurst() {
    forceOpenUntil = System.currentTimeMillis() + 4000
    val exec = scheduler ?: return
    for (delayMs in listOf(250L, 550L, 900L, 1400L, 2000L)) {
      exec.schedule({ checkForNewScreenshot() }, delayMs, TimeUnit.MILLISECONDS)
    }
  }

  companion object {
    private const val TAG = "FastShareCapture"
    private const val NOTIF_ID = 4765
    private const val CHANNEL_ID = "fast_share_capture_watcher"
    const val ACTION_SYNC = "com.alexnguyen03.fastshare.SYNC"
    const val ACTION_CAPTURE_NOW = "com.alexnguyen03.fastshare.CAPTURE_NOW"
    const val ACTION_PROJECTION_READY = "com.alexnguyen03.fastshare.PROJECTION_READY"
    const val ACTION_POLL_BURST = "com.alexnguyen03.fastshare.POLL_BURST"
    private const val EXTRA_RESULT_CODE = "result_code"
    private const val EXTRA_RESULT_DATA = "result_data"

    @Volatile var instance: FastShareCaptureService? = null

    fun shouldRun(ctx: Context): Boolean {
      return OverlayPrefs.openOnScreenshot(ctx) ||
        (OverlayPrefs.enabled(ctx) && Settings.canDrawOverlays(ctx))
    }

    fun sync(ctx: Context) {
      try {
        val live = instance
        if (shouldRun(ctx)) {
          if (live != null) {
            live.onSyncRequested()
            return
          }
          val intent = Intent(ctx, FastShareCaptureService::class.java).apply {
            action = ACTION_SYNC
          }
          if (MainActivity.isForeground) {
            ContextCompat.startForegroundService(ctx, intent)
          } else if (OverlayPrefs.enabled(ctx) && Settings.canDrawOverlays(ctx)) {
            ctx.startService(intent)
          }
        } else {
          if (live != null) {
            live.refreshOverlay()
          } else {
            ctx.stopService(Intent(ctx, FastShareCaptureService::class.java))
          }
        }
      } catch (_: Exception) {
      }
    }

    fun requestCapture(ctx: Context) {
      instance?.beginCaptureWait()
      val intent = Intent(ctx, ScreenCaptureActivity::class.java).apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
      }
      launchActivityFromService(ctx, intent)
    }

    fun startProjectionCapture(ctx: Context, resultCode: Int, data: Intent) {
      try {
        val intent = Intent(ctx, FastShareCaptureService::class.java).apply {
          action = ACTION_PROJECTION_READY
          putExtra(EXTRA_RESULT_CODE, resultCode)
          putExtra(EXTRA_RESULT_DATA, data)
        }
        ContextCompat.startForegroundService(ctx, intent)
      } catch (_: Exception) {
        onCaptureCancelled()
      }
    }

    fun onCaptureCancelled() {
      instance?.cancelCaptureWait()
    }

    internal fun launchActivityFromService(ctx: Context, intent: Intent) {
      try {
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
          ctx.startActivity(intent, options.toBundle())
        } else {
          ctx.startActivity(intent)
        }
      } catch (_: Exception) {
      }
    }

    internal fun queryLatestScreenshotId(ctx: Context): Long {
      return try {
        val projection = arrayOf(
          MediaStore.Images.Media._ID,
          MediaStore.Images.Media.DISPLAY_NAME,
          MediaStore.Images.Media.RELATIVE_PATH,
          MediaStore.Images.Media.IS_PENDING,
        )
        val selection = "${MediaStore.Images.Media.IS_PENDING} = 0 AND (" +
          "LOWER(${MediaStore.Images.Media.DISPLAY_NAME}) LIKE ? OR " +
          "LOWER(${MediaStore.Images.Media.RELATIVE_PATH}) LIKE ?)"
        val args = arrayOf("%screenshot%", "%screenshots%")
        val cursor = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
          val queryArgs = Bundle().apply {
            putString(ContentResolver.QUERY_ARG_SQL_SELECTION, selection)
            putStringArray(ContentResolver.QUERY_ARG_SQL_SELECTION_ARGS, args)
            putString(ContentResolver.QUERY_ARG_SQL_SORT_ORDER, "${MediaStore.Images.Media._ID} DESC")
            putInt(ContentResolver.QUERY_ARG_LIMIT, 5)
          }
          ctx.contentResolver.query(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, projection, queryArgs, null)
        } else {
          ctx.contentResolver.query(
            MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
            projection,
            selection,
            args,
            "${MediaStore.Images.Media._ID} DESC",
          )
        }
        cursor?.use { c ->
          var scanned = 0
          while (c.moveToNext() && scanned < 20) {
            scanned++
            val id = c.getLong(0)
            val name = c.getString(1) ?: ""
            val rel = c.getString(2) ?: ""
            val pending = c.getInt(3)
            if (
              pending == 0 &&
              (name.contains("Screenshot", ignoreCase = true) || rel.contains("Screenshots", ignoreCase = true))
            ) {
              return id
            }
          }
          -1L
        } ?: -1L
      } catch (_: Exception) {
        -1L
      }
    }

    internal fun openSendPanel(ctx: Context, handler: Handler) {
      MainActivity.onExternalInboxWritten()
      handler.post {
        val intent = Intent(ctx, MainActivity::class.java).apply {
          action = MainActivity.ACTION_OPEN_INBOX
          addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK or
              Intent.FLAG_ACTIVITY_REORDER_TO_FRONT or
              Intent.FLAG_ACTIVITY_SINGLE_TOP,
          )
        }
        launchActivityFromService(ctx, intent)
        MainActivity.dispatchInboxIfManifestExists(ctx.dataDir)
      }
    }
  }
}
