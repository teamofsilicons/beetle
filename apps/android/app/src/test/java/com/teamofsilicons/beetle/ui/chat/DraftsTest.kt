package com.teamofsilicons.beetle.ui.chat

import com.teamofsilicons.beetle.data.*
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.junit.Assert.*
import org.junit.Test

class DraftsTest {
    @Test fun opensRemoteDraftDirectlyFromTheApi() {
        val reply = json("version" to "r2", "draft" to json("text" to "From\nanother device", "attachments" to emptyList<String>()))
        val draft = reply.getValue("draft").decode<Draft>()
        assertEquals("From\nanother device", draft.text)
        assertEquals("From another device", draft.preview())
    }

    @Test fun lateRepliesAndConflicts() {
        val blank = DraftState()
        val a = blank.edited(Draft("A", attachments = listOf(Attachment(local = "/private.aac", voice = true))))
        val b = a.edited(a.draft!!.copy(text = "B"))
        val remote = Draft("Another device")
        assertEquals(b, b.answered(blank, remote, "r", false))
        assertEquals(b.copy(version = "1"), b.answered(a, a.draft, "1", false))
        val both = b.answered(b, remote, "r", true)
        assertEquals(remote, both.other)
        assertEquals(b.draft, both.draft)
        assertEquals(both, both.encode().decode<DraftState>())
        val cleared = b.edited(Draft())
        assertEquals(remote, cleared.answered(cleared, remote, "r", true).draft)
        assertNotNull(cleared.change)
    }

    @Test fun cloudDraftOnlyCarriesSealedReferencesAndGifData() {
        val file = Attachment(local = "/private.aac", url = "file:///private.aac", voice = true, ref = "sealed", transcript = "private")
        val gif = Gif(providerId = "test", url = "https://example.test/a.gif")
        val draft = Draft("Unsent", "dm-abc", "Taylor", "Original", listOf(file, Attachment(gif = gif)))
        val state = DraftState(version = "v1").edited(draft)
        val body = DraftSync.body(state)
        assertEquals(state.change, body.str("change"))
        assertEquals("v1", body.str("version"))
        assertEquals(json("text" to "Unsent", "replyTo" to "dm-abc", "replyFrom" to "Taylor", "replyText" to "Original",
            "attachments" to listOf(json("ref" to "sealed"), json("gif" to gif.encode()))), body.obj("draft"))
        assertEquals(kotlinx.serialization.json.JsonNull, DraftSync.body(state.edited(Draft()))["draft"])
    }

    @Test fun cleanDraftRestoresNewCloudEditsAndClears() {
        val saved = DraftState(Draft("Before"), version = "v1")
        val changed = saved.answered(saved, Draft("After"), "v2", false)
        assertEquals("After", changed.draft?.text)
        assertEquals("v2", changed.version)
        assertNull(changed.answered(changed, null, "", false).draft)
    }

    @Test fun aLostSaveCanBeFollowedByEditsOrAClearAcrossProcessRestarts() {
        val a = DraftState(version = "initial").edited(Draft("A"))
        assertNull(a.edited(Draft("B")).previousChange)
        val attempted = a.attempting().encode().decode<DraftState>()
        assertSame(attempted, attempted.attempting())
        val b = attempted.edited(Draft("B"))
        val c = b.edited(Draft("C")).encode().decode<DraftState>()
        assertEquals(a.change, DraftSync.body(c).str("previousChange"))
        assertEquals(a.change, DraftSync.body(c.edited(Draft())).str("previousChange"))
        assertEquals(c.change, c.attempting().edited(Draft("D")).previousChange)

        val ack = c.answered(attempted, Draft("A"), "rev-a", false)
        assertEquals("rev-a", ack.version)
        assertEquals("C", ack.draft?.text)
        assertNull(ack.previousChange)
        assertFalse("previousChange" in DraftSync.body(ack))
        val conflict = c.attempting().answered(c.attempting(), Draft("Other"), "other", true)
        assertEquals("Other", conflict.other?.text)
        assertEquals("C", conflict.draft?.text)
        assertNull(conflict.edited(Draft("Next")).previousChange)
    }

