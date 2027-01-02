package com.teamofsilicons.beetle.ui

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** The same as the web's editor (web/stickers.js). */
class StickerCutTest {
    private val w = 30
    private val h = 20
    private fun grey(v: Int) = (255 shl 24) or (v shl 16) or (v shl 8) or v

    @Test fun `a plain background is taken out, and what it does not reach stays`() {
        // A dark square in a light picture, with a light eye: nothing runs in to that from the edge.
        val cat = IntArray(w * h) { i -> val x = i % w; val y = i / w; grey(if (x in 10 until 20 && y in 5 until 15 && !(x == 14 && y == 9)) 20 else 240) }
        assertTrue(PlainBackground.clear(cat, w, h))
        assertEquals(listOf(0, 255, 255), listOf(0, 8 * w + 12, 9 * w + 14).map { cat[it] ushr 24 })
        assertEquals(listOf(10, 5, 10, 10), PlainBackground.ink(cat, w, h))
        assertFalse("it is clear already", PlainBackground.clear(cat, w, h))
    }

    @Test fun `a busy one is left as it is`() {
        val busy = IntArray(w * h) { grey((it % w * 37 + it / w * 91) % 256) }
        val was = busy.copyOf()
        assertFalse(PlainBackground.clear(busy, w, h))
        assertArrayEquals(was, busy)
    }

    @Test fun `a photo fills the square, a cut-out is shown whole, and neither can be lost`() {
        val photo = StickerFrame.of(800, 400, whole = false)
        assertEquals(listOf(2f, -200f, 0f, 800f, 400f), listOf(photo.zoom, photo.left, photo.top, photo.width, photo.height))
        val far = photo.moved(5000f, -5000f)
        assertEquals(listOf(360f, 40f), listOf(far.left, far.top + far.height))
        assertEquals(StickerFrame.MOST, photo.zoomed(9f).zoom)
        val cut = StickerFrame.of(300, 600, whole = true)
        assertEquals(listOf(100f, 0f, 200f, 400f), listOf(cut.left, cut.top, cut.width, cut.height))
    }
}
