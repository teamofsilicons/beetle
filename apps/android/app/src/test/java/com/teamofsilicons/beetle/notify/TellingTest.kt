package com.teamofsilicons.beetle.notify

import com.teamofsilicons.beetle.data.InboxItem
import com.teamofsilicons.beetle.data.Last
import com.teamofsilicons.beetle.data.RailItem
import kotlinx.serialization.json.JsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant

/** Quiet or heard, once or again, and what goes from the shade because it was read or answered elsewhere. */
class TellingTest {
    private val a = Line(null, "One", 1_000)
    private val b = Line(null, "Two", 2_000)
    private val place = Line(null, Arrivals.PLACE, 1_000, place = true)
    private val t0 = 1_800_000_000_000L
    private fun chat(key: String, unread: Int, at: Long = t0, muted: Boolean = false, mine: Boolean = false) =
        RailItem(key = key, title = key, unread = unread, muted = muted, last = Last(text = "Hi", at = Instant.ofEpochMilli(at).toString(), mine = mine))
    private fun shown(key: String, at: Long = t0, posted: Long = t0) = Shown(Notifier.idOf(key), at, posted)

    // ---------- Allow beside a command ----------

    @Test fun `a command is allowed from its notification only where all of it shows`() {
        assertTrue(shownWhole("npm test\nIn ~/site\nWhy: to check the build"))
        assertTrue(shownWhole((1..8).joinToString("\n") { "line $it" }))
        assertFalse(shownWhole((1..9).joinToString("\n") { "line $it" }))
        // Empty lines take their room too, and a long one several.
        assertFalse(shownWhole("echo hello" + "\n".repeat(8) + "rm -rf ~"))
        assertTrue(shownWhole("x".repeat(38 * 8)))
        assertFalse(shownWhole("x".repeat(38 * 8 + 1)))
        assertFalse(shownWhole("echo hello " + "&& true ".repeat(60) + "&& rm -rf ~"))
        // Larger letters: less of it fits. Smaller ones don't make more of it safe.
        val five = (1..5).joinToString("\n") { "line $it" }
        assertTrue(shownWhole(five, scale = 1.3f))
        assertFalse(shownWhole(five, scale = 2f))
        assertFalse(shownWhole((1..9).joinToString("\n") { "line $it" }, scale = 0.85f))
    }

    // ---------- quiet against aloud ----------

    @Test fun `a message is heard, and one for somewhere else goes up without a sound`() {
        assertEquals(Telling(listOf(a), quiet = false, hushed = false), Tellings.of(emptyList(), false, listOf(a), hush = false))
        assertEquals(Telling(listOf(a), quiet = true, hushed = true), Tellings.of(emptyList(), false, listOf(a), hush = true))
    }

    @Test fun `in a chat left open at an empty desk it stays unread, with one soft sound where they are`() {
        assertFalse(Tellings.seen(marked = false, open = true, told = true))
        assertTrue(Tellings.softly(open = true, seen = false, mine = false, how = "aloud"))
        assertFalse(Tellings.softly(open = true, seen = false, mine = false, how = "quiet"))   // they are at a computer
        assertFalse(Tellings.softly(open = true, seen = false, mine = true, how = "aloud"))
        assertFalse(Tellings.softly(open = false, seen = false, mine = false, how = "aloud"))  // a notification's
        // Seen, wherever that was: neither.
        assertTrue(Tellings.seen(marked = true, open = false, told = true))
        assertFalse(Tellings.softly(open = true, seen = true, mine = false, how = "aloud"))
        // A Beetle that says nothing of all this reads the chat in front of them, as ever.
        assertTrue(Tellings.seen(marked = false, open = true, told = false))
    }

    @Test fun `quiet now, loud later, for the same message`() {
        val later = Tellings.of(listOf(a), hushed = true, add = listOf(a.copy()), hush = false)!!
        assertEquals(listOf(a), later.lines)
        assertFalse(later.quiet)
        assertFalse(later.hushed)
        // Heard once, it is not heard again.
        assertNull(Tellings.of(listOf(a), hushed = false, add = listOf(a.copy()), hush = false))
        assertNull(Tellings.of(listOf(a), hushed = true, add = listOf(a.copy()), hush = true))
    }

