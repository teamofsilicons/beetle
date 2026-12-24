package com.teamofsilicons.beetle.ui.chat

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** A voice note's words: one line, and only when there is more, a caret and a tap that unfolds them. */
class FoldTest {
    @Test fun `words that fit on one line have nothing to tap`() {
        val fits = Fold().measured(cut = false, lines = 1)
        assertFalse(fits.tappable)
        assertFalse(fits.unfolded)
        assertEquals(fits, fits.tapped())
    }

    @Test fun `words that are cut unfold with a tap and fold back with another`() {
        val cut = Fold().measured(cut = true, lines = 1)
        assertTrue(cut.tappable)
        assertFalse(cut.unfolded)
        val open = cut.tapped()
        assertTrue(open.unfolded)
        // Drawn in full, they are no longer cut: they stay unfolded, with the caret.
        assertEquals(open, open.measured(cut = false, lines = 4))
        assertTrue(open.measured(cut = false, lines = 4).tappable)
        val back = open.tapped()
        assertFalse(back.unfolded)
        assertTrue(back.measured(cut = true, lines = 1).tappable)
    }

    @Test fun `unfolded words that fit after all fold back, with no caret`() {
        val open = Fold().measured(cut = true, lines = 1).tapped()
        assertEquals(Fold(), open.measured(cut = false, lines = 1))
        // And the caret goes once folded words fit (the bubble got wider).
        assertEquals(Fold(), Fold(more = true).measured(cut = false, lines = 1))
    }

    @Test fun `the one line has no line breaks`() {
        assertEquals("Hello there. How are you? Fine.", Fold.line("  Hello there.\nHow are\n\n you?\tFine. "))
        assertEquals("One line", Fold.line("One line"))
    }
}
