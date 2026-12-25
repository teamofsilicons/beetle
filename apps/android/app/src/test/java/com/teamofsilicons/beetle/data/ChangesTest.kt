package com.teamofsilicons.beetle.data

import com.teamofsilicons.beetle.net.ApiError
import com.teamofsilicons.beetle.ui.chat.waveOf
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

/** What the carbon changed, before Beetle has answered for it: what is shown, what is still to send. */
class ChangesTest {
    private val key = "c:one"
    private fun msg(id: String, text: String = "Hello", reply: Reply? = null, reactions: List<Reaction> = emptyList()) =
        Entry(id = id, code = "code-$id", role = "carbon", text = text, reply = reply, reactions = reactions)
    private fun ch(kind: String, message: String = "a", text: String? = null, on: Boolean = true, failed: Boolean = false, key: String = this.key) =
        Change(key = key, kind = kind, message = message, text = text, on = on, failed = failed)

    @Test fun anEditShowsAtOnceAndGoesBackWhenUndone() {
        val list = listOf(msg("a"), msg("b"))
        val shown = Pending.thread(list, listOf(ch(Change.EDIT, text = "Hello there")))
        assertEquals("Hello there", shown[0].text)
        assertTrue(shown[0].edited)
        assertEquals("Hello", shown[1].text)
        assertSame(list, Pending.thread(list, emptyList()))
    }

    @Test fun aRefusedEditKeepsItsWordsButARefusedDeleteOrEmojiShowsWhatBeetleHas() {
        val list = listOf(msg("a"))
        assertEquals("New", Pending.thread(list, listOf(ch(Change.EDIT, text = "New", failed = true)))[0].text)
        assertEquals(1, Pending.thread(list, listOf(ch(Change.DELETE, failed = true))).size)
        assertEquals(0, Pending.thread(list, listOf(ch(Change.REACT, text = "👍", failed = true)))[0].reactions.size)
        assertNull(Pending.thread(list, listOf(ch(Change.PIN, failed = true)))[0].pinned)
    }

    @Test fun aDeletedMessageLeavesAndItsRepliesSaySo() {
        val shown = Pending.thread(listOf(msg("a"), msg("b", reply = Reply(id = "a", text = "Hello"))), listOf(ch(Change.DELETE)))
        assertEquals(listOf("b"), shown.map { it.id })
        assertTrue(shown[0].reply!!.gone)
        assertEquals("", shown[0].reply!!.text)
    }

    @Test fun emojiGivenAndTakenBack() {
        val me = Who(id = "c:me", name = "Me", me = true)
        val given = Pending.over(msg("a", reactions = listOf(Reaction("👍", 1, false, listOf("Bo")))), listOf(ch(Change.REACT, text = "👍")), me)!!
        assertEquals(2, given.reactions.single().count)
        assertTrue(given.reactions.single().mine)
        // Shown a second time over what Beetle then says: still two, not three.
        assertEquals(2, Pending.over(given, listOf(ch(Change.REACT, text = "👍")), me)!!.reactions.single().count)
        assertEquals(1, Pending.over(given, listOf(ch(Change.REACT, text = "👍", on = false)), me)!!.reactions.single().count)
    }

    @Test fun pinnedForEveryone() {
        val me = Who(id = "c:me", name = "Me")
        val e = Pending.over(msg("a"), listOf(ch(Change.PIN)), me)!!
        assertNull(e.pinned!!.by)                       // Silicon DM never says who, so the phone doesn't either
        assertNull(Pending.over(e, listOf(ch(Change.PIN, on = false)), me)!!.pinned)
        // Someone else pinned it first: that stays as it is.
        val theirs = msg("a").copy(pinned = Pinned(at = "2026-01-01T00:00:00Z"))
        assertEquals("2026-01-01T00:00:00Z", Pending.over(theirs, listOf(ch(Change.PIN)), me)!!.pinned!!.at)
    }

    @Test fun onlyTheLastChangeOfAThingIsSent() {
        var q = Pending.add(emptyList(), ch(Change.EDIT, text = "one"))
        q = Pending.add(q, ch(Change.REACT, text = "👍"))
        q = Pending.add(q, ch(Change.REACT, text = "🎉"))
        q = Pending.add(q, ch(Change.EDIT, text = "two"))
        q = Pending.add(q, ch(Change.REACT, text = "👍", on = false))
        assertEquals(listOf("🎉", "two", "👍"), q.map { it.text })
        assertFalse(q.last().on)
        // Deleting it ends all of that, but not what was asked of another message.
        q = Pending.add(q, ch(Change.PIN, message = "b"))
        q = Pending.add(q, ch(Change.DELETE))
        assertEquals(listOf(Change.PIN to "b", Change.DELETE to "a"), q.map { it.kind to it.message })
    }

