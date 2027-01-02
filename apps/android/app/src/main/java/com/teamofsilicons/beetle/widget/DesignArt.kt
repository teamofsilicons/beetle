package com.teamofsilicons.beetle.widget

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.graphics.Typeface
import android.util.Log
import android.util.LruCache
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.core.graphics.createBitmap
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.data.SiliconWidget
import com.teamofsilicons.beetle.ui.Ui
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.security.MessageDigest
import java.time.Instant
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * What drawing one widget's own design needs: its colours (words turn light on a dark ground), and
 * the pictures a widget can't draw itself (icons, rings, charts), each made once.
 */
internal class Draw(
    val context: Context,
    val w: SiliconWidget,
    /** Android's id of the home screen widget it is drawn in. */
    val spot: Int,
    val tapped: Set<String>,
    val now: Instant,
) {
    val tone: Ui.Tone = toneOf(w.tone)
    val ground: Color = groundOf(w.background)
    val dark: Boolean = Design.dark(ground.toArgb())
    val ink: Color = if (dark) Color(0xFFF5F5F5) else Ui.ink
    val muted: Color = if (dark) Color(0xFFB8B8B8) else Ui.textMuted
    val faint: Color = if (dark) Color(0xFF8E8E8E) else Ui.faint
    val track: Color = if (dark) Color(0x29FFFFFF) else Ui.muted
    val line: Color = if (dark) Color(0x29FFFFFF) else Ui.border

    private val density = context.resources.displayMetrics.density
    private val made = HashMap<String, Bitmap>()
    fun px(dp: Float): Int = (dp * density).roundToInt().coerceAtLeast(1)

    private fun toneNamed(name: String?): Ui.Tone? = if (name in TONES) toneOf(name) else null

    /** The whole widget's ground: white unless its silicon gave it a colour. */
    private fun groundOf(name: String?): Color = when (name) {
        null, "white" -> Ui.background
        "ink", "black" -> Color(0xFF111111)
        "muted" -> Ui.muted
        "faint" -> Ui.faint
        else -> toneNamed(name)?.fill ?: Design.hex(name)?.let { Color(it) } ?: Ui.background
    }

    /** A colour as a shape wears it (a bar, an icon, a box's ground): a tone's fill. */
    fun fill(name: String?, otherwise: Color = Ui.blue.fill): Color = when (name) {
        null -> otherwise
        "ink" -> ink
        "muted" -> muted
        "faint" -> faint
        "white" -> Color.White
        "black" -> Color.Black
        else -> toneNamed(name)?.fill ?: Design.hex(name)?.let { Color(it) } ?: otherwise
    }

    /** A colour as words wear it: on a light ground a tone's ink, which reads better than its fill. */
    fun words(name: String?, otherwise: Color = ink): Color = when {
        name == null -> otherwise
        else -> toneNamed(name)?.let { if (dark) it.fill else it.ink } ?: fill(name, otherwise)
    }

    /** A button's ground and words, by its style. */
    fun button(color: String?, style: String): Pair<Color?, Color> {
        val t = toneNamed(color) ?: if (color == null) tone else null
        val solid = t?.fill ?: fill(color)
        return when (style) {
            "fill" -> solid to (if (Design.dark(solid.toArgb())) Color.White else Ui.ink)
            "plain" -> null to (t?.let { if (dark) it.fill else it.ink } ?: solid)
            else -> (if (dark || t == null) solid.copy(alpha = 0.18f) else t.tint) to (t?.let { if (dark) it.fill else it.ink } ?: solid)
        }
    }

    /** A Phosphor icon by its name; null when there is none called that. */
    fun glyph(name: String?, color: Color): Bitmap? = SiliconWidgets.glyphOf(context, name)?.let { sign(it, color) }

    /** One of the app's own icons (a character of its Phosphor font). */
    fun sign(char: String, color: Color, fill: Boolean = false): Bitmap =
        made.getOrPut("g $char ${color.toArgb()} $fill") { Widgets.glyph(context, char, 64, color.toArgb(), fill) }

    /** A ring filled to [value], with [label] inside. */
    fun ring(value: Float, sizeDp: Float, color: Color, label: String?): Bitmap = made.getOrPut("r $value $sizeDp ${color.toArgb()} $label") {
        val px = px(sizeDp)
        val b = createBitmap(px, px)
        val canvas = Canvas(b)
        val stroke = max(px * 0.11f, density * 2f)
        val box = RectF(stroke / 2, stroke / 2, px - stroke / 2, px - stroke / 2)
        val p = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeWidth = stroke; strokeCap = Paint.Cap.ROUND }
        p.color = track.toArgb()
        canvas.drawOval(box, p)
        p.color = color.toArgb()
        if (value > 0f) canvas.drawArc(box, -90f, 360f * value.coerceIn(0f, 1f), false, p)
        if (!label.isNullOrBlank()) {
            val t = Paint(Paint.ANTI_ALIAS_FLAG).apply { this.color = ink.toArgb(); typeface = Typeface.DEFAULT_BOLD; textAlign = Paint.Align.CENTER; textSize = px * 0.26f }
            // Words too wide for the ring get smaller, down to what can still be read.
            val room = px - stroke * 2 - density * 4
            val wide = t.measureText(label)
            if (wide > room) t.textSize = max(t.textSize * room / wide, density * 7f)
            canvas.drawText(label, px / 2f, px / 2f - (t.fontMetrics.ascent + t.fontMetrics.descent) / 2f, t)
        }
        b
    }

    /** A bar filled to [value]. */
    fun bar(value: Float, widthDp: Float, thickDp: Float, color: Color): Bitmap = made.getOrPut("b $value $widthDp $thickDp ${color.toArgb()}") {
        val wPx = px(widthDp.coerceIn(24f, 400f))
        val hPx = px(thickDp)
        val b = createBitmap(wPx, hPx)
        val canvas = Canvas(b)
        val r = hPx / 2f
        val p = Paint(Paint.ANTI_ALIAS_FLAG).apply { this.color = track.toArgb() }
        canvas.drawRoundRect(RectF(0f, 0f, wPx.toFloat(), hPx.toFloat()), r, r, p)
        if (value > 0f) {
            p.color = color.toArgb()
            canvas.drawRoundRect(RectF(0f, 0f, max(wPx * value.coerceIn(0f, 1f), hPx.toFloat()), hPx.toFloat()), r, r, p)
        }
        b
    }

    /** Bars, or a line, of [c]'s numbers, with their labels under them. */
    fun chart(c: Part.Chart, widthDp: Float, heightDp: Float, color: Color): Bitmap = made.getOrPut("c ${c.hashCode()} $widthDp $heightDp ${color.toArgb()}") {
        val wPx = px(widthDp.coerceIn(24f, 400f))
        val hPx = px(heightDp.coerceIn(12f, 300f))
        val b = createBitmap(wPx, hPx)
        val canvas = Canvas(b)
        val n = c.values.size
        val labelled = c.labels.any { it.isNotBlank() } && hPx > density * 34
        val labelH = if (labelled) density * 13f else 0f
        val plotH = hPx - labelH
        val hi = c.max ?: c.values.max()
        val p = Paint(Paint.ANTI_ALIAS_FLAG).apply { this.color = color.toArgb() }
        val xs = FloatArray(n)
        if (c.bars) {
            val lo = min(0f, c.values.min())
            val span = (hi - lo).takeIf { it > 0f } ?: 1f
            val slot = wPx.toFloat() / n
            val gap = (slot * 0.28f).coerceIn(density, density * 6f)
            val barW = max(slot - gap, 1f)
            val r = min(barW / 2f, density * 3f)
            c.values.forEachIndexed { i, v ->
                val h = max(((v - lo) / span).coerceIn(0f, 1f) * plotH, density * 2f)
                val x = i * slot + gap / 2f
                xs[i] = x + barW / 2f
                canvas.drawRoundRect(RectF(x, plotH - h, x + barW, plotH), r, r, p)
            }
        } else {
            val lo = c.values.min()
            val span = (hi - lo).takeIf { it > 0f } ?: 1f
            val stroke = density * 2f
            val inset = density * 4f
            p.style = Paint.Style.STROKE
            p.strokeWidth = stroke
            p.strokeJoin = Paint.Join.ROUND
            p.strokeCap = Paint.Cap.ROUND
            val path = Path()
            var lastY = 0f
            c.values.forEachIndexed { i, v ->
                val x = inset + (wPx - inset * 2) * i / (n - 1).toFloat()
                val y = if (hi == lo) plotH / 2f else inset + (plotH - inset * 2) * (1f - ((v - lo) / span).coerceIn(0f, 1f))
                xs[i] = x
                lastY = y
                if (i == 0) path.moveTo(x, y) else path.lineTo(x, y)
            }
            canvas.drawPath(path, p)
            // Where it is now: a dot at the end of the line.
            p.style = Paint.Style.FILL
            canvas.drawCircle(xs[n - 1], lastY, density * 3f, p)
        }
        if (labelled) {
            val t = Paint(Paint.ANTI_ALIAS_FLAG).apply { this.color = faint.toArgb(); textAlign = Paint.Align.CENTER; textSize = density * 9.5f }
            // Too many to read side by side: every other one, or fewer.
            val each = max(1, Math.ceil(n * density * 26.0 / wPx).toInt())
            c.labels.take(n).forEachIndexed { i, l ->
                if (l.isBlank() || i % each != 0) return@forEachIndexed
                val half = t.measureText(l) / 2f
                canvas.drawText(l, xs[i].coerceIn(half, max(half, wPx - half)), hPx - density * 2f, t)
            }
        }
        b
    }

    private companion object {
        val TONES = setOf("blue", "violet", "green", "amber", "orange", "coral", "rose", "gray")
    }
}

