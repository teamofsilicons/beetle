package com.teamofsilicons.beetle.ui

import androidx.compose.ui.geometry.Size
import com.teamofsilicons.beetle.call.ownRoom
import com.teamofsilicons.beetle.ui.chat.Lift
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Whatever floats stands whole inside its window (ui/Floating.kt), in rooms from a strip over the keyboard to a tablet. */
class FloatingTest {
    private val rooms = listOf(120f to 120f, 220f to 220f, 320f to 180f, 640f to 320f, 411f to 850f, 1280f to 800f)

    @Test fun `it stays where it would like to be, and moves just far enough to be inside`() {
        assertEquals(40f, Floating.inside(40f, 100f, 0f, 200f))
        assertEquals(100f, Floating.inside(180f, 100f, 0f, 200f))
        assertEquals(0f, Floating.inside(-30f, 100f, 0f, 200f))
        // Longer than the room: from its start, and [length] says how much of it shows.
        assertEquals(10f, Floating.inside(50f, 400f, 10f, 200f))
        assertEquals(190f, Floating.length(400f, 10f, 200f))
        assertEquals(0f, Floating.length(400f, 200f, 10f))
    }

    @Test fun `a held message with its emoji and its card is inside at every corner of every window`() {
        for ((w, h) in rooms) for (top in listOf(-500f, -20f, 0f, h / 2, h - 30f, h + 400f)) for (tall in listOf(36f, 200f, 3000f)) for (bar in listOf(0f, 52f)) {
            val p = Lift.place(top = 10f, bottom = h - 10f, bubbleTop = top, bubbleHeight = tall, bar = bar, card = 440f, gap = 8f, least = 56f)
            val said = "$w×$h, bubble at $top, $tall tall, bar $bar: $p"
            assertTrue(said, p.bar >= 10f && p.bubble >= 10f)
            // The card gives way, down to nothing where there is only room for the message itself.
            if (p.cardHeight > 0) assertTrue(said, p.card + p.cardHeight <= h - 10f + 0.01f)
            if (h >= 180) assertTrue(said, p.cardHeight > 0 && p.bubble + p.shown <= h - 10f)
            for (mine in listOf(true, false)) for (left in listOf(-60f, 0f, w - 40f)) for (wide in listOf(250f, 292f)) {
                val width = minOf(wide, w - 20f)           // (as the layout measures it)
                val x = Lift.side(mine, left, left + 80f, width, 10f, w - 10f)
                assertTrue("$w wide, $width at $x", x >= 10f && x + width <= w - 10f + 0.01f)
            }
        }
    }

    @Test fun `their own picture in a call is inside at all four corners, and clear of the buttons where there is room`() {
        for ((w, h) in rooms) for (size in listOf(Size(60f, 100f), Size(100f, 60f))) for ((top, bottom) in listOf(0f to 0f, 80f to 140f)) {
            val at = ownRoom(Size(w, h), size, top, bottom, 12f)
            for (x in listOf(at.left, at.left + at.width)) for (y in listOf(at.top, at.top + at.height)) {
                assertTrue("$size at $x, $y in $w×$h", x >= 0f && y >= 0f && x + size.width <= w && y + size.height <= h)
                if (h >= top + bottom + size.height + 24f) assertTrue(y >= top + 12f && y + size.height <= h - bottom - 12f)
            }
        }
    }
}
