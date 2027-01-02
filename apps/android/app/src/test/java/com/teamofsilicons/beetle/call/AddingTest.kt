package com.teamofsilicons.beetle.call

import com.teamofsilicons.beetle.data.BeetleJson
import com.teamofsilicons.beetle.data.CallAdded
import com.teamofsilicons.beetle.data.Features
import com.teamofsilicons.beetle.data.GroupCall
import com.teamofsilicons.beetle.data.NotRung
import com.teamofsilicons.beetle.data.RingAccount
import com.teamofsilicons.beetle.data.RingCall
import com.teamofsilicons.beetle.data.RingInvitation
import com.teamofsilicons.beetle.data.RingParticipant
import com.teamofsilicons.beetle.data.Who
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Who comes to a call that is on and who leaves it (as apps/macos/Tests/CallAddingTests.swift has it), and the screen on it. */
class AddingTest {
    private fun person(id: String) = (id in setOf("scout", "wren")).let { silicon ->
        RingAccount(uuid = "u-$id", id = (if (silicon) "si:" else "c:") + id, kind = if (silicon) "silicon" else "carbon", displayName = id.replaceFirstChar { it.uppercase() })
    }
    private fun who(id: String) = person(id).who

    /** A call placed by [by]: who is on it, and who was rung, in order, each with how that went. */
    private fun call(state: String = "active", by: String = "me", on: List<String>, rung: List<Pair<String, String>>) = RingCall(
        ringid = "ring_1", state = state, createdBy = person(by),
        participants = on.map { RingParticipant(person(it), "joined") },
        invitations = rung.mapIndexed { i, (id, s) -> RingInvitation("inv_$i", "ring_1", from = person(by), to = person(id), state = s) },
    )
    private val bo = CallTitle(who("bo"), "Bo from work")

    @Test fun `a call of two stays as it is`() {
        for (c in listOf(
            call("ringing", on = listOf("me"), rung = listOf("bo" to "ringing")), call(on = listOf("me", "bo"), rung = listOf("bo" to "accepted")),
            call("voicemail", on = listOf("me"), rung = listOf("bo" to "missed")),
        )) assertEquals(emptyList<Face>() to bo, c.seated("u-me", emptyList(), bo))
    }

    @Test fun `a third shows at once, then as rung, then on it`() {
        val scout = listOf(Who(id = "si:scout", name = "Scout"))
        val asked = call(on = listOf("me", "bo"), rung = listOf("bo" to "accepted")).seated("u-me", scout, bo)
        val rung = call(on = listOf("me", "bo"), rung = listOf("bo" to "accepted", "scout" to "ringing")).seated("u-me", scout, bo)
        for ((people, name) in listOf(asked, rung)) {
            assertEquals(listOf("Bo" to true, "Scout" to false), people.map { it.who.label to it.on })
            assertEquals("Bo and Scout", name?.title)
            assertTrue(name!!.group)
        }
        assertFalse("not before Beetle answered", asked.first.last().may)
        assertTrue(rung.first.last().may)
        assertEquals(listOf(true, true), call(on = listOf("me", "bo", "scout"), rung = listOf("bo" to "accepted", "scout" to "accepted")).seated("u-me", emptyList(), bo).first.map { it.on })
    }

    @Test fun `a call goes by whoever is left`() {
        // The one who was added is gone again: as it was before, with the name the chat had.
        assertEquals(emptyList<Face>() to bo, call(on = listOf("me", "bo"), rung = listOf("bo" to "accepted", "scout" to "declined")).seated("u-me", emptyList(), bo))
        // The first one left: it is a call with the one who was added.
        assertEquals(emptyList<Face>() to CallTitle(who("ana"), "Ana"), call(on = listOf("me", "ana"), rung = listOf("bo" to "accepted", "ana" to "accepted")).seated("u-me", emptyList(), bo))
        // Nobody but one who doesn't answer yet: that shows.
        val (alone, name) = call(on = listOf("me"), rung = listOf("bo" to "accepted", "ana" to "ringing")).seated("u-me", emptyList(), bo)
        assertEquals(listOf(false), alone.map { it.on })
        assertEquals("Ana", name?.title)
        // Nobody at all, as it ends: its name stays.
        assertNull(call(on = listOf("me"), rung = listOf("bo" to "accepted", "ana" to "declined")).seated("u-me", emptyList(), bo).second)
    }

    @Test fun `a chat's own call keeps its name`() {
        val (people, name) = call(on = listOf("me", "bo", "ana", "scout"), rung = listOf("bo" to "accepted", "ana" to "accepted", "scout" to "accepted")).seated("u-me", emptyList(), null)
        assertNull(name)
        assertEquals(3, people.size)
    }

