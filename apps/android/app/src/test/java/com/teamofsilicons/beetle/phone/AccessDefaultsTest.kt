package com.teamofsilicons.beetle.phone

import com.teamofsilicons.beetle.data.BeetleJson
import com.teamofsilicons.beetle.data.PhoneState
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** Who may use what, now that some parts are open to every silicon from the start (server/phone.js OPEN). */
class AccessDefaultsTest {
    // As a Beetle with nothing set answers /api/phone: a silicon never marked is "ask" everywhere.
    private val state = BeetleJson.decodeFromString(
        PhoneState.serializer(),
        """{"caps":[
            {"id":"notify","label":"Notifications","mode":"list","default":"list","on_phone":true},
            {"id":"location","label":"Location","mode":"list","default":"list","on_phone":false},
            {"id":"bluetooth","label":"Bluetooth","mode":"all","default":"all","on_phone":true},
            {"id":"wifi","label":"Wi-Fi","mode":"all","default":"all","on_phone":false},
            {"id":"triggers","label":"Triggers","mode":"all","default":"all","on_phone":null},
            {"id":"widgets","label":"Widgets","mode":"all","default":"all","on_phone":null}],
          "silicons":[{"handle":"pebble","id":"si:pebble","name":"Pebble","allowed":true,
            "access":{"notify":"ask","location":"ask","bluetooth":"ask","wifi":"ask","triggers":"ask","widgets":"ask"}}]}""",
    )
    private val pebble = state.silicons[0]

    @Test fun `a silicon nobody marked has what is open to all, and asks for the rest`() {
        assertEquals(listOf("all", "all", "all", "all"), state.caps.drop(2).map { it.default })
        assertEquals("Bluetooth, Wi-Fi, Triggers, Widgets", hasWhat(pebble, state.caps))
        assertEquals(listOf("Nobody yet", "Nobody yet", "Everyone", "Everyone", "Everyone", "Everyone"), state.caps.map { whoHas(it, state.silicons) })
        // Where a part is open to all, unmarked reads Allowed; where it is a list, Ask.
        assertEquals(listOf("ask", "ask", "yes", "yes", "yes", "yes"), state.caps.map { markShown(it.mode, pebble.access[it.id]) })
        assertEquals("no", markShown("all", "no"))
        assertEquals("yes", markShown("all", null))
        assertEquals("ask", markShown("list", null))
    }

    @Test fun `the page says what is asked for, not that everything is`() {
        assertEquals("They ask you first for notifications and location.", asksFor(state.caps))
        assertEquals("Each asks you first.", asksFor(state.caps.map { it.copy(mode = "list") }))
        assertNull(asksFor(state.caps.map { it.copy(mode = if (it.id == "notify") "off" else "all") }))
        assertEquals("They ask you first for Wi-Fi.", asksFor(state.caps.map { it.copy(mode = if (it.id == "wifi") "list" else "all") }))
        assertNull(asksFor(emptyList()))
        assertEquals("Every silicon of yours may use it, unless you block one.", modeWords("all"))
    }
}
