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
}
