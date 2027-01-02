package com.teamofsilicons.beetle.ui

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ImageDecoder
import android.graphics.Paint
import android.graphics.Rect
import android.net.Uri
import android.os.Build
import androidx.core.graphics.createBitmap
import java.io.ByteArrayOutputStream

/** The square cut from the middle of a [w] x [h] photo, and the side it is drawn at: never more than [most], never bigger than it is. */
data class Cut(val left: Int, val top: Int, val side: Int, val out: Int)

fun squareCut(w: Int, h: Int, most: Int = 512): Cut? {
    if (w <= 0 || h <= 0) return null
    val side = minOf(w, h)
    return Cut((w - side) / 2, (h - side) / 2, side, minOf(side, most))
}

/** How much of a photo can be skipped while reading it (a power of two) and still leave [most] across its short side. */
fun sampleFor(w: Int, h: Int, most: Int = 512): Int {
    var n = 1
    while (minOf(w, h) / (n * 2) >= most) n *= 2
    return n
}

/**
 * A photo the carbon picked, made ready to be a group's picture: the middle of it as a square
 * JPEG, 512 px at most (Beetle takes 2 MB). Null when it is not a picture that can be read.
 */
fun groupPicture(context: Context, uri: Uri): ByteArray? = runCatching {
    val src = readPicture(context, uri) ?: return null
    val cut = squareCut(src.width, src.height) ?: return null
    val out = createBitmap(cut.out, cut.out)
    Canvas(out).apply {
        drawColor(Color.WHITE)                                   // a see-through picture gets white behind it, not black
        drawBitmap(src, Rect(cut.left, cut.top, cut.left + cut.side, cut.top + cut.side), Rect(0, 0, cut.out, cut.out), Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG))
    }
    ByteArrayOutputStream().also { out.compress(Bitmap.CompressFormat.JPEG, 88, it) }.toByteArray()
}.getOrNull()

/** The photo, no larger than it needs to be, and turned as the camera held it (Android 9 and later). */
internal fun readPicture(context: Context, uri: Uri): Bitmap? {
    if (Build.VERSION.SDK_INT >= 28) return ImageDecoder.decodeBitmap(ImageDecoder.createSource(context.contentResolver, uri)) { d, info, _ ->
        d.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
        d.setTargetSampleSize(sampleFor(info.size.width, info.size.height))
    }
    val size = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    context.contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, size) }
    val read = BitmapFactory.Options().apply { inSampleSize = sampleFor(size.outWidth, size.outHeight) }
    return context.contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, read) }
}
