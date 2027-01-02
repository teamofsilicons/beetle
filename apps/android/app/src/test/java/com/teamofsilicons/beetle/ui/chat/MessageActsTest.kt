package com.teamofsilicons.beetle.ui.chat

import com.teamofsilicons.beetle.data.Attachment
import com.teamofsilicons.beetle.data.BeetleJson
import com.teamofsilicons.beetle.data.Entry
import com.teamofsilicons.beetle.data.Forwarded
import com.teamofsilicons.beetle.data.RailItem
import com.teamofsilicons.beetle.data.Who
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** What a message's menu, the bar under picked messages, Info, Forward and Inspect go by. */
class MessageActsTest {
    private val mine = Entry(id = "dm-00a", code = "00a", role = "user", text = "hello", at = "2026-12-08T10:00:00.000Z", deletable = true, status = "sent")
    private val theirs = Entry(id = "dm-00b", code = "00b", role = "other", text = "hi", from = Who(id = "c:ana", name = "Ana", kind = "carbon"))
    private val silicon = Entry(id = "dm-00c", code = "00c", role = "silicon", text = "**Done**\n- one", from = Who(id = "si:sol", kind = "silicon"), deletable = true)
    private val local = Entry(id = "t-1", role = "silicon", text = "from the silicon's own thread")
    private val photo = Entry(id = "dm-00d", code = "00d", role = "user", attachments = listOf(Attachment(kind = "image", url = "/api/media?u=x")), deletable = true)

    @Test fun `the menu offers what the web chat offers`() {
        assertEquals(listOf(Act.Reply, Act.Copy, Act.Forward, Act.Edit, Act.Select, Act.Info, Act.Inspect, Act.Delete), actsFor(mine, dm = true))
        assertEquals(listOf(Act.Reply, Act.Copy, Act.Forward, Act.Select, Act.Info, Act.Inspect, Act.Report), actsFor(theirs, dm = true))
        // A silicon the carbon looks after: its message can be deleted, never edited.
        assertEquals(listOf(Act.Reply, Act.Copy, Act.Forward, Act.Select, Act.Info, Act.Inspect, Act.Report, Act.Delete), actsFor(silicon, dm = true))
        // No words: nothing to copy or edit.
        assertEquals(listOf(Act.Reply, Act.Forward, Act.Select, Act.Info, Act.Inspect, Act.Delete), actsFor(photo, dm = true))
    }

    @Test fun `what Silicon DM does is only offered for a message it holds`() {
        val plain = listOf(Act.Reply, Act.Copy, Act.Select, Act.Info, Act.Inspect)
        assertEquals(plain, actsFor(mine, dm = false))
        // Pinning needs a Beetle that has it, and a message Silicon DM holds.
        assertEquals(listOf(Act.Reply, Act.Copy, Act.Forward, Act.Pin, Act.Edit, Act.Select, Act.Info, Act.Inspect, Act.Delete), actsFor(mine, dm = true, pins = true))
        assertEquals(plain, actsFor(mine, dm = false, pins = true))
        assertEquals(plain, actsFor(local, dm = true))
        assertEquals(plain, actsFor(mine.copy(code = ""), dm = true))
        assertEquals(emptyList<Act>(), actsFor(Entry(id = "w", role = "silicon"), dm = true))
        assertFalse(Act.Delete in actsFor(mine.copy(deletable = false), dm = true))
    }

    @Test fun `copy reads as the bubble does`() {
        assertEquals("Done\n• one", copyable(silicon))
        assertEquals("**kept** as typed", copyable(mine.copy(text = "  **kept** as typed ")))
        // A silicon's words passed on by a carbon are still Markdown; a carbon's passed on are not.
        assertTrue(marked(mine.copy(forwarded = Forwarded(silicon = true))))
        assertFalse(marked(mine.copy(forwarded = Forwarded())))
        assertEquals("Done", copyable(theirs.copy(text = "**Done**", forwarded = Forwarded(silicon = true))))
        assertEquals("hello\n\nDone\n• one", copyAll(listOf(mine, photo, silicon)))
    }