    @Test fun `people are called as the carbon's own chats call them`() {
        val (people, name) = call(on = listOf("me", "bo", "ana"), rung = listOf("bo" to "accepted", "ana" to "accepted")).seated("u-me", emptyList(), bo) { if (it.id == "c:ana") it.copy(name = "Mum") else it }
        assertEquals(listOf("Bo", "Mum"), people.map { it.who.label })
        assertEquals("Bo and Mum", name?.title)
    }

    @Test fun `only those not on it and not rung can be added`() {
        // One who declined, missed it or left can be rung again.
        assertEquals(setOf("c:me", "c:bo", "si:scout"), call(on = listOf("me", "bo"), rung = listOf("bo" to "accepted", "scout" to "ringing", "ana" to "declined", "cy" to "missed", "dee" to "accepted")).there)
        val twice = call(on = listOf("me", "bo"), rung = listOf("bo" to "accepted", "ana" to "declined", "ana" to "ringing"))
        assertTrue("c:ana" in twice.there)
        assertEquals(listOf("Bo", "Ana"), twice.seats("u-me").map { it.who.label })
    }

    @Test fun `the button is there while the call stands, and Beetle has it`() {
        val on = CallUi(key = "c:7", title = "Ana", who = who("ana"), group = false, ringid = "ring_1", phase = Phase.On, answeredAt = 1)
        val has = Features(addToCall = true)
        assertTrue(canAdd(on, has))
        assertTrue(canAdd(on.copy(phase = Phase.Ringing, answeredAt = null), has))
        assertTrue("joining again: for Ring they are on it all along", canAdd(on.copy(phase = Phase.Joining), has))
        for (no in listOf(on.copy(phase = Phase.Joining, answeredAt = null), on.copy(phase = Phase.Voicemail), on.copy(phase = Phase.Over), on.copy(phase = Phase.Starting, ringid = null))) assertFalse(canAdd(no, has))
        assertFalse("an older Beetle", canAdd(on, BeetleJson.decodeFromString(Features.serializer(), """{"dm":true}""")))
    }

    @Test fun `those not rung are said once`() {
        // Ring keeps a busy silicon's invitation: it is said from the answer, and not once more as the call is read.
        val got = CallAdded(call(on = listOf("me"), rung = listOf("bo" to "accepted", "scout" to "busy", "ana" to "ringing")), listOf(NotRung("si:scout", "Scout", "busy", "Scout is on another call.")))
        assertEquals("Scout is on another call.", notRungWords(got.missed))
        assertEquals(setOf("inv_2"), got.rung(listOf(who("scout"), who("ana"))).keys)
        // Asked again after a break, or added by somebody else meanwhile: rung all the same, so nothing is wrong.
        assertEquals(emptyList<NotRung>(), CallAdded(call(on = listOf("me"), rung = listOf("ana" to "ringing")), listOf(NotRung("c:ana", "Ana", "conflict", "c:ana is already being rung."))).missed)
    }

    @Test fun `not rung, in words`() {
        assertNull(notRungWords(emptyList()))
        assertEquals("Scout and Wren are on another call.", notRungWords(listOf(NotRung("si:scout", "Scout", "busy"), NotRung("si:wren", "Wren", "busy"))))
        assertEquals("Couldn’t ring Ana. No such account.", notRungWords(listOf(NotRung("c:ana", "Ana", "account_not_found", "No such account."))))
        assertEquals("Scout is on another call. Couldn’t ring Ana and Cy.", notRungWords(listOf(NotRung("si:scout", "Scout", "busy"), NotRung("c:ana", "Ana", "x", "One."), NotRung("c:cy", "Cy", "y", "Two."))))
    }

    @Test fun `those who do not come are said, and the others not`() {
        val added = mapOf("inv_1" to who("ana"), "inv_2" to who("cy"), "inv_3" to who("dee"), "inv_4" to who("scout"))
        val over = call(on = listOf("me", "bo", "dee"), rung = listOf("bo" to "declined", "ana" to "declined", "cy" to "missed", "dee" to "accepted", "scout" to "ringing")).settled(added)
        assertEquals("not one still rung, nor one who was not added from here", setOf("inv_1", "inv_2", "inv_3"), over.map { it.invitation }.toSet())
        assertEquals("Ana declined. Cy didn’t pick up.", didNotCome(over))
        assertNull(didNotCome(over.filter { it.state == "accepted" }))
        assertNull(didNotCome(listOf(Settled("inv_9", who("ana"), "cancelled"))))
    }

