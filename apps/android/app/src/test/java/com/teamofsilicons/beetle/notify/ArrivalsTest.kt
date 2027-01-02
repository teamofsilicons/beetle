package com.teamofsilicons.beetle.notify

import com.teamofsilicons.beetle.data.Attachment
import com.teamofsilicons.beetle.data.Entry
import com.teamofsilicons.beetle.data.Last
import com.teamofsilicons.beetle.data.Pinned
import com.teamofsilicons.beetle.data.RailItem
import com.teamofsilicons.beetle.data.Reaction
import com.teamofsilicons.beetle.data.Sticker
import com.teamofsilicons.beetle.data.Who
import com.teamofsilicons.beetle.live.Working
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant

/** What a push that says only "something came in this chat, at this moment" becomes. */
class ArrivalsTest {
    private val scout = Who(id = "si:scout", name = "Scout", kind = "silicon")
    private val bo = Who(id = "c:bo", name = "Bo", kind = "carbon")
    private fun t(s: Int) = Instant.ofEpochSecond(1_800_000_000L + s)
    private fun at(s: Int) = t(s).toEpochMilli()
    private fun said(id: String, s: Int, text: String, from: Who = scout, role: String = if (from.isSilicon) "silicon" else "other") = Entry(id = id, role = role, text = text, at = t(s).toString(), from = from)
    private fun mine(id: String, s: Int, text: String) = Entry(id = id, role = "user", text = text, at = t(s).toString())
    private fun chat(last: Last?, unread: Int = 1, muted: Boolean = false) = RailItem(key = "s:scout", kind = "silicon", title = "Scout", id = "si:scout", last = last, unread = unread, muted = muted)

    @Test fun `the words come from the chat, though the list still has the line before`() {
        val list = listOf(chat(Last(text = "Do it", at = t(1).toString(), mine = true), unread = 0))
        val got = Arrivals.read("s:scout", at(5), listOf(mine("a", 1, "Do it"), said("b", 5, "Done, all **three** of them.")), list, null)
        assertEquals(Arrival.Tell("Scout", list[0].who, false, listOf(Line(list[0].who, "Done, all three of them.", at(5)))), got)
    }

    @Test fun `a list with no words yet, or none at all, does not stand in the way`() {
        val entries = listOf(said("b", 5, "Lunch?"))
        for (list in listOf(listOf(chat(null, unread = 0)), emptyList(), null)) {
            val got = Arrivals.read("s:scout", at(5), entries, list, chat(null)) as Arrival.Tell
            assertEquals("Scout", got.title)
            assertEquals(listOf("Lunch?"), got.lines.map { it.text })
        }
    }

    @Test fun `a chat this phone never heard of is named by who wrote`() {
        val got = Arrivals.read("c:x", at(5), listOf(said("b", 5, "Hi", bo)), null, null) as Arrival.Tell
        assertEquals("Bo", got.title)
        assertEquals("Bo", got.lines.single().from?.label)
    }

    @Test fun `the list alone is enough once it has the message`() {
        val list = listOf(chat(Last(text = "Done", at = t(5).toString(), from = scout)))
        assertEquals(listOf("Done"), (Arrivals.read("s:scout", at(5), null, list, null) as Arrival.Tell).lines.map { it.text })
    }

    @Test fun `an older line is never told of as the new one`() {
        val list = listOf(chat(Last(text = "Yesterday's words", at = t(1).toString(), from = scout)))
        assertEquals(Arrival.Unknown, Arrivals.read("s:scout", at(5), null, list, null))
        assertEquals(Arrival.Unknown, Arrivals.read("s:scout", at(5), listOf(said("a", 1, "Yesterday's words")), null, chat(null)))
        assertEquals(Arrival.Unknown, Arrivals.read("s:scout", at(5), null, null, null))
    }

