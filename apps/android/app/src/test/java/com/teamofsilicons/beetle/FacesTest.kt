package com.teamofsilicons.beetle

import com.teamofsilicons.beetle.data.BeetleJson
import com.teamofsilicons.beetle.data.Entry
import com.teamofsilicons.beetle.data.Rail
import com.teamofsilicons.beetle.data.RailItem
import com.teamofsilicons.beetle.data.Who
import com.teamofsilicons.beetle.data.asKnown
import com.teamofsilicons.beetle.notify.faceKey
import com.teamofsilicons.beetle.ui.Creature
import com.teamofsilicons.beetle.ui.chat.bubbleColors
import com.teamofsilicons.beetle.ui.chat.senderOf
import com.teamofsilicons.beetle.ui.siliconColors
import com.teamofsilicons.beetle.ui.toneOf
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Test

/**
 * A silicon's creature (and a person's photo and colour) is the same one everywhere: in a
 * notification, a shortcut, a bubble and a Live Update as in the list of chats. The list's newest
 * line, and a message, name their sender by id and name only, which draws somebody else.
 */
class FacesTest {
    // The list as Beetle answers it (server/rail.js): `last.from` carries no seed, uuid or photo.
    private val rail = BeetleJson.decodeFromString(
        Rail.serializer(),
        """{"dm":true,"items":[
          {"key":"s:pebble","kind":"silicon","title":"Pebble","id":"si:pebble","uuid":"3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b","seed":"a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d","pfp":null,"handle":"pebble",
           "last":{"text":"Done.","at":"2026-12-11T10:00:00.000Z","from":{"id":"si:pebble","name":"Pebble"},"mine":false}},
          {"key":"c:dm-scout","kind":"silicon","cid":"dm-scout","title":"Scout","id":"si:scout","uuid":"00000000-0000-4000-8000-000000000000","pfp":null,
           "last":{"text":"Hi","from":{"id":"si:scout","name":"Scout"},"mine":false}},
          {"key":"c:dm-ana","kind":"carbon","cid":"dm-ana","title":"Ana","id":"c:ana","uuid":"11111111-1111-4111-8111-111111111111","pfp":"https://photos.example/ana.jpg",
           "last":{"text":"See you","from":{"id":"c:ana","name":"Ana"},"mine":false}},
          {"key":"c:g:team","kind":"group","cid":"g:team","title":"Team","id":"g:team","pfp":"https://photos.example/team.jpg",
           "last":{"text":"On it","from":{"id":"si:pebble","name":"Pebble"},"mine":false}}
        ]}""",
    )
    private fun item(key: String): RailItem = rail.items.first { it.key == key }
    private fun cells(seed: String) = Creature.look(seed).cells.map { Triple(it.r, it.c, it.color) }

    @Test fun `a line of a chat with one other is from the chat itself`() {
        for (key in listOf("s:pebble", "c:dm-scout", "c:dm-ana")) {
            val chat = item(key)
            assertEquals(key, chat.who, chat.senderOf(chat.last?.from, rail.items))
            assertEquals(key, chat.who, chat.senderOf(null))
        }
    }

    @Test fun `a silicon's notification draws the creature the list draws`() {
        val pebble = item("s:pebble")
        val named = pebble.last!!.from!!
        // What went wrong: the line's own sender has only an id, which is another creature.
        assertEquals("si:pebble", named.creature)
        assertNotEquals(cells(pebble.who.creature), cells(named.creature))
        val sender = pebble.senderOf(named, rail.items)
        assertEquals("a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d", sender.creature)
        assertEquals(cells(pebble.who.creature), cells(sender.creature))
        assertEquals(siliconColors(pebble.who), siliconColors(sender))
        // One without a seed of Beetle's is drawn from its uuid, as Silicon Accounts draws it.
        val scout = item("c:dm-scout")
        assertEquals("00000000-0000-4000-8000-000000000000", scout.senderOf(scout.last?.from).creature)
    }

