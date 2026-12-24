package com.teamofsilicons.beetle.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

/** Chat requests: the list's field, and what continuing, removing and writing do to the list held. */
class RequestsTest {
    private val rail = BeetleJson.decodeFromString(
        Rail.serializer(),
        """{"dm":true,"items":[
            {"key":"c:c:ana::c:dev","cid":"c:ana::c:dev","kind":"carbon","id":"c:ana","title":"Ana","pfp":null,"href":"#/c/c%3Aana%3A%3Ac%3Adev",
             "last":{"text":"Hi","at":"2026-12-12T09:00:00.000Z","mine":false,"from":{"id":"c:ana","name":"Ana"}},"unread":2,"at":"2026-12-12T09:00:00.000Z","request":true},
            {"key":"s:pebble","kind":"silicon","cid":null,"title":"pebble","id":"si:pebble","handle":"pebble","unread":0,"at":"2026-12-11T09:00:00.000Z"},
            {"key":"c:c:bo::c:dev","cid":"c:bo::c:dev","kind":"carbon","id":"c:bo","title":"Bo","unread":0,"at":"2026-12-10T09:00:00.000Z"}]}""",
    ).items

    @Test fun `the field is there on a request and absent means none`() {
        assertEquals(listOf(true, false, false), rail.map { it.request })
        assertEquals(listOf(true, false, false), rail.map { it.asksAnswer() })
        assertFalse((null as RailItem?).asksAnswer())
        // Only a chat with one person is ever a request, whatever the field says.
        assertFalse(rail[1].copy(request = true).asksAnswer())
        assertEquals(2, rail[0].unread)
    }

    @Test fun `continue puts Beetle's answer in the item's place`() {
        val answer = BeetleJson.decodeFromString(RailItem.serializer(), """{"key":"c:c:ana::c:dev","cid":"c:ana::c:dev","kind":"carbon","id":"c:ana","title":"Ana","unread":0,"at":"2026-12-12T09:00:00.000Z"}""")
        val now = rail.with(answer)
        assertEquals(listOf("c:c:ana::c:dev", "s:pebble", "c:c:bo::c:dev"), now.map { it.key })
        assertFalse(now[0].request)
        assertEquals(3, now.size)
        // A `rail` event for a chat not listed yet adds it, newest first.
        val fresh = RailItem(key = "c:c:cy::c:dev", cid = "c:cy::c:dev", kind = "carbon", title = "Cy", at = "2026-12-12T10:00:00.000Z", last = Last(text = "Hello", at = "2026-12-12T10:00:00.000Z"))
        assertEquals("c:c:cy::c:dev", rail.with(fresh).first().key)
    }

    @Test fun `remove, here or on another device, takes the chat out`() {
        assertEquals(listOf("s:pebble", "c:c:bo::c:dev"), rail.without("c:c:ana::c:dev").map { it.key })
        assertEquals(3, rail.without("c:nobody").size)
    }

    @Test fun `writing in it answers it, and nothing else changes`() {
        val now = rail.answered("c:c:ana::c:dev")
        assertFalse(now[0].request)
        assertEquals(rail[0].copy(request = false), now[0])
        assertTrue(now.drop(1) == rail.drop(1))
        // Already answered, or not listed: the very same list.
        assertSame(now, now.answered("c:c:ana::c:dev"))
        assertSame(rail, rail.answered("s:pebble"))
        assertSame(rail, rail.answered("c:nobody"))
    }

    @Test fun `named groups accept one silicon while a direct chat stays untitled`() {
        val silicon = listOf(rail[1].who)
        assertNull(newChatBody(emptyList(), "Team", group = true))
        assertNull(newChatBody(silicon, "  ", group = true))
        assertEquals(json("members" to listOf("si:pebble"), "title" to "Team"), newChatBody(silicon, " Team ", group = true))
        assertEquals(json("members" to listOf("si:pebble")), newChatBody(silicon, "Team", group = false))
        assertEquals(json("members" to listOf("si:pebble", "c:ana")), newChatBody(silicon + rail[0].who, "", group = true))
    }

