package com.teamofsilicons.beetle.phone

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class SignalsTest {
    @Test fun `steps count from midnight, also over a restart`() {
        val first = StepsKept.next(null, 5_000, "2026-12-25")
        assertEquals(0, first.steps)                                            // what came before Beetle looked is not known
        val later = StepsKept.next(first, 5_800, "2026-12-25")
        assertEquals(800, later.steps)
        val restarted = StepsKept.next(later, 150, "2026-12-25")
        assertEquals(950, restarted.steps)
        assertEquals(1_000, StepsKept.next(restarted, 200, "2026-12-25").steps)
        // The next day starts from the last reading of the day before.
        assertEquals(60, StepsKept.next(StepsKept.next(first, 5_800, "2026-12-25"), 5_860, "2026-12-26").steps)
        assertEquals(40, StepsKept.next(later, 40, "2026-12-26").steps)
    }

    @Test fun `how the phone is held`() {
        assertEquals("face_up", Signals.facing(0.1f, 0.2f, 9.8f))
        assertEquals("face_down", Signals.facing(0.1f, 0.2f, -9.8f))
        assertEquals("portrait", Signals.facing(0.5f, 9.1f, 3.0f))
        assertEquals("landscape", Signals.facing(-9.2f, 0.5f, 2.8f))
        assertNull(Signals.facing(4f, 4f, 4f))
    }
}
