package com.teamofsilicons.beetle.ui.chat

import com.teamofsilicons.beetle.data.BeetleJson
import com.teamofsilicons.beetle.data.Entry
import com.teamofsilicons.beetle.data.History
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** A chat read a page at a time: what a refresh keeps, what an earlier page adds, and where the next one is. */
class PagingTest {
    private fun e(n: Int) = Entry(id = "m$n", role = if (n % 2 == 0) "user" else "silicon", text = "Message $n", at = "2026-12-%02dT10:%02d:00.000Z".format(1 + n / 60, n % 60))
    private fun run(from: Int, to: Int) = (from..to).map(::e)
    private fun ids(list: List<Entry>) = list.map { it.id }

    @Test fun `only the very end follows a change of newest row`() {
        assertTrue(atNewest(0, 0))
        assertTrue(!atNewest(0, 900))     // halfway through one long answer
        assertTrue(!atNewest(1, 0))       // a whole picture below
        assertTrue(!atNewest(2, 12))
    }

    @Test fun `the key survives acknowledgement and does not collide on a repeated nonce`() {
        val used = HashSet<String>()
        assertEquals("m1", rowKey(e(1).copy(nonce = "send"), used))
        assertEquals("o-send", rowKey(e(2).copy(nonce = "send"), used))
        assertEquals("m4", rowKey(e(4).copy(nonce = "send"), used))
        assertEquals("m6", rowKey(e(6), used))
    }

    @Test fun `a page answer carries where the page before is, or nothing at the chat's start`() {
        val h = BeetleJson.decodeFromString(History.serializer(), """{"entries":[{"id":"m5","role":"user","text":"Hi"}],"older":"m5","live":null}""")
        assertEquals("m5", h.older)
        assertNull(BeetleJson.decodeFromString(History.serializer(), """{"entries":[],"older":null}""").older)
        // A Beetle from before pages says nothing: no earlier page is asked for.
        assertNull(BeetleJson.decodeFromString(History.serializer(), """{"entries":[]}""").older)
    }

    @Test fun `an earlier page goes in above, oldest first, and nothing twice`() {
        val held = run(200, 260)
        val page = run(100, 199)
        assertEquals(ids(run(100, 260)), ids(olderOnly(held, page) + held))
        // A page that overlaps what is held (the window moved) adds only what is new.
        assertEquals(ids(run(150, 199)), ids(olderOnly(held, run(150, 210))))
        // The same message twice in one page is taken once.
        assertEquals(listOf("m1"), ids(olderOnly(emptyList(), listOf(e(1), e(1)))))
        assertTrue(olderOnly(held, emptyList()).isEmpty())
    }

    @Test fun `a refresh of the newest page keeps the earlier pages above it`() {
        val held = run(0, 260)                     // three pages read
        val page = run(161, 262)                   // the newest page again, with two new messages
        val kept = keptAbove(held, page)
        assertEquals(ids(run(0, 160)), ids(kept))
        assertEquals(ids(run(0, 262)), ids(kept + page))
    }

    @Test fun `a refresh that shares nothing with what is held starts again from the page`() {
        assertTrue(keptAbove(run(0, 100), run(300, 400)).isEmpty())
        assertTrue(keptAbove(emptyList(), run(0, 10)).isEmpty())
        assertTrue(keptAbove(run(0, 10), emptyList()).isEmpty())
        // Nothing earlier is held: the page stands as it is.
        assertTrue(keptAbove(run(100, 200), run(100, 201)).isEmpty())
        assertTrue(keptAbove(run(100, 200), run(90, 201)).isEmpty())
    }

    @Test fun `a message deleted from the top of the held ones is not kept as if it were earlier`() {
        // Held: m10..m20. m10 was deleted, and the page now reaches one further back (m9).
        val held = run(10, 20)
        val page = listOf(e(9)) + run(11, 20)
        assertTrue(keptAbove(held, page).isEmpty())
        // With earlier pages held, they stay and only the deleted one goes.
        assertEquals(ids(run(0, 8)), ids(keptAbove(run(0, 8) + held, page)))
    }

    @Test fun `the place of the page before comes from the page, and ends at the chat's start`() {
        assertEquals("m100", nextOlder("m200", "m100", 100))
        assertNull(nextOlder("m100", null, 100))
        assertNull(nextOlder("m100", "", 3))
        // The same place again with nothing new would be asked for ever.
        assertNull(nextOlder("m100", "m100", 0))
        assertEquals("m100", nextOlder("m100", "m100", 4))
    }

    @Test fun `a failed read is tried again, a little later each time`() {
        assertEquals(0L, olderWait(0))
        assertEquals(1_500L, olderWait(1))
        assertEquals(3_000L, olderWait(2))
        assertEquals(6_000L, olderWait(3))
        assertEquals(20_000L, olderWait(5))
        assertEquals(20_000L, olderWait(50))
    }
}