    @Test fun `who placed it takes anybody off, and the others those they added`() {
        fun inv(id: String, from: String, state: String) = RingInvitation("inv_$id", "ring_1", from = person(from), to = person(id), state = state)
        val c = RingCall(
            ringid = "ring_1", state = "active", createdBy = person("ana"), participants = listOf("ana", "me", "scout").map { RingParticipant(person(it), "joined") },
            invitations = listOf(inv("me", "ana", "accepted"), inv("scout", "me", "accepted"), inv("bo", "ana", "ringing")),
        )
        assertEquals(listOf(false, false, true, false), listOf("ana", "me", "scout", "bo").map { c.mayRemove(person(it), "u-me") })
        assertEquals(listOf(false, true, true, true), listOf("ana", "me", "scout", "bo").map { c.mayRemove(person(it), "u-ana") })
        assertFalse("who they are is not known yet", c.mayRemove(person("scout"), ""))
    }

    @Test fun `being taken off is no hanging up`() {
        fun mine(state: String, removed: Boolean) = RingCall(ringid = "ring_1", state = "active", participants = listOf(RingParticipant(person("me"), state, removed = removed)))
        assertTrue(mine("left", true).wasRemoved("u-me"))
        assertFalse(mine("left", false).wasRemoved("u-me"))
        assertFalse("asked back, and on it again", mine("joined", true).wasRemoved("u-me"))
        assertFalse(mine("left", true).wasRemoved("u-ana"))
    }

    @Test fun `the carbon is found on it by their account, else by how the call came about`() {
        val c = call(by = "ana", on = listOf("ana", "me"), rung = listOf("me" to "accepted", "bo" to "ringing"))
        assertEquals("u-me", c.meAmong("c:me", incoming = false, invitation = null)?.uuid)
        assertEquals("u-bo", c.meAmong(null, incoming = true, invitation = "inv_1")?.uuid)
        assertEquals("u-ana", c.meAmong(null, incoming = false, invitation = null)?.uuid)
    }

    @Test fun `a group's call says who is on it`() {
        fun g(vararg names: String, count: Int = 0) = GroupCall("ring_1", "g:trip", count, names.map { if (it == "Scout Two") Who(id = "si:scout", name = it) else Who(id = "c:x", name = it) })
        assertEquals("c:g:trip", g("Ana Ruiz").key)
        assertEquals("Ana is on a call", g("Ana Ruiz").words)
        assertEquals("a silicon keeps its whole name", "Ana and Scout Two are on a call", g("Ana Ruiz", "Scout Two").words)
        assertEquals("Ana, Bo and 1 other are on a call", g("Ana", "Bo", count = 3).words)
        assertEquals("A call is going on", g().words)
    }

    @Test fun `those still rung are named while the call is on`() {
        val ui = CallUi(key = null, title = "Ana", who = who("ana"), group = true, phase = Phase.On, people = listOf(Face(who("ana"), true), Face(who("bo"), false)))
        assertEquals("Ringing Bo…", stillRung(ui))
        assertNull("the whole call rings", stillRung(ui.copy(phase = Phase.Ringing)))
        assertNull(stillRung(ui.copy(people = listOf(Face(who("ana"), true)))))
    }

    @Test fun `a screen has the place of a camera`() {
        assertEquals("You’re sharing your screen", Sight(sharing = true).shown)
        assertEquals("You’re sharing your screen. Scout can see it", Sight(sharing = true, silicons = listOf("Scout"), sees = true).shown)
        assertEquals("You’re sharing your screen. Scout and Wren can’t see it", Sight(sharing = true, silicons = listOf("Scout", "Wren")).shown)
        assertNull("said once", Sight(sharing = true, silicons = listOf("Scout"), sees = true).watched)
        val ana = Seen("ana", who("ana"), Feed(null, false))
        val cy = Seen("cy", who("cy"), Feed(null, false, screen = true))
        assertEquals(cy, Sight(people = listOf(ana, cy)).shower)
        assertEquals("made small too", cy, smallOne(listOf(ana, cy), heard = "ana"))
    }

    @Test fun `a screen is sent in its own shape, and no larger than Ring takes`() {
        assertEquals(1920 to 864, CallMedia.screenSize(2400 to 1080))
        assertEquals("a tablet's", 1728 to 1080, CallMedia.screenSize(2560 to 1600))
        assertEquals("never made larger", 1280 to 720, CallMedia.screenSize(1280 to 720))
    }
}