    @Test fun `the bar under picked messages`() {
        assertEquals(PickedActs(copy = true, forwards = true, forward = true, deletes = true, delete = true), pickedActs(listOf(mine, silicon), dm = true))
        assertEquals(PickedActs(copy = true, forwards = true, forward = true, deletes = true, delete = false), pickedActs(listOf(mine, theirs), dm = true))
        assertEquals(PickedActs(copy = true, forwards = true, forward = false, deletes = true, delete = false), pickedActs(listOf(mine, local), dm = true))
        assertEquals(PickedActs(copy = false, forwards = true, forward = true, deletes = true, delete = true), pickedActs(listOf(photo), dm = true))
        assertEquals(PickedActs(copy = true, forwards = false, forward = false, deletes = false, delete = false), pickedActs(listOf(mine), dm = false))
    }

    @Test fun `info says when, and how far one of your own got`() {
        val exact = { iso: String? -> iso?.let { "at $it" } }
        assertEquals(listOf("Sent" to "at 2026-12-08T10:00:00.000Z", "Delivered" to "Not yet", "Read" to "Not yet"), infoRows(mine, "", exact))
        assertEquals(listOf("Delivered" to "Yes", "Read" to "Not yet"), infoRows(mine.copy(at = null, status = "delivered"), "", exact))
        assertEquals(
            listOf("Sent" to "at 2026-12-08T10:00:00.000Z", "Delivered" to "at d", "Read" to "at r", "Edited" to "at e"),
            infoRows(mine.copy(status = "read", deliveredAt = "d", readAt = "r", edited = true, editedAt = "e"), "", exact),
        )
        assertEquals(listOf("From" to "Ana", "Edited" to "Yes"), infoRows(theirs.copy(edited = true), "Ana", exact))
    }

    @Test fun `forward goes to deployed silicons and DM chats`() {
        val rail = listOf(
            RailItem(key = "s:sol", kind = "silicon", handle = "sol", title = "Sol", id = "si:sol", stage = "deployed", cid = "c1"),
            RailItem(key = "s:draft", kind = "silicon", handle = "draft", title = "Draft", stage = "setup"),
            RailItem(key = "s:old", kind = "silicon", handle = "old", title = "Old one"),
            RailItem(key = "c:c2", kind = "carbon", cid = "c2", title = "Ana", id = "c:ana"),
            RailItem(key = "c:c3", kind = "group", cid = "c3", title = "Team"),
            RailItem(key = "c:none", kind = "carbon", title = "Nowhere"),
        )
        assertEquals(listOf("s:sol", "s:old", "c:c2", "c:c3"), forwardTargets(rail).map { it.key })
        assertEquals(listOf("c:c2"), forwardTargets(rail, " ANA ").map { it.key })
        assertEquals(listOf("s:sol"), forwardTargets(rail, "si:").map { it.key })
        assertEquals(emptyList<String>(), forwardTargets(rail, "nobody").map { it.key })

        val to = forwardTargets(rail).filter { it.key == "s:sol" || it.key == "c:c3" }
        assertEquals(
            """{"from":{"cid":"c9"},"codes":["00a","00b"],"to":[{"handle":"sol"},{"cid":"c3"}],"stamp":"abc-12345678"}""",
            forwardBody(null, "c9", listOf("00a", "00b", "00a"), to, "abc-12345678").toString(),
        )
        assertEquals("""{"handle":"sol"}""", forwardBody("sol", null, listOf("00a"), to, "s").getValue("from").toString())
    }

    @Test fun `how a forward went, in a line`() {
        assertEquals("Forwarded", forwardSaying(1, 1, null))
        assertEquals("Forwarded to 3 chats", forwardSaying(3, 3, null))
        assertEquals("Forwarded to 1 of 2 chats. They left that chat.", forwardSaying(1, 2, "They left that chat."))
    }

    @Test fun `a picture keeps its place at its own size, made to fit`() {
        assertEquals(240 to 180, fitMedia(null, 300))
        assertEquals(240 to 180, fitMedia(0, 300))
        assertEquals(240 to 180, fitMedia(300, null))
        assertEquals(160 to 120, fitMedia(null, null, maxWidth = 160))
        assertEquals(120 to 90, fitMedia(120, 90))                 // small: as it is, never bigger
        assertEquals(240 to 180, fitMedia(4000, 3000))             // wide: by its width
        assertEquals(180 to 320, fitMedia(1080, 1920))             // tall: by its height
        assertEquals(240 to 1, fitMedia(5000, 10))
    }