    @Test fun `quiet when muted, read somewhere else, or their own`() {
        val new = listOf(said("b", 5, "Done"))
        assertEquals(Arrival.Quiet, Arrivals.read("s:scout", at(5), new, listOf(chat(Last(text = "Done", at = t(5).toString()), muted = true)), null))
        assertEquals(Arrival.Quiet, Arrivals.read("s:scout", at(5), new, null, chat(null, muted = true)))
        assertEquals(Arrival.Quiet, Arrivals.read("s:scout", at(5), new, listOf(chat(Last(text = "Done", at = t(5).toString()), unread = 0)), null))
        assertEquals(Arrival.Quiet, Arrivals.read("s:scout", at(5), null, listOf(chat(Last(text = "Mine", at = t(6).toString(), mine = true))), null))
    }

    @Test fun `every message since the push is told of, none of the carbon's own`() {
        val got = Arrivals.lines(listOf(said("a", 4, "Old"), said("b", 5, "One"), mine("c", 6, "Mine"), said("d", 7, "Two")), at(5))
        assertEquals(listOf("One", "Two"), got.map { it.text })
    }

    @Test fun `a message edited, pinned or given an emoji is not told of again`() {
        val again = said("a", 1, "Yesterday's words").copy(changed = true, reactions = listOf(Reaction("👍")), pinned = Pinned())
        // Live, while a silicon works on something: only what is new is its answer.
        assertFalse(Working.answers(again))
        assertFalse(Working.answers(again.copy(reactions = emptyList(), pinned = null, edited = true)))
        assertTrue(Working.answers(said("b", 5, "Done")))
        assertFalse(Working.answers(mine("c", 6, "Thanks")))
        // And the push for what did come tells of that alone, with the older one lying beside it.
        assertEquals(listOf("Done"), Arrivals.lines(listOf(again, said("b", 5, "Done")), at(5)).map { it.text })
        assertEquals(Arrival.Unknown, Arrivals.read("s:scout", at(5), listOf(again), null, chat(null)))
    }

    @Test fun `what carries no words is named`() {
        fun of(a: Attachment, text: String = "") = Arrivals.words(Entry(role = "silicon", text = text, attachments = listOf(a)))
        assertEquals("Photo", of(Attachment(kind = "image")))
        assertEquals("GIF", of(Attachment(kind = "gif", name = "cat")))
        assertEquals("Sticker 🙂", of(Attachment(kind = "gif", name = "Sticker 🙂", sticker = Sticker("s1", "p1", "🙂"))))
        assertEquals("Look at this", of(Attachment(kind = "image"), "Look at this"))
        assertEquals("Voice note", of(Attachment(kind = "audio", voice = true)))
        assertEquals("Voice note: On my way", of(Attachment(kind = "audio", voice = true, transcript = "On my way")))
    }

    @Test fun `Markdown reads as plain words, and a mention as a name`() {
        assertEquals("Plan\n• Buy milk\n• Call Bo", Arrivals.plain("## Plan\n- Buy *milk*\n- Call [Bo](https://x.y/a_(b))"))
        assertEquals("snake_case_name and 2 * 3 * 4", Arrivals.plain("snake_case_name and 2 * 3 * 4"))
        assertEquals("npm test", Arrivals.plain("```sh\nnpm test\n```"))
        val people = listOf(RailItem(key = "c:1", kind = "carbon", id = "c:bo", title = "Bo Li"))
        assertEquals("Ask @Bo Li, or @c:cy.", Arrivals.plain("Ask @c:bo, or @c:cy.", people))
    }

    @Test fun `one notification holds each message once, and words replace what stood in for them`() {
        val a = Line(scout, "One", at(1))
        val place = Line(scout, Arrivals.PLACE, at(2), place = true)
        assertEquals(listOf(a, place), Arrivals.merge(listOf(a), listOf(place)))
        assertEquals(listOf(a, place), Arrivals.merge(listOf(a, place), listOf(place.copy(at = at(3)))))
        val two = Line(scout, "Two", at(2))
        assertEquals(listOf(a, two), Arrivals.merge(listOf(a, place), listOf(two)))
        assertEquals(listOf(a, two), Arrivals.merge(listOf(a, two), listOf(two)))
        val many = (1..12).map { Line(scout, "$it", at(it)) }
        assertEquals(Arrivals.MOST, Arrivals.merge(emptyList(), many).size)
        assertTrue(Arrivals.merge(emptyList(), many).last().text == "12")
    }