    @Test fun `a person keeps their photo and their colour`() {
        val ana = item("c:dm-ana")
        val sender = ana.senderOf(ana.last?.from)
        assertEquals("https://photos.example/ana.jpg", sender.photo)
        assertEquals(toneOf(ana.who.uuid), toneOf(sender.uuid ?: sender.id))
        assertNull(ana.last!!.from!!.photo)
    }

    @Test fun `in a group it is whoever the line names, as the list has them`() {
        val team = item("c:g:team")
        // Pebble also has a chat of its own in the list: its face there is the one drawn.
        val sender = team.senderOf(team.last?.from, rail.items)
        assertEquals(item("s:pebble").who, sender)
        // Someone the list has no chat with is drawn from what the line says.
        val stranger = Who(id = "si:nova", name = "Nova")
        assertSame(stranger, team.senderOf(stranger, rail.items))
        assertSame(stranger, team.senderOf(stranger))
        // A line that names nobody, or the group itself, is the group's.
        assertEquals(team.who, team.senderOf(null, rail.items))
        assertEquals(team.who, team.senderOf(Who(), rail.items))
        assertEquals(team.who, team.senderOf(Who(id = "g:team", name = "Team"), rail.items))
        // The name the line gives stays; a group is never somebody's own chat.
        assertEquals("Pebs", Who(id = "si:pebble", name = "Pebs").asKnown(rail.items).name)
        assertEquals(Who(id = "g:team"), Who(id = "g:team").asKnown(rail.items))
    }

    @Test fun `a message in the chat is drawn as its chat`() {
        val pebble = item("s:pebble").who
        val scout = item("c:dm-scout").who
        // A silicon's own thread names no sender; one read from Silicon DM names it without seed or uuid.
        val local = Entry(id = "t-1", role = "silicon", text = "hello")
        val overDm = Entry(id = "dm-1", role = "other", text = "hello", from = Who(id = "si:scout", name = "Scout", kind = "silicon"))
        assertEquals(pebble, senderOf(local, pebble) { null })
        assertEquals(scout, senderOf(overDm, scout) { null })
        assertEquals(bubbleColors(overDm, scout), bubbleColors(overDm.copy(from = scout), scout))
        assertNotEquals(bubbleColors(overDm, overDm.from), bubbleColors(overDm, scout))
        // In a group: as the chat's people (or the list) know them, else as the message says.
        val known = { id: String -> rail.items.firstOrNull { !it.isGroup && it.id == id }?.who }
        val inGroup = Entry(id = "dm-2", role = "other", text = "on it", from = Who(id = "si:pebble", name = "Pebble", kind = "silicon"))
        assertEquals(pebble, senderOf(inGroup, null, known))
        assertEquals(inGroup.from, senderOf(inGroup, null) { null })
        // The carbon's own is never somebody else's.
        val mine = Entry(id = "dm-3", role = "user", text = "hi", from = Who(id = "c:me", name = "Me"))
        assertEquals(mine.from, senderOf(mine, pebble, known))
    }

    @Test fun `a face kept for a moment is never another's`() {
        val pebble = item("s:pebble")
        assertNotEquals(faceKey(pebble.who, false, 144), faceKey(pebble.last!!.from!!, false, 144))
        val scout = item("c:dm-scout")
        assertNotEquals(faceKey(scout.who, false, 144), faceKey(scout.last!!.from!!.copy(kind = "silicon"), false, 144))
        assertEquals(faceKey(pebble.who, false, 144), faceKey(pebble.senderOf(pebble.last?.from), false, 144))
    }

    @Test fun `a face drawn because its photo failed is not kept in the photo's place`() {
        // A photo that loaded, and the drawing of someone who has none, are kept for next time.
        assertTrue(com.teamofsilicons.beetle.notify.keeps("/api/media?u=abc", loaded = true))
        assertTrue(com.teamofsilicons.beetle.notify.keeps(null, loaded = false))
        assertTrue(com.teamofsilicons.beetle.notify.keeps("", loaded = false))
        // The people icon or initials standing in for a photo that would not load: asked for again next time.
        assertFalse(com.teamofsilicons.beetle.notify.keeps("/api/media?u=abc", loaded = false))
        assertFalse(com.teamofsilicons.beetle.notify.keeps("https://dm.example/p.jpg", loaded = false))
    }
}
