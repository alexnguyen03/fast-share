package com.alexnguyen03.fastshare

import android.animation.ValueAnimator
import android.content.Context
import android.content.res.ColorStateList
import android.graphics.PixelFormat
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.view.animation.AnimationUtils
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView

/**
 * Bubble shown right after a screenshot lands in the inbox: Edit (open the app's editor) or
 * Send (toss straight to the last-used PC). Sized to its own content, not full-screen, so it
 * never blocks the app underneath; [WindowManager.LayoutParams.FLAG_WATCH_OUTSIDE_TOUCH] lets a
 * tap outside dismiss it without swallowing that tap.
 */
class ScreenshotBubble(
  private val ctx: Context,
  private val onEdit: () -> Unit,
  private val onSend: () -> Unit,
) {
  private val wm = ctx.getSystemService(Context.WINDOW_SERVICE) as WindowManager
  private val density = ctx.resources.displayMetrics.density
  private val handler = Handler(Looper.getMainLooper())
  private var view: LinearLayout? = null
  private val autoClose = Runnable { dismiss() }

  private fun animated() =
    Build.VERSION.SDK_INT < Build.VERSION_CODES.O || ValueAnimator.areAnimatorsEnabled()

  fun show() {
    if (view != null || !Settings.canDrawOverlays(ctx)) return
    val palette = Palette(ctx)
    val root = LinearLayout(ctx).apply {
      orientation = LinearLayout.HORIZONTAL
      setPadding(dp(6), dp(6), dp(6), dp(6))
      background = GradientDrawable().apply {
        cornerRadius = 24 * density
        setColor(palette.surface)
      }
      elevation = 4 * density
      alpha = 0f
    }
    root.addView(item(palette, R.drawable.ic_pencil, R.string.bubble_edit, onEdit))
    root.addView(item(palette, R.drawable.ic_send, R.string.bubble_send, onSend))
    root.setOnTouchListener { _, event ->
      if (event.actionMasked == MotionEvent.ACTION_OUTSIDE) {
        dismiss()
        true
      } else {
        restartTimer()
        false
      }
    }

    val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
    } else {
      @Suppress("DEPRECATION")
      WindowManager.LayoutParams.TYPE_PHONE
    }
    val params = WindowManager.LayoutParams(
      WindowManager.LayoutParams.WRAP_CONTENT,
      WindowManager.LayoutParams.WRAP_CONTENT,
      type,
      WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
        WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
        WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL or
        WindowManager.LayoutParams.FLAG_WATCH_OUTSIDE_TOUCH,
      PixelFormat.TRANSLUCENT,
    ).apply {
      gravity = Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL
      y = dp(96)
    }
    try {
      wm.addView(root, params)
    } catch (_: Exception) {
      return
    }
    view = root
    zoomIn(root)
    restartTimer()
  }

  fun dismiss(animate: Boolean = true) {
    handler.removeCallbacks(autoClose)
    val root = view ?: return
    view = null
    val remove = Runnable {
      root.animate().cancel()
      runCatching { wm.removeViewImmediate(root) }
    }
    if (!animate || !animated()) {
      remove.run()
      return
    }
    root.animate().alpha(0f).scaleY(0.6f).setDuration(ZOOM_OUT_MS)
      .setInterpolator(AnimationUtils.loadInterpolator(ctx, android.R.interpolator.fast_out_linear_in))
      .withEndAction(remove).start()
  }

  private fun restartTimer() {
    handler.removeCallbacks(autoClose)
    handler.postDelayed(autoClose, AUTO_HIDE_MS)
  }

  private fun zoomIn(root: View) {
    if (!animated()) {
      root.alpha = 1f
      return
    }
    root.pivotY = root.height.toFloat()
    root.scaleY = 0.6f
    root.setLayerType(View.LAYER_TYPE_HARDWARE, null)
    root.animate().alpha(1f).scaleY(1f).setDuration(ZOOM_IN_MS)
      .setInterpolator(AnimationUtils.loadInterpolator(ctx, android.R.interpolator.fast_out_slow_in))
      .start()
  }

  private fun item(palette: Palette, icon: Int, label: Int, action: () -> Unit): LinearLayout {
    val iconSize = (28 * density).toInt()
    return LinearLayout(ctx).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
      setPadding(dp(16), dp(10), dp(16), dp(10))
      background = RippleDrawable(
        ColorStateList.valueOf((palette.accent and 0x00FFFFFF) or 0x33000000),
        null,
        GradientDrawable().apply { cornerRadius = 18 * density },
      )
      addView(
        ImageView(ctx).apply {
          layoutParams = LinearLayout.LayoutParams(iconSize, iconSize)
          setImageResource(icon)
          setColorFilter(palette.accent)
        },
      )
      addView(
        TextView(ctx).apply {
          text = ctx.getString(label)
          setTextColor(palette.accent)
          textSize = 15f
          setPadding(dp(8), 0, 0, 0)
        },
      )
      setOnClickListener {
        dismiss(animate = false)
        action()
      }
    }
  }

  private fun dp(v: Int) = (v * density).toInt()

  companion object {
    private const val ZOOM_IN_MS = 220L
    private const val ZOOM_OUT_MS = 180L
    private const val AUTO_HIDE_MS = 6000L
  }
}