/**
 * The pictures silicons' widgets show: a widget can't load one itself, so Beetle fetches each (https
 * only, and nothing of the carbon's goes with the asking), keeps it, and draws the widgets again
 * when it has come.
 */
internal object WidgetImages {
    private const val TAG = "BeetleWidgets"
    private const val MAX_BYTES = 4L * 1024 * 1024
    private const val MAX_PX = 640
    private const val FRESH = 30 * 60_000L

    private val memory = object : LruCache<String, Bitmap>(6 * 1024 * 1024) {
        override fun sizeOf(key: String, value: Bitmap): Int = value.byteCount
    }
    private val loading = ConcurrentHashMap.newKeySet<String>()
    private val failed = ConcurrentHashMap<String, Long>()
    private val client by lazy {
        OkHttpClient.Builder().connectTimeout(8, TimeUnit.SECONDS).readTimeout(12, TimeUnit.SECONDS).callTimeout(25, TimeUnit.SECONDS)
            .followSslRedirects(false).build()
    }

    private fun file(context: Context, url: String): File {
        val name = MessageDigest.getInstance("SHA-256").digest(url.toByteArray()).joinToString("") { "%02x".format(it) }.take(40)
        return File(File(context.cacheDir, "widget-images").apply { mkdirs() }, name)
    }