    // ---------- until the words are there ----------

    private fun place(s: Int) = Line(scout, Arrivals.PLACE, at(s), place = true)
    private fun line(s: Int, text: String) = Line(scout, text, at(s))

    @Test fun `words of a later message don't take away what stands in for an earlier one`() {
        // Read from the later one's moment on: of the earlier one nothing is known yet.
        assertEquals(listOf(place(1), line(5, "Two")), Arrivals.merge(listOf(place(1)), listOf(line(5, "Two")), since = at(5)))
        // Read from the earlier one's moment on, both are there, in the order they came.
        assertEquals(listOf(line(1, "One"), line(5, "Two")), Arrivals.merge(listOf(place(1), line(5, "Two")), listOf(line(1, "One"), line(5, "Two")), since = at(1)))
    }

    @Test fun `a message taken back leaves nothing that stands in for it`() {
        assertEquals(listOf(line(5, "Two")), Arrivals.merge(listOf(place(1), line(5, "Two")), listOf(line(5, "Two")), since = at(1)))
        assertEquals(emptyList<Line>(), Arrivals.merge(listOf(place(1)), emptyList(), since = at(1)))
        // And the notification changes for it, without a sound.
        val told = Tellings.of(listOf(place(1), line(5, "Two")), false, listOf(line(5, "Two")), hush = false, since = at(1))!!
        assertEquals(listOf(line(5, "Two")), told.lines)
        assertTrue(told.quiet)
    }

    @Test fun `the start of a long message, as a push had room for, and all of it are one`() {
        val long = "It goes on and on, and then it goes on a little longer than a push has room for."
        val start = line(5, long.take(60).trimEnd() + "…")
        assertEquals(1, Arrivals.merge(listOf(start), listOf(line(5, long))).size)
        assertEquals(1, Arrivals.merge(listOf(line(5, long)), listOf(start)).size)
        assertEquals(2, Arrivals.merge(listOf(start), listOf(line(6, long))).size)
    }

    @Test fun `words that come late make no second sound, and a new message beside them does`() {
        assertTrue(Tellings.of(listOf(place(1)), false, listOf(line(1, "One")), hush = false, since = at(1))!!.quiet)
        assertFalse(Tellings.of(listOf(place(1)), false, listOf(line(1, "One"), line(5, "Two")), hush = false, since = at(1))!!.quiet)
        // Its own words were in the push, the earlier one's are still to come: it is new, so it is heard.
        assertFalse(Tellings.of(listOf(place(1)), false, listOf(line(5, "Two")), hush = false, since = at(5))!!.quiet)
    }

    /** When it was asked, in milliseconds from the push on, and whether that settled it. */
    private fun asked(within: Long, most: Long = 1_500, ask: (Long) -> Boolean): Pair<Boolean, List<Long>> {
        val start = System.nanoTime()
        val tries = mutableListOf<Long>()
        fun now() = (System.nanoTime() - start) / 1_000_000
        val settled = runBlocking { Arrivals.patiently(within, ::now, most) { tries += now(); ask(now()) } }
        return settled to tries
    }

    @Test fun `a phone that gets its network a moment after the push has the words in that same push`() {
        // Three tries used to be spent within 2.1 seconds when the network refuses at once, and the rest of the push's time went unused.
        val (settled, tries) = asked(3_500) { it > 2_600 }
        assertTrue(settled)
        assertTrue("tried $tries", tries.size >= 4)
    }

    @Test fun `it gives up in time for something to show`() {
        val (settled, tries) = asked(1_000) { false }
        assertFalse(settled)
        assertTrue("tried $tries", tries.size >= 2 && tries.last() < 1_000)
    }
}
