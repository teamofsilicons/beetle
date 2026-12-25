package com.teamofsilicons.beetle.phone

import com.teamofsilicons.beetle.data.BeetleJson
import com.teamofsilicons.beetle.data.NearAnswer
import com.teamofsilicons.beetle.data.NearPlace
import com.teamofsilicons.beetle.data.PhoneState
import com.teamofsilicons.beetle.data.Rule
import com.teamofsilicons.beetle.ui.ruleWords
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant

/** Rules on a kind of place ("near a flower shop"), as Beetle sends them (server/phone.js ruleFrom, near). */
class NearRulesTest {
    private val state = BeetleJson.decodeFromString(
        PhoneState.serializer(),
        """{"rules":[
            {"id":"r_flowers","silicon":"si:pebble","handle":"pebble","label":"flowers for Mum","when":{"kind":"near","what":"flower shop","within":400,"again":180,"tags":["shop=florist"]},"notify":{"title":"Flowers","text":"For Mum"},"ting":true},
            {"id":"r_atm","handle":"pebble","when":{"kind":"near","what":"ATM","within":150,"again":30}},
            {"id":"r_paused","handle":"pebble","paused":true,"when":{"kind":"near","what":"pharmacy"}},
            {"id":"r_home","handle":"pebble","when":{"kind":"place","place":"home","event":"enter"}},
            {"id":"r_new","handle":"pebble","when":{"kind":"orbit","planet":"mars"}}]}""",
    )
    private val found = BeetleJson.decodeFromString(
        NearAnswer.serializer(),
        """{"ok":true,"area":{"lat":12.97,"lng":77.59,"radius":2000},"found":{
            "r_flowers":[{"name":"Petals","lat":12.9716,"lng":77.5946,"meters":120},{"name":"Bloom","lat":12.98,"lng":77.6,"meters":1100}],
            "r_atm":[{"name":"HDFC ATM","lat":12.9712,"lng":77.5950,"meters":60}],
            "r_gone":[{"name":"Old","lat":1,"lng":1,"meters":5}]}}""",
    ).found

    @Test fun `a near rule is read, and a rule of a kind this app does not know does no harm`() {
        val flowers = state.rules[0]
        assertEquals("near", flowers.whenOf.kind)
        assertEquals("flower shop", flowers.whenOf.what)
        assertEquals(400f, Near.withinOf(flowers))
        assertEquals(listOf("r_flowers", "r_atm"), Near.rules(state.rules).map { it.id })
        assertEquals("When a flower shop is a short walk away", ruleWords(flowers))
        assertEquals("When an ATM is a short walk away", ruleWords(state.rules[1]))
        // The kind nobody knows yet is kept as a rule, waits for nothing here, and still has words.
        assertEquals("orbit", state.rules[4].whenOf.kind)
        assertNull(Phone.nextTime(state.rules[4], java.time.ZonedDateTime.now()))
        assertTrue(ruleWords(state.rules[4]).isNotBlank())
    }

    @Test fun `a geofence around each place found, the nearest first, within what Android gives`() {
        val fences = Near.fences(state.rules, found)
        assertEquals(listOf("near|r_atm|0", "near|r_flowers|0", "near|r_flowers|1"), fences.map { it.id })
        assertEquals(listOf(150f, 400f, 400f), fences.map { it.radius })
        assertEquals(listOf("near|r_atm|0", "near|r_flowers|0"), Near.fences(state.rules, found, most = 2).map { it.id })
        assertEquals("r_flowers" to 1, Near.parse("near|r_flowers|1"))
        assertNull(Near.parse("home"))
        assertNull(Near.parse(Near.AREA))
        assertNull(Near.parse("near|r|x"))
    }

    @Test fun `it fires on coming near, and not again until its minutes have passed`() {
        val flowers = state.rules[0]
        val now = Instant.parse("2026-12-11T10:00:00Z")
        assertTrue(Near.mayFire(flowers, null, now))
        assertFalse(Near.mayFire(flowers, now.minusSeconds(179 * 60), now))
        assertTrue(Near.mayFire(flowers, now.minusSeconds(180 * 60), now))
        assertFalse(Near.mayFire(flowers.copy(paused = true), null, now))
        // Each place is remembered apart for each rule, so staying by one does not fire it over and over.
        val petals = NearPlace("Petals", 12.9716, 77.5946, 120.0)
        assertEquals("r_flowers Petals@12.9716,77.5946", Near.key("r_flowers", petals))
    }

    @Test fun `the places are asked for again when the rules change, the phone has moved on, or a day has passed`() {
        val wanted = Near.wanted(state.rules)
        assertEquals("r_atm:ATM:150.0|r_flowers:flower shop:400.0:shop=florist", wanted)
        val kept = NearKept(lat = 12.9716, lng = 77.5946, at = 1_000_000, wanted = wanted)
        assertTrue(Near.fresh(kept, wanted, 12.9720, 77.5950, 1_000_000 + 3600_000))
        assertTrue(Near.fresh(kept, wanted, null, null, 1_000_000 + 3600_000))
        assertFalse(Near.fresh(kept, wanted, 12.99, 77.62, 1_000_000 + 3600_000))             // about 3 km on
        assertFalse(Near.fresh(kept, wanted, 12.9716, 77.5946, 1_000_000 + Near.STALE_MS))
        assertFalse(Near.fresh(kept, Near.wanted(state.rules.drop(1)), 12.9716, 77.5946, 1_000_001))
        // The same words with other tags on the map are other places.
        val other = state.rules.map { if (it.id == "r_flowers") it.copy(whenOf = it.whenOf.copy(tags = listOf("shop=garden_centre"))) else it }
        assertFalse(Near.fresh(kept, Near.wanted(other), 12.9716, 77.5946, 1_000_001))
        assertFalse(Near.fresh(null, wanted, 12.9716, 77.5946, 1_000_001))
        assertEquals(111.0, Near.meters(12.9716, 77.5946, 12.9726, 77.5946), 1.0)
    }

    @Test fun `what the phone tells Beetle of a firing names the place`() {
        val e = PhoneEvent(id = "ru-r_flowers-1", kind = "rule", at = "2026-12-11T10:00:00Z", rule = "r_flowers", near = NearPlace("Petals", 12.9716, 77.5946, 120.0))
        val json = BeetleJson.encodeToString(PhoneEvent.serializer(), e)
        assertTrue(json, json.contains(""""near":{"name":"Petals","lat":12.9716,"lng":77.5946,"meters":120.0}"""))
    }
}
