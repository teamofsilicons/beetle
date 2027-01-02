package com.teamofsilicons.beetle.notify

import com.teamofsilicons.beetle.ui.PhFill
import com.teamofsilicons.beetle.R
import androidx.core.content.res.ResourcesCompat
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapShader
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Shader
import android.graphics.Typeface
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.asAndroidPath
import androidx.compose.ui.graphics.lerp
import com.teamofsilicons.beetle.ui.squirclePath
import androidx.compose.ui.graphics.toArgb
import androidx.core.graphics.createBitmap
import androidx.core.graphics.drawable.IconCompat
import coil3.SingletonImageLoader
import coil3.request.ErrorResult
import coil3.request.ImageRequest
import coil3.request.SuccessResult
import coil3.request.allowHardware
import coil3.toBitmap
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.data.Who
import com.teamofsilicons.beetle.ui.Creature
import com.teamofsilicons.beetle.ui.Ui
import com.teamofsilicons.beetle.ui.initials
import com.teamofsilicons.beetle.ui.toneOf
import kotlinx.coroutines.withTimeoutOrNull

/**
 * What a face is drawn from, so one kept for a moment is never handed to someone drawn otherwise:
 * the same id can come with or without its uuid or seed (a line's sender has neither), and those
 * are what a creature and a person's colour are made of.
 */
internal fun faceKey(who: Who, group: Boolean, px: Int): String = "${who.id}|${who.photo}|${who.creature}|${who.uuid}|${who.label}|$group|$px"

/** Whether a face just made is kept for next time: a photo that loaded, or the drawing of someone with no photo. Not a drawing that stands in for a photo that failed. */
internal fun keeps(link: String?, loaded: Boolean): Boolean = loaded || link.isNullOrBlank()

/** Faces for notifications: the same as the app draws them (ui/Avatar.kt), as bitmaps. */
object Pictures {
    private val cache = android.util.LruCache<String, Bitmap>(48)
    /** Photos that were asked for and are none: a link that leads nowhere, or to something else. */
    private val none = android.util.LruCache<String, Boolean>(48)
    private const val LONG = 6_000L

    /** Whether [who]'s photo has yet to come: what [of] gave is the face drawn in its place. */
    fun lacks(who: Who, group: Boolean = false): Boolean {
        val photo = who.photo ?: return false
        return cache.get(faceKey(who, group, 144)) == null && cache.get("a|" + faceKey(who, group, 216)) == null && none.get(Beetle.api.url(photo)) == null
    }

    /** [who]'s face; a photo is waited for as long as [wait]. */
    suspend fun of(context: Context, who: Who, group: Boolean = false, px: Int = 144, wait: Long = LONG): Bitmap {
        val key = faceKey(who, group, px)
        cache.get(key)?.let { return it }
        // A link of Beetle's own (/api/media?…, a group's picture) is read from Beetle's address, signed in as the app is.
        val photo = who.photo?.let { load(context, Beetle.api.url(it), px, wait) }
        val made = photo?.let { cropped(it, px) } ?: drawn(context, who, group, px)
        // What was drawn because the photo would not load is not kept in the photo's place: next time it is asked for again.
        if (keeps(who.photo, photo != null)) cache.put(key, made)
        return made
    }

    suspend fun icon(context: Context, who: Who, group: Boolean = false, wait: Long = LONG): IconCompat = IconCompat.createWithBitmap(of(context, who, group, wait = wait))

    /**
     * A face as an adaptive icon, for shortcuts and bubbles: drawn to the edges of a 108 dp canvas,
     * so whatever shape the launcher cuts it to, the face fills it.
     */
    suspend fun adaptive(context: Context, who: Who, group: Boolean = false, px: Int = 216, wait: Long = LONG): IconCompat {
        val key = "a|" + faceKey(who, group, px)
        val made = cache.get(key) ?: run {
            val photo = who.photo?.let { load(context, Beetle.api.url(it), px, wait) }
            (photo?.let { square(it, px) } ?: drawn(context, who, group, px, full = true)).also { if (keeps(who.photo, photo != null)) cache.put(key, it) }
        }
        return IconCompat.createWithAdaptiveBitmap(made)
    }

