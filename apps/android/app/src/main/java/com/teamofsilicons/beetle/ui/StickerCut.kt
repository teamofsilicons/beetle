package com.teamofsilicons.beetle.ui

import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sqrt

// Making a sticker out of a picture: where it lies in its square, and taking a plain background out. The web does the
// same (web/stickers.js). Nothing here draws: it is the part that can be tried without a phone.

/** Where a picture lies in a sticker's square, in the square's own pixels: [x] and [y] are its middle, from the square's. */
data class StickerFrame(val w: Float, val h: Float, val zoom: Float = 1f, val x: Float = 0f, val y: Float = 0f) {
    private val by get() = SIDE / max(1f, max(w, h)) * zoom
    val width get() = w * by
    val height get() = h * by
    val left get() = SIDE / 2 + x - width / 2
    val top get() = SIDE / 2 + y - height / 2

    fun zoomed(to: Float) = copy(zoom = to.coerceIn(1f, MOST)).let { it.moved(it.x, it.y) }

    /** Some of it always stays in the square. */
    fun moved(toX: Float, toY: Float): StickerFrame {
        fun kept(v: Float, long: Float) = ((long + SIDE) / 2 - 40).let { v.coerceIn(-it, it) }
        return copy(x = kept(toX, width), y = kept(toY, height))
    }

    companion object {
        /** A sticker's picture, in pixels; it is shown at 160 points. */
        const val SIDE = 400f
        /** How far it can be zoomed in, from the whole of it. */
        const val MOST = 4f

        /** A cut-out ([whole]) is shown whole; a photo fills the square. */
        fun of(w: Int, h: Int, whole: Boolean) = StickerFrame(w.toFloat(), h.toFloat(), if (whole) 1f else min(MOST, max(w, h).toFloat() / max(1, min(w, h))))
    }
}

object PlainBackground {
    /**
     * Takes a plain background out of a picture ([px] as Android's 0xAARRGGBB): what runs in from the edges in the
     * edges' own colour becomes clear, and the line around what is left soft. False, with nothing changed, when the
     * edges are not of one colour or clear already.
     */
    fun clear(px: IntArray, w: Int, h: Int): Boolean {
        val edge = ArrayList<Int>(2 * (w + h))
        for (x in 0 until w) { edge.add(x); edge.add((h - 1) * w + x) }
        for (y in 1 until h - 1) { edge.add(y * w); edge.add(y * w + w - 1) }
        if (edge.count { px[it] ushr 24 < 128 } > edge.size / 5f) return false
        val (r, g, b) = listOf(16, 8, 0).map { s -> edge.map { px[it] shr s and 255 }.sorted()[edge.size / 2] }
        fun off(i: Int): Double {
            val dr = (px[i] shr 16 and 255) - r
            val dg = (px[i] shr 8 and 255) - g
            val db = (px[i] and 255) - b
            return sqrt((dr * dr + dg * dg + db * db).toDouble())
        }
        val gone = BooleanArray(w * h)
        val todo = IntArray(w * h)
        var n = 0
        var plain = 0
        fun look(i: Int) { if (!gone[i] && off(i) < 48) { gone[i] = true; todo[n++] = i } }
        for (i in edge) if (off(i) < 48) plain++
        if (plain < edge.size * 0.6) return false
        edge.forEach(::look)
        while (n > 0) {
            val i = todo[--n]
            val x = i % w
            if (x > 0) look(i - 1)
            if (x < w - 1) look(i + 1)
            if (i >= w) look(i - w)
            if (i < w * (h - 1)) look(i + w)
        }
        for (i in px.indices) {
            val x = i % w
            val solid = when {
                gone[i] -> 0
                (x > 0 && gone[i - 1]) || (x < w - 1 && gone[i + 1]) || (i >= w && gone[i - w]) || (i < w * (h - 1) && gone[i + w]) -> min(px[i] ushr 24, (min(1.0, off(i) / 120) * 255).roundToInt())
                else -> continue
            }
            px[i] = (solid shl 24) or (px[i] and 0xffffff)
        }
        return true
    }

    /** The part of it that is not clear: left, top, width and height. */
    fun ink(px: IntArray, w: Int, h: Int): List<Int> {
        var l = w; var t = h; var r = -1; var b = -1
        for (i in px.indices) if (px[i] ushr 24 > 16) { l = min(l, i % w); r = max(r, i % w); t = min(t, i / w); b = max(b, i / w) }
        return if (r < 0) listOf(0, 0, w, h) else listOf(l, t, r - l + 1, b - t + 1)
    }
}