    /** The picture at [url] if Beetle has it; fetched for next time when it doesn't, or when it is old. */
    fun get(context: Context, url: String): Bitmap? {
        val f = file(context, url)
        val have = memory.get(url) ?: decode(f)?.also { memory.put(url, it) }
        if (have == null || System.currentTimeMillis() - f.lastModified() > FRESH) fetch(context, url, f)
        return have
    }

    private fun decode(f: File): Bitmap? = runCatching {
        if (!f.exists() || f.length() == 0L) return null
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(f.path, bounds)
        var sample = 1
        while (max(bounds.outWidth, bounds.outHeight) / sample > MAX_PX) sample *= 2
        BitmapFactory.decodeFile(f.path, BitmapFactory.Options().apply { inSampleSize = sample })
    }.getOrNull()

    private fun fetch(context: Context, url: String, f: File) {
        if (!url.startsWith("https://")) return
        if ((failed[url] ?: 0) > System.currentTimeMillis() - 10 * 60_000L || !loading.add(url)) return
        val app = context.applicationContext
        Beetle.always.launch(Dispatchers.IO) {
            try {
                val ok = client.newCall(Request.Builder().url(url).header("User-Agent", "Beetle-widget").build()).execute().use { res ->
                    val body = res.body
                    if (!res.isSuccessful || body == null || body.contentLength() > MAX_BYTES) return@use false
                    val bytes = body.source().let { src -> src.request(MAX_BYTES + 1); if (src.buffer.size > MAX_BYTES) return@use false; src.buffer.readByteArray() }
                    if (bytes.isEmpty()) return@use false
                    val tmp = File(f.path + ".part")
                    tmp.writeBytes(bytes)
                    tmp.renameTo(f)
                }
                val got = if (ok) decode(f) else null
                if (got != null) {
                    failed.remove(url)
                    memory.put(url, got)
                    SiliconWidgets.bump()
                    SiliconWidgets.redraw(app)
                } else {
                    failed[url] = System.currentTimeMillis()
                    // Something that is no picture is not kept (and an old one that was there stays).
                    if (ok) f.delete()
                }
            } catch (e: Exception) {
                failed[url] = System.currentTimeMillis()
                Log.i(TAG, "A widget's picture did not come: ${e.message}")
            } finally {
                loading.remove(url)
            }
        }
    }
}
