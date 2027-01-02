package com.teamofsilicons.beetle.phone

import com.teamofsilicons.beetle.data.BeetleJson
import com.teamofsilicons.beetle.data.Device
import com.teamofsilicons.beetle.data.InboxItem
import com.teamofsilicons.beetle.data.PhoneSilicon
import com.teamofsilicons.beetle.data.PhoneState
import com.teamofsilicons.beetle.data.json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Always allow, Ask each time, Deny: one choice for each silicon, part and device. */
class ChoicesTest {
    private fun state(s: String) = BeetleJson.decodeFromString(PhoneState.serializer(), s)

    @Test fun `a Beetle that knows the choices sends them, null where nothing is chosen, and an older one sends none`() {
        val told = state("""{"silicons":[{"handle":"scout","choices":{"location":"ask","photos":null}}],
            "devices":[{"id":"d_mac","computer":true,"choices":{"scout":{"terminal":"folders","screen":null}}}]}""")
        assertTrue(told.choosing)
        assertEquals("ask", told.silicons[0].choices?.get("location"))
        assertNull(told.silicons[0].choices?.get("photos"))
        assertEquals("folders", told.devices[0].choices?.get("scout")?.get("terminal"))
        assertFalse(state("""{"silicons":[{"handle":"scout","access":{"location":"yes"}}],"devices":[{"id":"d_mac"}]}""").choosing)
    }

    @Test fun `the words are the same in every Beetle, and notifications have no asking each time`() {
        assertEquals(listOf("Always allow", "Ask each time", "Deny"), choicesFor("location").map(::choiceWords))
        assertEquals(listOf("Always allow", "Deny"), choicesFor("notify").map(::choiceWords))
        assertEquals("Always in folders…", choiceWords("folders"))
    }

    @Test fun `what is open to all their silicons shows as always until they choose`() {
        assertEquals("always", choiceShown("all", null))
        assertEquals("deny", choiceShown("all", "deny"))
        assertNull(choiceShown("list", null))
    }

    @Test fun `a choice is sent for one device`() {
        assertEquals(json("from" to "phone-1", "target" to "ref1", "choices" to json("device" to "ask")), choiceBody("device", "ask", "phone-1", "ref1", null))
        assertEquals(json("target" to "mac", "choices" to json("terminal" to "deny")), choiceBody("terminal", "deny", null, "ref1", "mac"))
        assertEquals(json("from" to "phone-1", "choices" to json("photos" to "always")), choiceBody("photos", "always", "phone-1", null, null))
    }

    @Test fun `a choice shows at once, and in the older marks too`() {
        val s = choseOf(PhoneSilicon(handle = "scout", access = mapOf("wifi" to "yes"), choices = mapOf("wifi" to "always")), "location", "ask")
        assertEquals(mapOf("wifi" to "yes", "location" to "yes"), s.access)
        assertEquals(mapOf("wifi" to "always", "location" to "ask"), s.choices)
        val d = choseOn(Device(id = "mac", choices = mapOf("scout" to mapOf("files" to "folders"))), "scout", "terminal", "deny")
        assertEquals("no", d.marks["scout"]?.get("terminal"))
        assertEquals(mapOf("files" to "folders", "terminal" to "deny"), d.choices?.get("scout"))
    }

    @Test fun `who has which choice in a line`() {
        assertEquals("Always allow", choicesLine(listOf("Scout" to "always", "Mira" to "always")))
        assertEquals("Always allow: Scout · Deny: Mira and Ada", choicesLine(listOf("Mira" to "deny", "Scout" to "always", "Ada" to "deny")))
        assertEquals("Ask each time: Scout", choicesLine(listOf("Scout" to "ask", "Mira" to null)))
        assertEquals("Deny: A, B and 2 more", choicesLine(listOf("A", "B", "C", "D").map { it to "deny" } + ("E" to null)))
        assertEquals("Not chosen yet", choicesLine(listOf("Scout" to null)))
        assertEquals("Not chosen yet", choicesLine(emptyList()))
    }

    @Test fun `the first time brings up the choice itself, later Allow or not for this one`() {
        assertEquals(listOf("always", "each", "deny"), permitAnswers("location", null).map { it.id })
        assertEquals(listOf("Always allow", "Ask each time", "Deny"), permitAnswers("location", null).map { it.words })
        assertEquals(listOf("once", "no", "always"), permitAnswers("location", "ask").map { it.id })
        assertEquals(listOf("Allow this one", "Don’t allow", "Always allow"), permitAnswers("location", "ask").map { it.words })
        assertEquals("asking each time stands first where most harm can be done", listOf("each", "always", "deny"), requestAnswers(listOf("terminal")).map { it.id })
        assertEquals(listOf("always", "deny"), requestAnswers(listOf("notify")).map { it.id })
        assertEquals(listOf("always", "each", "deny"), requestAnswers(listOf("notify", "location")).map { it.id })
        assertEquals(listOf(PermitAnswer.Always, PermitAnswer.Each, PermitAnswer.Once), PermitAnswer.entries.filter { it.yes })
        assertNull(PermitAnswer.of("later"))
    }

    @Test fun `what a silicon wants now, as Beetle sends it`() {
        val item = BeetleJson.decodeFromString(InboxItem.serializer(), """{"seq":4,"kind":"permit","id":"p_1","part":"location","choice":null,"silicon":{"id":"si:pebble","name":"Pebble"},"handle":"pebble","title":"Pebble would like to see your location","text":"Where you are now, to say when to leave."}""")
        assertEquals("permit", item.kind)
        assertEquals("location", item.part)
        assertNull(item.choice)
    }
}