    @Test fun theListsChangesGoOneAfterAnotherButChatsDoNotWaitForEachOther() {
        assertEquals("rail", ch(Change.CHAT_PIN, message = "").lane)
        assertEquals("rail", ch(Change.CHAT_MUTE, message = "", key = "c:two").lane)
        assertEquals("c:two", ch(Change.EDIT, key = "c:two").lane)
        // A pin moved twice counts from where the first move left it: both are sent. Unpinning ends them.
        var q = Pending.add(emptyList(), ch(Change.CHAT_PIN, message = "", text = "c:x"))
        q = Pending.add(q, ch(Change.CHAT_PIN, message = "", text = "c:y"))
        assertEquals(2, q.size)
        q = Pending.add(q, ch(Change.CHAT_PIN, message = "", on = false))
        assertEquals(1, q.size)
    }

    private fun item(k: String, pin: Int? = null, at: String = "2026-01-01T00:00:00Z") = RailItem(key = k, pin = pin, last = Last(text = "x", at = at))
    private val rail = Repo.RailState(items = listOf(item("a", 1), item("b", 2), item("c", at = "2026-01-03T00:00:00Z"), item("d", at = "2026-01-02T00:00:00Z")))
    private fun chat(kind: String, k: String, on: Boolean = true, target: String? = null) = Change(key = k, kind = kind, on = on, text = target)
    private fun keys(vararg c: Change) = Pending.over(rail, c.toList()).items.map { it.key }

    @Test fun chatsPinnedMovedAndUnpinned() {
        assertEquals(listOf("a", "b", "d", "c"), keys(chat(Change.CHAT_PIN, "d")))
        assertEquals(listOf("b", "a", "c", "d"), keys(chat(Change.CHAT_PIN, "b", target = "a")))
        assertEquals(listOf("b", "a", "c", "d"), keys(chat(Change.CHAT_PIN, "a", target = "b")))
        assertEquals(listOf("b", "c", "d", "a"), keys(chat(Change.CHAT_PIN, "a", on = false)))
        assertEquals(1, Pending.over(rail, listOf(chat(Change.CHAT_PIN, "a", on = false))).items.first { it.key == "b" }.pin)
    }

    @Test fun chatsHiddenRestoredAndMuted() {
        val hidden = Pending.over(rail, listOf(chat(Change.CHAT_HIDE, "a")))
        assertEquals(listOf("b", "c", "d"), hidden.items.map { it.key })
        assertEquals(1, hidden.items.first().pin)
        assertNull(hidden.hidden.single().pin)
        val back = Pending.over(hidden, listOf(chat(Change.CHAT_HIDE, "a", on = false)))
        assertEquals(setOf("a", "b", "c", "d"), back.items.map { it.key }.toSet())
        assertTrue(back.hidden.isEmpty())
        assertTrue(Pending.over(rail, listOf(chat(Change.CHAT_MUTE, "c"))).items.first { it.key == "c" }.muted)
        // One Beetle refused changes nothing, and nothing to change is the very same list.
        assertSame(rail, Pending.over(rail, listOf(chat(Change.CHAT_HIDE, "a").copy(failed = true))))
        // Told twice (from here, then by Beetle) it is still hidden once.
        assertEquals(1, Pending.over(hidden, listOf(chat(Change.CHAT_HIDE, "a"))).hidden.size)
    }

    @Test fun keptOnThePhoneAsItIs() {
        val q = ChangeList(listOf(ch(Change.EDIT, text = "two").copy(waiting = true), ch(Change.DELETE, message = "b", failed = true).copy(error = "No.")))
        assertEquals(q, BeetleJson.decodeFromString(ChangeList.serializer(), q.encode().toString()))
    }

    @Test fun onlyARealAnswerIsAFailure() {
        for (s in listOf(0, 401, 408, 429, 500, 502, 503)) assertTrue("$s", Pending.soft(ApiError(s, "x", "x")))
        for (s in listOf(400, 403, 404, 409, 413)) assertFalse("$s", Pending.soft(ApiError(s, "x", "x")))
    }

    @Test fun wordsUnderARefusedChange() {
        assertEquals("Edit not saved", Pending.words(ch(Change.EDIT)))
        assertEquals("Not unpinned", Pending.words(ch(Change.PIN, on = false)))
        assertNotNull(Pending.words(ch(Change.DELETE)))
    }

    @Test fun aVoiceNotesBarsStayAsItSettles() {
        val here = Attachment(kind = "audio", voice = true, duration = 4210, local = "/data/x.aac")
        val sent = Attachment(kind = "audio", voice = true, duration = 4210, url = "/api/media/9", transcript = "Hi")
        assertEquals(waveOf(here), waveOf(sent))
    }
}
