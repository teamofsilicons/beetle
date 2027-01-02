package com.teamofsilicons.beetle.computers

import com.teamofsilicons.beetle.data.BeetleJson
import com.teamofsilicons.beetle.data.Device
import com.teamofsilicons.beetle.data.PhoneCap
import com.teamofsilicons.beetle.data.PhoneSilicon
import com.teamofsilicons.beetle.data.PhoneState
import com.teamofsilicons.beetle.data.json
import com.teamofsilicons.beetle.phone.saidOn
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** The carbon's computers from the phone: who may use what there, what waits, and what was printed. */
class ComputersTest {
    private val scout = PhoneSilicon(handle = "scout", id = "si:scout", name = "Scout", access = mapOf("terminal" to "yes", "location" to "yes", "bluetooth" to "no"))
    private val mira = PhoneSilicon(handle = "mira", id = "si:mira", name = "Mira")
    private val mac = Device(id = "d_mac", name = "MacBook", platform = "macos", computer = true, online = true, caps = mapOf("terminal" to "on", "triggers" to null), access = mapOf("mira" to mapOf("terminal" to "yes")), phoneAsks = true)
    private val phone = Device(id = "d_ph", name = "Pixel", platform = "android", here = true, caps = mapOf("location" to "on", "bluetooth" to null))
    private val terminal = PhoneCap(id = "terminal", label = "Terminal")
    private val location = PhoneCap(id = "location", label = "Location")
    private val bluetooth = PhoneCap(id = "bluetooth", label = "Bluetooth", mode = "all")
    private val state = PhoneState(silicons = listOf(scout, mira), caps = listOf(terminal, location, bluetooth, PhoneCap(id = "triggers", mode = "all")), devices = listOf(phone, mac))

    @Test fun `a terminal is allowed on that computer alone, whatever is said for every device`() {
        assertEquals("ask", markOn(mac, scout, "terminal"))
        assertEquals("yes", markOn(mac, mira, "terminal"))
        assertEquals(listOf(mira), allowedOn(mac, terminal, state.silicons))
    }

    @Test fun `open to everyone means all but the blocked`() = assertEquals(listOf(mira), allowedOn(phone, bluetooth, state.silicons))

    @Test fun `turned off, nobody may use anything`() {
        assertEquals(emptyList<PhoneSilicon>(), allowedOn(phone.copy(off = true), location, state.silicons))
        assertEquals("Off for every silicon", deviceWords(mac.copy(off = true), state))
    }

    @Test fun `a device in a few words`() {
        assertEquals("Awake · Mira", deviceWords(mac, state))
        assertEquals("Awake · No silicon may use it", deviceWords(mac.copy(access = emptyMap()), state))
    }

    /** As Beetle answers a phone: `caps` are the phone's own parts, and what is said for every silicon is said of the phone. */
    private val answer = """{"caps":[{"id":"location","label":"Location","mode":"list"},{"id":"triggers","mode":"all"}],
        "all_caps":[{"id":"location","label":"Location","mode":"list"},{"id":"triggers","mode":"all"},{"id":"terminal","label":"Terminal","mode":"list","here_only":true}],
        "silicons":[{"handle":"scout","id":"si:scout","name":"Scout","access":{"location":"yes"}}],
        "devices":[
          {"id":"d_ph","name":"Pixel","platform":"android","this":true,"caps":{"location":"on","triggers":null},"access":{"scout":{"location":"yes"}},"marks":{"scout":{"location":"yes","triggers":"yes"}}},
          {"id":"d_ip","name":"iPhone","platform":"ios","caps":{"location":"on","triggers":null},"access":{},"marks":{"scout":{"location":"ask","triggers":"yes"}}},
          {"id":"d_mac","name":"MacBook","platform":"macos","computer":true,"online":true,"caps":{"terminal":"on","triggers":null},"access":{"scout":{"terminal":"yes"}},"marks":{"scout":{"terminal":"yes","triggers":"yes"}}}]}"""

