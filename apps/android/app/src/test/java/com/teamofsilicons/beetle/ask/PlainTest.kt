package com.teamofsilicons.beetle.ask

import org.junit.Assert.assertEquals
import org.junit.Test

/** An answer on its way back into another app's text box. */
class PlainTest {
    @Test fun `plain text is left as it is, trimmed`() {
        assertEquals("The quick brown fox.", plain("  The quick brown fox.\n"))
        assertEquals("One.\n\nTwo.", plain("One.\n\nTwo."))
    }

    @Test fun `a code fence around all of it is taken off`() {
        assertEquals("The quick brown fox.", plain("```\nThe quick brown fox.\n```"))
        assertEquals("val a = 1", plain("```kotlin\nval a = 1\n```"))
    }

    @Test fun `quotes around all of it are taken off`() {
        assertEquals("Hello there", plain("\"Hello there\""))
        assertEquals("Hello there", plain("“Hello there”"))
        assertEquals("He said \"hi\" and left", plain("He said \"hi\" and left"))
    }
}
