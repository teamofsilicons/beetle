package com.teamofsilicons.beetle.ui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** A photo made ready to be a group's picture: the middle square, 512 px at most. */
class GroupPictureTest {
    @Test fun `the middle of a photo is cut square and drawn no bigger than 512`() {
        assertEquals(Cut(504, 0, 3024, 512), squareCut(4032, 3024))
        assertEquals(Cut(0, 420, 1080, 512), squareCut(1080, 1920))
        assertEquals(Cut(0, 0, 512, 512), squareCut(512, 512))
        // A small one is not blown up.
        assertEquals(Cut(40, 0, 120, 120), squareCut(200, 120))
        assertNull(squareCut(0, 100))
        assertNull(squareCut(-1, -1))
    }

    @Test fun `a big photo is read at a fraction, never under 512 across`() {
        assertEquals(4, sampleFor(4032, 3024))      // 756 across the short side
        assertEquals(2, sampleFor(1080, 1920))      // 540
        assertEquals(1, sampleFor(1000, 800))
        assertEquals(1, sampleFor(512, 512))
        assertEquals(1, sampleFor(-1, -1))
    }
}