    @Test fun `a computer has parts this phone hasn't, and each device its own marks`() {
        val told = BeetleJson.decodeFromString(PhoneState.serializer(), answer)
        val (here, other, computer) = told.devices
        val s = told.silicons.single()
        assertEquals(listOf("terminal", "triggers"), capsOn(computer, told).map { it.id }.sorted())
        assertEquals("Awake · Scout", deviceWords(computer, told))
        // Allowed on this phone alone: the other one says so too.
        assertEquals("yes", markOn(here, s, "location"))
        assertEquals("ask", markOn(other, s, "location"))
        assertEquals(emptyList<PhoneSilicon>(), allowedOn(other, told.allCaps.first { it.id == "location" }, told.silicons))
        // Taken back there, at once.
        assertEquals("no", markOn(saidOn(computer, "scout", "terminal", "no"), s, "terminal"))
        assertEquals("yes", markOn(saidOn(computer, "scout", "terminal", "no"), s, "triggers"))
        assertEquals("Awake · No silicon may use it", deviceWords(saidOn(computer, "scout", "terminal", "no"), told))
    }

    @Test fun `an older Beetle says neither, and what it said before counts`() {
        assertEquals(listOf("terminal", "triggers"), capsOn(mac, state).map { it.id })
        assertEquals("yes", markOn(mac, mira, "terminal"))
    }

    @Test fun `of what only the computer itself may give, only Deny can be chosen here`() {
        val told = mac.copy(choices = mapOf("scout" to mapOf("terminal" to "folders"), "mira" to mapOf("terminal" to null, "triggers" to null)))
        assertEquals("folders", choiceOn(told, scout, terminal))
        assertEquals(null, choiceOn(told, mira, terminal))
        // Never open to all by a mode: it is given there, silicon by silicon.
        assertEquals(null, choiceOn(told, mira, terminal.copy(mode = "all")))
        assertEquals("always", choiceOn(told, mira, PhoneCap(id = "triggers", mode = "all")))
        assertEquals(listOf("deny"), choosableHere(mac, "terminal"))
        assertEquals(listOf("always", "ask", "deny"), choosableHere(mac, "triggers"))
        assertEquals(listOf("always", "ask", "deny"), choosableHere(phone, "location"))
    }

    private val run = BeetleJson.decodeFromString(Work.serializer(), """{"id":"j_1","handle":"scout","silicon":{"id":"si:scout","name":"Scout"},"computer":{"id":"d_mac","name":"MacBook","platform":"macos"},"state":"asking","at":"2026-12-25T10:00:00Z","why":"to check the build","needs":"ask","kind":"run","part":"terminal","what":"npm test","folder":"~/site","background":false}""")

    @Test fun `a command that waits says what, and Allow is offered only where the computer lets the phone answer`() {
        assertTrue(run.asks)
        assertFalse(run.running)
        assertEquals("Scout would like to run this on MacBook", asking(run))
        assertTrue(mayAnswer(run, state.devices))
        assertFalse(mayAnswer(run, listOf(mac.copy(phoneAsks = false))))
        assertFalse(mayAnswer(run, emptyList()))
        assertEquals("ended", "You didn’t allow it", ended(run.copy(state = "refused", endedBy = "carbon", needs = null)))
    }

    @Test fun `a terminal in a few words`() {
        val t = Work(id = "t_1", state = "open", name = "build", busy = true, program = "npm")
        assertEquals("Running npm", doing(t))
        assertEquals("npm waits for input", doing(t.copy(waiting = true)))
        assertEquals("Idle", doing(t.copy(busy = false)))
        assertEquals("You stopped it", ended(t.copy(state = "closed", endedBy = "carbon")))
    }

    @Test fun `history has one line for each thing, as it stands now`() {
        val log = listOf(Did(id = "a", what = "stopped", by = "carbon", kind = "run", target = "d_mac"), Did(id = "b", what = "refused", kind = "run", target = "d_pc"), Did(id = "a", what = "asked", kind = "run", target = "d_mac"))
        assertEquals(listOf("ran this, which you stopped", "asked to run this. You didn’t allow it"), eachOnce(log).map(::didWhat))
        assertEquals(1, eachOnce(log, "d_mac").size)
    }

    private fun out(seq: Int, text: String) = json("type" to "output", "seq" to seq, "output" to text).jsonObject

    @Test fun `after the line drops, nothing is printed twice and a hole shows`() {
        val w = Watch("t_1")
        assertTrue(w.take(out(0, "漢字 one\r\n")))
        assertEquals(12, w.from)
        assertFalse("the same again", w.take(out(0, "漢字 one\r\n")))
        assertTrue(w.take(out(12, "two\r\n")))
        assertEquals("漢字 one\ntwo", w.screen.text())
        w.take(out(100, "far on"))
        assertEquals("漢字 one\ntwo\n\n…\nfar on", w.screen.text())
        assertEquals(106, w.from)
    }
}
