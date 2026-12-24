package com.teamofsilicons.beetle.ui.chat

import org.junit.Assert.assertEquals
import org.junit.Test

/** Where a held message, its emoji bar and its card sit (ui/chat/Lift.kt). */
class LiftTest {
    // A room 800 tall, a bar of 50, a card of 300, 10 between things, and at least 60 of a bubble kept.
    private fun place(top: Float, height: Float, bar: Float = 50f, card: Float = 300f) =
        Lift.place(top = 0f, bottom = 800f, bubbleTop = top, bubbleHeight = height, bar = bar, card = card, gap = 10f, least = 60f)

    @Test fun `a bubble with room around it stays where it was`() {
        val p = place(200f, 80f)
        assertEquals(Lifted(bar = 140f, bubble = 200f, shown = 80f, card = 290f, cardHeight = 300f), p)
    }

    @Test fun `near the top it comes down for the bar, near the bottom it goes up for the card`() {
        assertEquals(60f, place(5f, 80f).bubble)
        assertEquals(0f, place(5f, 80f).bar)
        // 800 - gap - card - bubble
        val low = place(700f, 80f)
        assertEquals(410f, low.bubble)
        assertEquals(500f, low.card)
        // One scrolled half out of the top comes all the way in.
        assertEquals(60f, place(-40f, 80f).bubble)
    }

    @Test fun `a very tall bubble shows from its top, as much as fits between the bar and the card`() {
        val p = place(-300f, 2000f)
        assertEquals(60f, p.bubble)
        assertEquals(430f, p.shown)             // 800 - (50 + 10) - 10 - 300
        assertEquals(500f, p.card)
        assertEquals(300f, p.cardHeight)
    }

    @Test fun `in a small room the bubble gives way first, then the card`() {
        val p = Lift.place(top = 0f, bottom = 300f, bubbleTop = 100f, bubbleHeight = 200f, bar = 50f, card = 300f, gap = 10f, least = 60f)
        assertEquals(60f, p.shown)
        assertEquals(170f, p.cardHeight)        // 300 - 60 - 10 - 60
        assertEquals(60f, p.bubble)
        assertEquals(130f, p.card)
        // A small bubble is kept whole.
        assertEquals(40f, Lift.place(0f, 300f, 100f, 40f, 50f, 300f, 10f, 60f).shown)
    }

    @Test fun `without an emoji bar there is no room kept for one`() {
        val p = place(4f, 80f, bar = 0f)
        assertEquals(4f, p.bubble)
        assertEquals(4f, p.bar)
    }

    @Test fun `the bar and the card start at the bubble's own side, and stay on the screen`() {
        // Someone else's: from the bubble's left edge. One's own: ending at its right edge.
        assertEquals(12f, Lift.side(mine = false, bubbleLeft = 12f, bubbleRight = 200f, width = 250f, left = 10f, right = 350f))
        assertEquals(98f, Lift.side(mine = true, bubbleLeft = 280f, bubbleRight = 348f, width = 250f, left = 10f, right = 350f))
        // In a group the bubble starts after a face: a wide bar still ends on the screen.
        assertEquals(74f, Lift.side(mine = false, bubbleLeft = 120f, bubbleRight = 300f, width = 276f, left = 10f, right = 350f))
        // Wider than the screen: from its left edge.
        assertEquals(10f, Lift.side(mine = true, bubbleLeft = 280f, bubbleRight = 348f, width = 400f, left = 10f, right = 350f))
    }
}