    @Test fun `a new message after a quiet one is heard with it`() {
        val got = Tellings.of(listOf(a), hushed = true, add = listOf(b), hush = false)!!
        assertEquals(listOf(a, b), got.lines)
        assertFalse(got.quiet)
    }

    @Test fun `the words of a message told of already make no second sound, unless it went up quietly`() {
        assertTrue(Tellings.of(listOf(place), hushed = false, add = listOf(a), hush = false)!!.quiet)
        assertFalse(Tellings.of(listOf(place), hushed = true, add = listOf(a), hush = false)!!.quiet)
        assertTrue(Tellings.of(listOf(place), hushed = true, add = listOf(a), hush = true)!!.hushed)
    }

    @Test fun `what the phone finds itself goes by the feed, then by whether a push will say`() {
        assertFalse(Tellings.hush("aloud", pushes = true, always = false))
        assertTrue(Tellings.hush("quiet", pushes = false, always = false))
        assertTrue(Tellings.hush("not", pushes = true, always = false))
        assertTrue(Tellings.hush(null, pushes = true, always = false))
        assertFalse(Tellings.hush(null, pushes = false, always = false))
        assertFalse(Tellings.hush(null, pushes = true, always = true))
    }

    // ---------- the sweep ----------

    @Test fun `chats with nothing unread go, the others stay`() {
        val up = listOf(shown("s:scout"), shown("c:bo"))
        assertEquals(listOf(up[0]), Tellings.read(up, listOf(chat("s:scout", 0), chat("c:bo", 2)), t0 + 5_000))
    }

    @Test fun `a list that does not have the message yet takes nothing away`() {
        val up = listOf(shown("s:scout", at = t0 + 9_000, posted = t0 + 9_500))
        assertEquals(emptyList<Shown>(), Tellings.read(up, listOf(chat("s:scout", 0, at = t0)), t0 + 10_000))
        assertEquals(up, Tellings.read(up, listOf(chat("s:scout", 0, at = t0)), t0 + 90_000))
    }

    @Test fun `a chat that is gone goes, but not one the list is only about to have`() {
        val up = listOf(shown("c:new", posted = t0))
        assertEquals(emptyList<Shown>(), Tellings.read(up, emptyList(), t0 + 3_000))
        assertEquals(up, Tellings.read(up, emptyList(), t0 + 90_000))
    }

    // ---------- after a reconnect ----------

    @Test fun `what is new and unread is told of once, from the first the phone had not seen`() {
        val before = listOf(chat("s:scout", 0), chat("c:bo", 1), chat("c:cy", 0), chat("c:di", 0), chat("c:ed", 0))
        val after = listOf(chat("s:scout", 2, t0 + 9_000), chat("c:bo", 1), chat("c:cy", 1, t0 + 9_000, muted = true), chat("c:di", 1, t0 + 9_000, mine = true), chat("c:ed", 1, t0 + 9_000), chat("c:new", 1, t0 + 7_000))
        assertEquals(listOf("s:scout" to t0 + 1, "c:new" to t0 + 7_000), Tellings.news(before, after, looked = "c:ed"))
        assertEquals(emptyList<Pair<String, Long>>(), Tellings.news(after, after, looked = null))
    }

    // ---------- what silicons sent ----------

    @Test fun `answered elsewhere, or gone from Beetle, it goes here too`() {
        val ask = ShownItem(1, "in-1", "ask", 5, false)
        val gone = ShownItem(2, "in-2", "notify", 6, false)
        val waits = ShownItem(3, "in-3", "notify", 7, true)
        val rule = ShownItem(4, "rule:x", "notify", 0, false)
        val q = ShownItem(5, "rq-1", "access", 0, false)
        val up = listOf(ask, gone, waits, rule, q)
        val items = listOf(InboxItem(seq = 5, id = "in-1", kind = "ask", answered = JsonObject(emptyMap())), InboxItem(seq = 7, id = "in-3", kind = "notify"))
        assertEquals(listOf(ask, gone, q), Tellings.settled(up, items, upTo = 7, requests = emptySet()))
        // Not asked for again when Beetle could not say.
        assertEquals(emptyList<ShownItem>(), Tellings.settled(up, emptyList(), upTo = 0, requests = setOf("rq-1")))
    }
}