    @Test fun localEditsAndClearsMaskOnlyTheCorrectCloudPreview() {
        val item = BeetleJson.decodeFromString(RailItem.serializer(), """{"key":"s:sage","draftPreview":"From desktop","draftVersion":"a"}""")
        assertEquals("From desktop", item.draftText(emptyMap()))
        assertEquals("From desktop", item.draftText(mapOf("c:other" to "Private")))
        assertEquals("From phone", item.draftText(mapOf(item.key to Draft(" From\n phone ").preview())))
        assertNull(item.draftText(mapOf(item.key to null)))
        assertTrue(item.copy(draftVersion = "b").draftChangedSince(item))
        assertTrue(RailItem(key = item.key).draftChangedSince(item))
        assertFalse(item.copy(unread = 2).draftChangedSince(item))
        assertFalse(RailItem(draftVersion = "").draftChangedSince(RailItem()))
        val live = item.copy(draftPreview = "New", draftVersion = "b")
        val merged = Rail(items = listOf(item)).reconcile(Repo.RailState(items = listOf(item)), Repo.RailState(items = listOf(live)))
        assertEquals("New", merged.items.single().draftPreview)
    }

    @Test fun draftPreviewIncludesNonTextMessagesWithoutCuttingSavedText() {
        assertEquals("Voice note", Draft(attachments = listOf(Attachment(voice = true))).preview())
        assertEquals("GIF", Draft(attachments = listOf(Attachment(gif = Gif()))).preview())
        assertEquals("notes.pdf", Draft(attachments = listOf(Attachment(name = "notes.pdf"))).preview())
        assertEquals("Reply", Draft(replyTo = "dm-123").preview())
        val draft = Draft("a".repeat(158) + "😄" + "b".repeat(500))
        assertEquals("a".repeat(158) + "…", draft.preview())
        assertEquals(draft.text, DraftSync.body(DraftState().edited(draft)).obj("draft")?.str("text"))
    }

    @Test fun feedChangesDuringARequestSurviveOtherFlushSignals() = kotlinx.coroutines.runBlocking {
        val schedule = DraftSchedule()
        schedule.begin()
        schedule.expedite(true)
        schedule.expedite(false)
        assertTrue(schedule.refresh)
        schedule.begin()
        assertFalse(schedule.refresh)
        schedule.expedite(false)
        schedule.rest()
        assertFalse(schedule.refresh)
    }

    @Test fun aDraftWaitsUntilTheyStopTyping() = kotlinx.coroutines.runBlocking {
        val schedule = DraftSchedule(pause = 300)
        val from = System.nanoTime()
        fun gone() = (System.nanoTime() - from) / 1_000_000
        val keys = launch { repeat(6) { delay(100); schedule.typed() } }
        schedule.rest()
        assertTrue("went after ${gone()} ms, while they typed", gone() >= 850)
        keys.join()
        // Leaving the chat waits for nothing.
        val again = System.nanoTime()
        launch { delay(20); schedule.expedite(false) }
        schedule.rest()
        assertTrue((System.nanoTime() - again) / 1_000_000 < 250)
    }

    @Test fun chatModelsAreScopedToOneSignInAndNeverUseSessionSecretsAsKeys() {
        val original = SignIn("https://example.test", "fake-session-id", "c:ana")
        val chat = original.chatKey("s:sage")
        assertEquals(chat, original.chatKey("s:sage"))
        assertNotEquals(chat, original.chatKey("s:another"))
        assertFalse(chat.contains(original.sid))
        assertNotEquals(chat, original.copy(sid = "replacement").chatKey("s:sage"))
        // A handle in an organization can change: it is the same sign-in, and its chats stay open.
        assertEquals(chat, original.copy(accountId = "c:bo").chatKey("s:sage"))
        assertEquals(original, original.encode().decode<SignIn>())
        assertFalse("viewScope" in original.encode().toString())
    }
}