    @Test fun `inspect says what Silicon DM holds, or what the chat shows`() {
        val stamp = { iso: String? -> iso.orEmpty() }
        val shown = BeetleJson.encodeToJsonElement(Entry.serializer(), mine).jsonObject
        assertEquals(
            listOf("Message" to "dm-00a", "Sent" to "2026-12-08T10:00:00.000Z", "Carries" to "5 characters", "Held by" to "This Beetle"),
            inspectFacts(shown, null, stamp),
        )
        val got = BeetleJson.parseToJsonElement(
            """{"conversation":"c9","message":{"message-id":"00a","sender":{"id":"c:dev","uuid":"u-1"},"message":"hello there","created_at":"t1","delivered_at":"t2","read_at":null,
               "updated_at":"t3","history":[{"message":"hello"}],"reply":{"message-id":"009"},"attachment_details":[{"url":"a"},{"url":"b"}]}}""",
        ).jsonObject
        assertEquals(
            listOf(
                "Message" to "00a", "Conversation" to "c9", "From" to "c:dev · u-1", "Sent" to "t1", "Delivered" to "t2",
                "Edited" to "t3 · 1 earlier version", "Answers" to "009", "Carries" to "11 characters, 2 files", "Held by" to "Silicon DM",
            ),
            inspectFacts(shown, got, stamp),
        )
        val all = BeetleJson.parseToJsonElement(inspectJson(shown, got)).jsonObject
        assertEquals(setOf("shown", "dm"), all.keys)
        assertEquals("dm-00a", all.getValue("shown").jsonObject.getValue("id").toString().trim('"'))
        assertEquals(setOf("shown"), BeetleJson.parseToJsonElement(inspectJson(shown, null)).jsonObject.keys)
    }

    @Test fun `an entry reads what Beetle sends with it`() {
        val e = BeetleJson.decodeFromString(
            Entry.serializer(),
            """{"id":"dm-00a","code":"00a","role":"user","text":"x","deletable":true,"forwarded":{"silicon":true},"edited":true,"edited_at":"e","delivered_at":"d","read_at":"r",
               "attachments":[{"kind":"image","url":"/u","width":1200,"height":800}]}""",
        )
        assertTrue(e.deletable)
        assertEquals(Forwarded(silicon = true), e.forwarded)
        assertEquals(listOf("e", "d", "r"), listOf(e.editedAt, e.deliveredAt, e.readAt))
        assertEquals(1200 to 800, e.attachments.single().let { it.width to it.height })
        // An older Beetle sends none of it.
        val old = BeetleJson.decodeFromString(Entry.serializer(), """{"id":"t-1","role":"other","text":"x"}""")
        assertFalse(old.deletable)
        assertNull(old.forwarded)
    }

    @Test fun `a video says how big it plays and how long it lasts`() {
        assertEquals("?w=1920&h=1080&duration=12500", videoQuery(1920, 1080, 0, 12500))
        // A phone held upright stores the video on its side.
        assertEquals("?w=1080&h=1920&duration=12500", videoQuery(1920, 1080, 90, 12500))
        assertEquals("?w=1080&h=1920", videoQuery(1920, 1080, 270, null))
        assertEquals("?w=1920&h=1080", videoQuery(1920, 1080, 180, 0))
        // What the phone could not read is left out, never guessed.
        assertEquals("", videoQuery(null, 1080, 0, 12500))
        assertEquals("", videoQuery(0, 1080, 0, 12500))
    }

    @Test fun `a gif keeps the size the search gave it, and says nothing when it gave none`() {
        val found = BeetleJson.decodeFromString(com.teamofsilicons.beetle.data.Gif.serializer(), """{"provider_id":"g1","url":"https://media.example/x.gif","title":"Wave","width":480,"height":270}""")
        assertEquals(480 to 270, found.width to found.height)
        val sent = BeetleJson.encodeToJsonElement(com.teamofsilicons.beetle.data.Gif.serializer(), found).jsonObject
        assertEquals("480", sent["width"].toString())
        assertEquals("270", sent["height"].toString())
        val bare = BeetleJson.encodeToJsonElement(com.teamofsilicons.beetle.data.Gif.serializer(), com.teamofsilicons.beetle.data.Gif(providerId = "g1", url = "https://media.example/x.gif")).jsonObject
        assertFalse(bare.containsKey("width"))
        assertFalse(bare.containsKey("height"))
    }
}
