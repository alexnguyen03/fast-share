package com.alexnguyen03.fastshare

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream

/** Hands images to the Rust side: `incoming/<names>` plus `manifest.json` (see take_inbox). */
object Inbox {
  private const val MAX_DIRECT_BYTES = 20L * 1024L * 1024L
  private const val MAX_DIMENSION = 4096
  private const val MAX_BATCH = 20

  @Synchronized
  fun write(dataDir: File, bitmaps: List<Bitmap>, lossless: Boolean = false): Boolean {
    if (bitmaps.isEmpty()) return false
    return try {
      val inbox = prepareInbox(dataDir)
      val stamp = System.currentTimeMillis()
      val added = mutableListOf<String>()
      val format = if (lossless) Bitmap.CompressFormat.PNG else Bitmap.CompressFormat.JPEG
      val ext = if (lossless) "png" else "jpg"
      val quality = if (lossless) 100 else 92
      bitmaps.take(MAX_BATCH).forEachIndexed { index, bitmap ->
        val name = "shared-$stamp-$index.$ext"
        FileOutputStream(File(inbox, name)).use { bitmap.compress(format, quality, it) }
        added.add(name)
      }
      commitManifest(inbox, added)
    } catch (_: Exception) {
      false
    }
  }

  /** Streams or downsamples shared URIs one at a time so multi-photo shares never OOM. */
  @Synchronized
  fun writeUris(context: Context, dataDir: File, uris: List<Uri>): Boolean {
    if (uris.isEmpty()) return false
    return try {
      val inbox = prepareInbox(dataDir)
      val stamp = System.currentTimeMillis()
      val added = mutableListOf<String>()
      uris.take(MAX_BATCH).forEachIndexed { index, uri ->
        val stored = copyOrTranscodeUri(context, uri, inbox, stamp, index)
        if (stored != null) {
          added.add(stored)
        }
      }
      if (added.isEmpty()) false else commitManifest(inbox, added)
    } catch (_: Exception) {
      false
    }
  }

  @Synchronized
  fun writeFile(dataDir: File, source: File): Boolean {
    if (!source.isFile || source.length() <= 0L) return false
    return try {
      val inbox = prepareInbox(dataDir)
      val stamp = System.currentTimeMillis()
      val ext = source.extension.lowercase()
      if (ext in setOf("png", "jpg", "jpeg", "gif", "webp") && source.length() <= MAX_DIRECT_BYTES) {
        val name = "shared-$stamp-0.$ext"
        source.copyTo(File(inbox, name), overwrite = true)
        return commitManifest(inbox, listOf(name))
      }
      val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
      BitmapFactory.decodeFile(source.absolutePath, bounds)
      val options = BitmapFactory.Options().apply {
        inSampleSize = sampleSize(bounds.outWidth, bounds.outHeight)
      }
      val bitmap = BitmapFactory.decodeFile(source.absolutePath, options) ?: return false
      val name = "shared-$stamp-0.jpg"
      FileOutputStream(File(inbox, name)).use { bitmap.compress(Bitmap.CompressFormat.JPEG, 92, it) }
      bitmap.recycle()
      commitManifest(inbox, listOf(name))
    } catch (_: Exception) {
      false
    }
  }

  private fun copyOrTranscodeUri(
    context: Context,
    uri: Uri,
    inbox: File,
    stamp: Long,
    index: Int,
  ): String? {
    val mime = context.contentResolver.getType(uri)?.lowercase() ?: ""
    val directExt = when (mime) {
      "image/png" -> "png"
      "image/jpeg", "image/jpg" -> "jpg"
      "image/gif" -> "gif"
      "image/webp" -> "webp"
      else -> null
    }
    if (directExt != null) {
      val name = "shared-$stamp-$index.$directExt"
      val dest = File(inbox, name)
      val copied = copyBounded(context, uri, dest)
      if (copied) return name
      dest.delete()
    }

    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    context.contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds) }
    if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
    val decodeOpts = BitmapFactory.Options().apply {
      inSampleSize = sampleSize(bounds.outWidth, bounds.outHeight)
    }
    val bitmap = context.contentResolver.openInputStream(uri)?.use {
      BitmapFactory.decodeStream(it, null, decodeOpts)
    } ?: return null
    val name = "shared-$stamp-$index.jpg"
    return try {
      FileOutputStream(File(inbox, name)).use { bitmap.compress(Bitmap.CompressFormat.JPEG, 92, it) }
      name
    } finally {
      bitmap.recycle()
    }
  }

  private fun copyBounded(context: Context, uri: Uri, dest: File): Boolean {
    return try {
      context.contentResolver.openInputStream(uri)?.use { input ->
        FileOutputStream(dest).use { output ->
          val buffer = ByteArray(64 * 1024)
          var total = 0L
          while (true) {
            val read = input.read(buffer)
            if (read < 0) break
            total += read
            if (total > MAX_DIRECT_BYTES) return false
            output.write(buffer, 0, read)
          }
          total > 0L
        }
      } ?: false
    } catch (_: Exception) {
      false
    }
  }

  private fun sampleSize(width: Int, height: Int): Int {
    var sample = 1
    var w = width
    var h = height
    while (w > MAX_DIMENSION || h > MAX_DIMENSION) {
      sample *= 2
      w /= 2
      h /= 2
    }
    return sample
  }

  private fun prepareInbox(dataDir: File): File {
    val inbox = File(dataDir, "incoming").apply { mkdirs() }
    val manifestFile = File(inbox, "manifest.json")
    val active = readManifestNames(manifestFile).toSet()
    inbox.listFiles()?.forEach { file ->
      if (file.name.startsWith("shared-") && file.name !in active) {
        file.delete()
      }
    }
    return inbox
  }

  private fun readManifestNames(manifestFile: File): List<String> {
    if (!manifestFile.isFile) return emptyList()
    return try {
      val arr = JSONObject(manifestFile.readText()).optJSONArray("images") ?: return emptyList()
      buildList {
        for (i in 0 until arr.length()) {
          val name = arr.optString(i, "")
          if (name.isNotEmpty() && File(manifestFile.parentFile, name).isFile) {
            add(name)
          }
        }
      }
    } catch (_: Exception) {
      emptyList()
    }
  }

  private fun commitManifest(inbox: File, added: List<String>): Boolean {
    val manifestFile = File(inbox, "manifest.json")
    val merged = (readManifestNames(manifestFile) + added).takeLast(MAX_BATCH)
    val names = JSONArray()
    merged.forEach { names.put(it) }
    val tmp = File(inbox, "manifest.json.tmp")
    tmp.writeText(JSONObject().put("images", names).toString())
    return tmp.renameTo(manifestFile)
  }
}
