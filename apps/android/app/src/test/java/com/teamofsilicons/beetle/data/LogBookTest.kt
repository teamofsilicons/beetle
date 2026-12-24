package com.teamofsilicons.beetle.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant
import java.time.ZoneId

/** A silicon's logs as the phone keeps them on screen. */
class LogBookTest {
    private fun line(n: Int, text: String = "line $n", level: String = "out") = LogLine("2026-12-12T08:%02d:00.000Z".format(n % 60), level, text, "1:$n")
    private fun page(range: IntRange, older: String? = null, begins: String? = "2026-12-12T08:00:00.000Z") = LogPage(range.map { line(it) }, older, begins)

    @Test fun theNewestPageThenTheOnesBefore() {
        val b = LogBook()
        b.start(page(21..30, older = "1:21"))
        assertEquals("1:21", b.older)
        b.earlier(page(11..20, older = "1:11"))
        b.earlier(page(1..10, older = null))
        assertEquals((1..30).map { "1:$it" }, b.lines.map { it.p })
        assertNull(b.older)
        assertEquals("2026-12-12T08:00:00.000Z", b.begins)
    }

    @Test fun aLineThatCameBothWaysShowsOnce() {
        val b = LogBook()
        b.start(page(1..5))
        assertFalse(b.add(line(5)))
        assertTrue(b.add(line(6)))
        b.earlier(LogPage(listOf(line(1), line(0)), null))
        assertEquals(listOf(0, 1, 2, 3, 4, 5, 6).map { "1:$it" }, b.lines.map { it.p })
    }

    @Test fun liveLinesObeyTheFilter() {
        val b = LogBook()
        b.start(LogPage())
        assertFalse(b.add(line(1, "quiet work"), "boom"))
        assertTrue(b.add(line(2, "it went BOOM"), "boom"))
        assertTrue(b.add(line(3, "nothing", level = "error"), "error"))
        assertEquals(2, b.lines.size)
    }

    @Test fun aNewFilterStartsOver() {
        val b = LogBook()
        b.start(page(1..5))
        b.start(page(3..4))
        assertEquals(listOf("1:3", "1:4"), b.lines.map { it.p })
        assertTrue(b.add(line(5)))          // it was seen under the old filter; that no longer counts
    }

    @Test fun followingTheNewestTheOldestGo() {
        val b = LogBook(most = 100)
        b.start(page(1..100))
        for (n in 101..301) b.add(line(n))
        assertEquals(100, b.lines.size)
        assertEquals("1:202", b.lines.first().p)
        assertEquals("1:202", b.older)       // the lines before what is left are read from its place
        assertTrue(b.add(line(5)))           // one that went may be read again
    }

    @Test fun afterADropWhatWasMissedGoesInInOrder() {
        val b = LogBook()
        b.start(page(1..10))
        assertTrue(b.catchUp(page(6..14, older = "1:6")))
        assertEquals((1..14).map { "1:$it" }, b.lines.map { it.p })
    }

    @Test fun tooFarBehindItStartsFromTheNewest() {
        val b = LogBook()
        b.start(page(1..10))
        assertFalse(b.catchUp(page(500..520, older = "1:500")))
        assertEquals("1:500", b.lines.first().p)
        assertEquals("1:500", b.older)
    }

    @Test fun places() {
        assertTrue(LogBook.notAfter("1:5", "1:5"))
        assertTrue(LogBook.notAfter("1:5", "2:0"))
        assertFalse(LogBook.notAfter("2:0", "1:900"))
        assertFalse(LogBook.notAfter("x", "1:1"))
        assertFalse(LogBook.notAfter(null, "1:1"))
    }

    @Test fun colours() {
        assertEquals("error", LogBook.tone("error"))
        assertEquals("warning", LogBook.tone("warning"))
        for (l in listOf("start", "stop", "event", "turn")) assertEquals("quiet", LogBook.tone(l))
        assertEquals("plain", LogBook.tone("out"))
        assertEquals("plain", LogBook.tone(""))
    }

    @Test fun whereTheLogsBegin() {
        val utc = ZoneId.of("UTC")
        val now = Instant.parse("2026-12-12T12:00:00Z")
        assertEquals("Logs begin 12 Dec, 08:27", LogBook.beginWords("2026-12-12T08:27:31.000Z", utc, now))
        assertEquals("Logs begin 3 Nov 2025, 23:05", LogBook.beginWords("2025-11-03T23:05:00.000Z", utc, now))
        assertEquals("Start of the logs", LogBook.beginWords(null, utc, now))
        assertEquals("Start of the logs", LogBook.beginWords("yesterday", utc, now))
        // In the phone's own time.
        assertEquals("Logs begin 12 Dec, 13:57", LogBook.beginWords("2026-12-12T08:27:31.000Z", ZoneId.of("Asia/Kolkata"), now))
    }

    @Test fun daysAndTimes() {
        val utc = ZoneId.of("UTC")
        assertEquals("2026-12-12", LogBook.dayOf("2026-12-12T08:27:31.000Z", utc))
        assertEquals("08:27:31", LogBook.timeWords("2026-12-12T08:27:31.000Z", utc))
        assertEquals("", LogBook.timeWords("", utc))
    }
}