    @Test fun `pin order survives incoming messages and updates from another device`() {
        val pinned = rail.with(rail[1].copy(pin = 2)).with(rail[2].copy(pin = 1))
        assertEquals(listOf("Bo", "pebble", "Ana"), pinned.map { it.title })
        val arrived = pinned.with(RailItem(key = "c:cy", title = "Cy", at = "2026-12-13T10:00:00.000Z", last = Last(text = "Hi", at = "2026-12-13T10:00:00.000Z")))
        val later = arrived.with(pinned[1].copy(at = "2026-12-14T10:00:00.000Z"))
        assertEquals(listOf("Bo", "pebble", "Cy", "Ana"), later.map { it.title })
        val moved = later.with(later[1].copy(pin = 1)).with(later[0].copy(pin = 2))
        assertEquals(listOf("pebble", "Bo", "Cy", "Ana"), moved.map { it.title })
        assertEquals(listOf("pebble", "Cy", "Ana", "Bo"), moved.with(moved[1].copy(pin = null)).map { it.title })
    }

    @Test fun `empty chats follow messages until someone writes`() {
        val empty = rail.last().copy(at = "2026-12-14T10:00:00.000Z")
        assertEquals(listOf("Ana", "Bo", "pebble"), rail.with(empty).map { it.title })
        val wrote = empty.copy(last = Last(text = "Hey", at = "2026-12-14T10:01:00.000Z"))
        assertEquals("Bo", rail.with(wrote).first().title)
    }

    @Test fun `hidden chats and DM requests stay separate from ordinary chats`() {
        val list = BeetleJson.decodeFromString(Rail.serializer(), """{"items":[{"key":"c:a"},{"key":"c:b","pin":1}],"hidden":[{"key":"c:c"}]}""")
        assertEquals(listOf("c:b", "c:a"), list.items.inChatOrder().map { it.key })
        assertEquals("c:c", list.hidden.single().key)
        assertFalse(list.items.any { it.asksAnswer() })
        val inbox = BeetleJson.decodeFromString(Inbox.serializer(), """{"invitations":[{"kind":"request","id":"r1","title":"Ada","with":{"id":"c:ada"}}]}""")
        assertEquals("request", inbox.invitations.single().kind)
        assertEquals("c:ada", inbox.invitations.single().with?.id)
    }

    @Test fun `delayed refresh cannot undo a live pin hide or arrival`() {
        val before = Repo.RailState(items = rail)
        val cy = RailItem(key = "c:cy", title = "Cy")
        val current = before.copy(items = listOf(rail[2].copy(pin = 1), rail[1], cy), hidden = listOf(rail[0]))
        val delayed = Rail(items = rail).reconcile(before, current)
        assertEquals(current.items, delayed.items.inChatOrder())
        assertEquals(current.hidden, delayed.hidden)
    }

    @Test fun `stale reads keep recent preview but update shared preferences`() {
        val old = rail[0]
        val blank = old.copy(last = null, at = null, unread = 0, pin = 1)
        val before = Repo.RailState(items = rail)
        val result = Rail(items = listOf(blank), stale = true).reconcile(before, before)
        assertEquals(old.copy(pin = 1), result.items.single())
        val earlier = blank.copy(last = Last(text = "Earlier", at = "2026-12-09T10:00:00.000Z"))
        assertEquals(old.copy(pin = 1), earlier.withPreview(old, stale = false))
        val replacement = blank.copy(kind = "silicon", uuid = "new")
        assertEquals(replacement, replacement.withPreview(old.copy(uuid = "old"), stale = true))
    }

    @Test fun `requests retain sender identity and full inert multiline text`() {
        val wire = """{"kind":"request","id":"r1","title":"Ada","with":{"id":"c:ada","name":"Ada"},"preview":"First line\nhttps://example.test/doc\nLast line","previewAt":"2026-12-01T08:45:00Z","previewSource":"request"}"""
        val request = BeetleJson.decodeFromString(Invitation.serializer(), wire)
        assertEquals("c:ada", request.with?.id)
        assertEquals("Ada", request.with?.name)
        assertEquals("First line\nhttps://example.test/doc\nLast line", request.requestMessage)
        assertEquals("2026-12-01T08:45:00Z", request.previewAt)
        assertFalse(request.fromHistory)
        val long = "hello ".repeat(6000)
        assertEquals(long, request.copy(preview = long).requestMessage)
    }

    @Test fun `request previews distinguish prior history attachment labels and missing messages`() {
        val prior = Invitation(kind = "request", preview = "Voice note", previewSource = "history")
        assertTrue(prior.fromHistory)
        assertEquals("Voice note", prior.requestMessage)
        assertNull(prior.copy(preview = " ").requestMessage)
        assertFalse(prior.copy(preview = null).fromHistory)
        assertNull(prior.copy(kind = "group").requestMessage)
        assertNull(BeetleJson.decodeFromString(Invitation.serializer(), """{"kind":"request","id":"r2"}""").requestMessage)
    }
}
