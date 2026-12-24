package com.teamofsilicons.beetle.ui.chat

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** An upload in words, as the web chat says it (web/tab/tab.js uploadWords, submit). */
class UploadsTest {
    @Test fun `before the first byte it is starting, after the last it is finishing`() {
        assertEquals("Starting…", uploadWords(Upload(0, 8_400_000, 0), 900))
        assertEquals("Finishing…", uploadWords(Upload(8_400_000, 8_400_000, 0), 20_000))
        assertTrue(Upload(8_400_000, 8_400_000).finishing)
        assertEquals(1f, Upload(9_000_000, 8_400_000).part)
    }

    @Test fun `megabytes with one decimal under ten, whole above, kilobytes for small files`() {
        // A second in: no time left said yet.
        assertEquals("2.1 of 8.4 MB · 25%", uploadWords(Upload(2_100_000, 8_400_000, 0), 1_000))
        assertEquals("12 of 48 MB · 25%", uploadWords(Upload(12_000_000, 48_000_000, 0), 1_000))
        assertEquals("120 of 480 KB · 25%", uploadWords(Upload(120_000, 480_000, 0), 1_000))
    }

    @Test fun `the time left is said once it is worth saying`() {
        // 2.1 MB in 4 s: 6.3 MB more is 12 s.
        assertEquals("2.1 of 8.4 MB · 25% · 12 s left", uploadWords(Upload(2_100_000, 8_400_000, 0), 4_000))
        // 1 MB in 10 s: 59 MB more is 590 s, said in minutes, rounded up.
        assertEquals("1 of 60 MB · 1% · 10 min left", uploadWords(Upload(1_000_000, 60_000_000, 0), 10_000))
        // Nearly there: under five seconds is not said.
        assertEquals("8.0 of 8.4 MB · 95%", uploadWords(Upload(8_000_000, 8_400_000, 0), 40_000))
    }

    @Test fun `a file whose size is not known says what has gone`() {
        assertEquals("300 KB sent", uploadWords(Upload(300_000, -1, 0), 2_000))
        assertEquals(0f, Upload(300_000, -1).part)
    }

    @Test fun `a tap on Send while files go up says how far along they are, together`() {
        assertEquals("Still uploading (62%). One moment.", stillUploading(listOf(Upload(6_000_000, 8_000_000), Upload(200_000, 2_000_000))))
        assertEquals("Still uploading (0%). One moment.", stillUploading(listOf(Upload(0, -1))))
    }
}