    private suspend fun load(context: Context, url: String, px: Int, wait: Long): Bitmap? = withTimeoutOrNull(wait) {
        val request = ImageRequest.Builder(context).data(url).size(px).allowHardware(false).build()
        when (val got = SingletonImageLoader.get(context).execute(request)) {
            is SuccessResult -> got.image.toBitmap()
            // Out of reach is one thing (an IOException); an answer that is no picture stays none.
            is ErrorResult -> { if (got.throwable !is java.io.IOException) none.put(url, true); null }
        }
    }

    private fun square(src: Bitmap, px: Int): Bitmap {
        val out = createBitmap(px, px)
        val scale = px.toFloat() / minOf(src.width, src.height)
        val m = android.graphics.Matrix().apply { setScale(scale, scale); postTranslate((px - src.width * scale) / 2f, (px - src.height * scale) / 2f) }
        Canvas(out).drawBitmap(src, m, Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG))
        return out
    }

    private fun facePath(side: Int): android.graphics.Path {
        val r = side / 2f
        return squirclePath(Size(side.toFloat(), side.toFloat()), r, r, r, r).asAndroidPath()
    }

    private fun cropped(src: Bitmap, px: Int): Bitmap {
        val out = createBitmap(px, px)
        val canvas = Canvas(out)
        val scale = px.toFloat() / minOf(src.width, src.height)
        val shader = BitmapShader(src, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP).apply {
            setLocalMatrix(android.graphics.Matrix().apply {
                setScale(scale, scale)
                postTranslate((px - src.width * scale) / 2f, (px - src.height * scale) / 2f)
            })
        }
        canvas.drawPath(facePath(px), Paint(Paint.ANTI_ALIAS_FLAG).apply { this.shader = shader })
        return out
    }

    /**
     * The face the app draws; [full] fills the square (an adaptive icon, whose visible circle is 2/3 of it).
     * A group with no picture (or one that would not load) is the people icon on its colour, never letters.
     */
    private fun drawn(context: Context, who: Who, group: Boolean, px: Int, full: Boolean = false): Bitmap {
        val out = createBitmap(px, px)
        val canvas = Canvas(out)
        val paint = Paint(Paint.ANTI_ALIAS_FLAG)
        val r = px / 2f
        val k = if (full) 2f / 3f else 1f
        when {
            who.isSilicon && !group -> {
                val look = Creature.look(who.creature)
                paint.color = lerp(Ui.background, look.colors[0], 0.22f).toArgb()
                if (full) canvas.drawRect(0f, 0f, px.toFloat(), px.toFloat(), paint) else canvas.drawPath(facePath(px), paint)
                val inner = px * 0.74f * k
                val scale = inner / look.size.toFloat()
                val x0 = (px - inner) / 2f
                val cellPaint = Paint()
                for (cell in look.cells) {
                    cellPaint.color = cell.color.toArgb()
                    val x = x0 + ((cell.c - look.left) * scale).toFloat()
                    val y = x0 + ((cell.r - look.top) * scale).toFloat()
                    canvas.drawRect(x, y, x + scale + 0.5f, y + scale + 0.5f, cellPaint)
                }
            }
            else -> {
                val tone = toneOf(if (group) who.id.ifBlank { who.name } else who.uuid ?: who.id.ifBlank { who.name })
                paint.color = tone.tint.toArgb()
                if (full) canvas.drawRect(0f, 0f, px.toFloat(), px.toFloat(), paint) else canvas.drawPath(facePath(px), paint)
                paint.color = tone.ink.toArgb()
                paint.textAlign = Paint.Align.CENTER
                val people = if (group) runCatching { ResourcesCompat.getFont(context, R.font.phosphor_fill) }.getOrNull() else null
                paint.textSize = px * (if (people != null) 0.45f else 0.36f) * k
                paint.typeface = people ?: Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
                val text = if (people != null) PhFill.UsersThree else if (group) "#" else initials(who.name.ifBlank { who.id })
                val y = r - (paint.descent() + paint.ascent()) / 2
                canvas.drawText(text, r, y, paint)
            }
        }
        return out
    }
}
