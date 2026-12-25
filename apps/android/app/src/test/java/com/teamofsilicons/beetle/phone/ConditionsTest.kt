package com.teamofsilicons.beetle.phone

import com.teamofsilicons.beetle.data.BeetleJson
import com.teamofsilicons.beetle.data.NearPlace
import com.teamofsilicons.beetle.data.Rule
import com.teamofsilicons.beetle.data.RuleWhen
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant
import java.time.ZoneId

class ConditionsTest {
    private val zone = ZoneId.of("Asia/Kolkata")
    private fun at(s: String): Instant = java.time.LocalDateTime.parse(s).atZone(zone).toInstant()
    private fun w(json: String): RuleWhen = BeetleJson.decodeFromString(RuleWhen.serializer(), json)
    private fun facts(now: String = "2026-12-25T15:30", near: Map<String, Boolean> = emptyMap(), apps: Set<String>? = null, signals: Map<String, JsonElement> = emptyMap()) =
        Facts(now = at(now), near = near, apps = apps, signals = signals, zone = zone)

    // The owner's own two examples.
    private val flowers = w("""{ "all": [ { "kind": "between", "from": "15:00", "to": "16:00" },
        { "kind": "near", "what": "flower shop", "within": 400, "beside": { "what": "river", "within": 200 } } ], "again": 180 }""")
    private val noHinge = w("""{ "all": [ { "kind": "near", "what": "flower shop", "within": 400 }, { "not": { "kind": "app", "name": "Hinge", "installed": true } } ], "again": 180 }""")

    @Test fun `flowers between three and four, near a shop by a river`() {
        val key = Conditions.nearKey(Conditions.leaves(flowers)[1])
        assertEquals("all", flowers.group)
        assertEquals("river", Conditions.leaves(flowers)[1].beside?.what)
        assertEquals(true, Conditions.holds(flowers, facts("2026-12-25T15:30", mapOf(key to true))))
        assertEquals(false, Conditions.holds(flowers, facts("2026-12-25T16:00", mapOf(key to true))))
        assertEquals(false, Conditions.holds(flowers, facts("2026-12-25T15:30", mapOf(key to false))))
        // Not known where it is: no reminder on a guess. Outside the hour, that is all it takes to know.
        assertNull(Conditions.holds(flowers, facts("2026-12-25T15:30")))
        assertEquals(false, Conditions.holds(flowers, facts("2026-12-25T12:00")))
    }

    @Test fun `flowers near a shop, while there is no Hinge on the phone`() {
        val near = mapOf(Conditions.nearKey(Conditions.leaves(noHinge)[0]) to true)
        assertEquals(true, Conditions.holds(noHinge, facts(near = near, apps = setOf("maps", "beetle"))))
        assertEquals(false, Conditions.holds(noHinge, facts(near = near, apps = setOf("hinge"))))
        // Beetle may not see the apps: it can't say there is none.
        assertNull(Conditions.holds(noHinge, facts(near = near, apps = null)))
    }

    @Test fun `a shop by a river is not any shop`() {
        assertFalse(Conditions.nearKey(Conditions.leaves(flowers)[1]) == Conditions.nearKey(Conditions.leaves(noHinge)[0]))
    }

    @Test fun `it fires as it begins to hold, once`() {
        val r = Rule(id = "r_1", whenOf = w("""{ "kind": "charging", "on": true }"""))
        fun look(before: Boolean?, charging: Boolean?, last: Instant? = null) = Conditions.look(r, before, Facts(now = at("2026-12-25T15:30"), charging = charging, zone = zone), last)
        assertEquals(Conditions.Look(true, true), look(false, true))
        assertEquals(Conditions.Look(true, false), look(true, true))
        assertEquals(Conditions.Look(false, false), look(true, false))
        // It held already as the rule arrived: that is not news. And an unknown leaves things as they were.
        assertEquals(Conditions.Look(true, false), look(null, true))
        assertEquals(Conditions.Look(false, false), look(false, null))
        // A cable put back in within the moment.
        assertFalse(look(false, true, at("2026-12-25T15:28")).fires)
        assertTrue(look(false, true, at("2026-12-25T15:26")).fires)
    }

    @Test fun `again is how long it stays quiet`() {
        val r = Rule(id = "r_1", whenOf = flowers)
        val near = mapOf(Conditions.nearKey(Conditions.leaves(flowers)[1]) to true)
        assertFalse(Conditions.look(r, false, facts("2026-12-25T15:30", near), at("2026-12-25T13:00")).fires)
        assertTrue(Conditions.look(r, false, facts("2026-12-25T15:30", near), at("2026-12-25T12:30")).fires)
        assertFalse(Conditions.look(r.copy(paused = true), false, facts("2026-12-25T15:30", near), null).fires)
    }

    @Test fun `a night runs past midnight and belongs to the day it began`() {
        val night = w("""{ "kind": "between", "from": "22:00", "to": "06:00", "days": ["fri"] }""")          // the 25th is a Friday
        assertEquals(true, Conditions.holds(night, facts("2026-12-25T23:00")))
        assertEquals(true, Conditions.holds(night, facts("2026-12-26T05:59")))
        assertEquals(false, Conditions.holds(night, facts("2026-12-26T06:00")))
        assertEquals(false, Conditions.holds(night, facts("2026-12-25T05:00")))
        assertEquals(false, Conditions.holds(night, facts("2026-12-26T23:00")))
        val late = w("""{ "kind": "between", "from": "20:00", "to": "24:00" }""")
        assertEquals(true, Conditions.holds(late, facts("2026-12-25T23:59")))
        assertEquals(false, Conditions.holds(late, facts("2026-12-26T00:00")))
    }

    @Test fun `the phone looks again when a time in it begins or ends`() {
        assertEquals(at("2026-12-25T15:00"), Conditions.nextLook(flowers, at("2026-12-25T12:00"), zone))
        assertEquals(at("2026-12-25T16:00"), Conditions.nextLook(flowers, at("2026-12-25T15:00"), zone))
        assertEquals(at("2026-12-26T15:00"), Conditions.nextLook(flowers, at("2026-12-25T16:00"), zone))
        assertNull(Conditions.nextLook(noHinge, at("2026-12-25T16:00"), zone))
        val once = w("""{ "any": [ { "kind": "time", "at": "2026-12-25T10:00:00Z" }, { "kind": "charging", "on": true } ] }""")
        assertEquals(Instant.parse("2026-12-25T10:00:00Z"), Conditions.nextLook(once, Instant.parse("2026-12-25T09:00:00Z"), zone))
        assertEquals(Instant.parse("2026-12-25T10:30:00Z"), Conditions.nextLook(once, Instant.parse("2026-12-25T10:00:00Z"), zone))
        assertNull(Conditions.nextLook(once, Instant.parse("2026-12-25T11:00:00Z"), zone))
    }

    @Test fun `a condition's own time zone counts`() {
        val there = w("""{ "kind": "between", "from": "09:00", "to": "10:00", "tz": "Europe/London" }""")
        assertEquals(true, Conditions.holds(there, facts("2026-12-25T14:45")))
        assertEquals(false, Conditions.holds(there, facts("2026-12-25T09:30")))
    }

    @Test fun `any and not, with things that can't be told`() {
        val f = Facts(battery = 0.15, charging = null, zone = zone)
        assertEquals(true, Conditions.holds(w("""{ "any": [ { "kind": "battery", "below": 0.2 }, { "kind": "charging", "on": true } ] }"""), f))
        assertNull(Conditions.holds(w("""{ "any": [ { "kind": "battery", "above": 0.2 }, { "kind": "charging", "on": true } ] }"""), f))
        assertNull(Conditions.holds(w("""{ "not": { "kind": "charging", "on": true } }"""), f))
        assertEquals(false, Conditions.holds(w("""{ "all": [ { "kind": "battery", "above": 20 }, { "kind": "charging", "on": true } ] }"""), f))
        assertNull(Conditions.holds(w("""{ "kind": "something new" }"""), f))
    }

    @Test fun `signals by value, by number and by name`() {
        val s = mapOf("motion" to JsonPrimitive("walking"), "steps" to JsonPrimitive(8200), "headphones" to JsonPrimitive("Garden Buds"), "dnd" to JsonPrimitive(false))
        fun holds(json: String) = Conditions.holds(w(json), facts(signals = s))
        assertEquals(true, holds("""{ "kind": "signal", "name": "motion", "is": "Walking" }"""))
        assertEquals(true, holds("""{ "kind": "signal", "name": "steps", "above": 8000 }"""))
        assertEquals(false, holds("""{ "kind": "signal", "name": "steps", "above": 8000, "below": 8100 }"""))
        assertEquals(true, holds("""{ "kind": "signal", "name": "headphones", "is": true }"""))
        assertEquals(true, holds("""{ "kind": "signal", "name": "headphones", "is": "garden buds" }"""))
        assertEquals(true, holds("""{ "kind": "signal", "name": "dnd", "is": false }"""))
        assertNull(holds("""{ "kind": "signal", "name": "light", "above": 10 }"""))
    }

    @Test fun `places, devices and networks as they stand`() {
        val f = Facts(inside = setOf("office"), bluetooth = listOf("Honda HR-V"), wifi = "", wifiKnown = true, zone = zone)
        assertEquals(true, Conditions.holds(w("""{ "kind": "place", "place": "office" }"""), f))
        assertEquals(true, Conditions.holds(w("""{ "kind": "place", "place": "home", "event": "exit" }"""), f))
        assertEquals(true, Conditions.holds(w("""{ "kind": "bluetooth", "device": "honda", "event": "connect" }"""), f))
        assertEquals(true, Conditions.holds(w("""{ "kind": "wifi", "network": "Home 5G", "event": "disconnect" }"""), f))
        assertNull(Conditions.holds(w("""{ "kind": "wifi", "network": "Home 5G" }"""), f.copy(wifiKnown = false)))
    }

    @Test fun `each kind of place in a rule is asked for by its number`() {
        val two = w("""{ "all": [ { "kind": "near", "what": "bakery" }, { "any": [ { "kind": "charging", "on": true }, { "kind": "near", "what": "park" } ] } ] }""")
        val rules = listOf(Rule(id = "r_1", whenOf = two), Rule(id = "r_2", whenOf = w("""{ "kind": "near", "what": "bank" }""")), Rule(id = "r_3", whenOf = w("""{ "kind": "time", "time": "08:00" }""")))
        assertEquals(listOf("r_1#0" to "bakery", "r_1#1" to "park", "r_2" to "bank"), Near.rules(rules).map { it.id to it.whenOf.what })
        // The geofences of those, and back from one to its rule and place.
        val shop = NearPlace("Rosa", 12.97, 77.59, 120.0)
        val fence = Near.fences(rules, mapOf("r_1#0" to listOf(shop))).single()
        assertEquals("r_1#0" to 0, Near.parse(fence.id))
        val kept = NearKept(found = mapOf("r_1#0" to listOf(shop)), inside = setOf(Near.key("r_1#0", shop)))
        assertEquals("Rosa", Conditions.reached(rules[0], kept)?.name)
        assertNull(Conditions.reached(rules[1], kept))
    }

    @Test fun `only what has no watcher of its own is weighed`() {
        assertTrue(Conditions.weighed(flowers))
        assertTrue(Conditions.weighed(w("""{ "kind": "battery", "below": 0.2 }""")))
        assertFalse(Conditions.weighed(w("""{ "kind": "place", "place": "office" }""")))
        assertFalse(Conditions.weighed(w("""{ "kind": "time", "time": "08:00" }""")))
    }

    @Test fun `a geofence that just told knows better than the last location`() {
        assertEquals(setOf("office"), Conditions.insideNow(setOf("home"), 100, mapOf("office" to 200L, "home" to -150L)))
        assertEquals(setOf("home"), Conditions.insideNow(setOf("home"), 300, mapOf("office" to 200L, "home" to -150L)))
        assertEquals(emptySet<String>(), Conditions.insideNow(null, 0, mapOf("home" to -150L)))
        assertNull(Conditions.insideNow(null, 0, emptyMap()))
    }

    @Test fun `a changed condition starts over`() {
        val a = Rule(id = "r_1", whenOf = flowers)
        assertEquals(Conditions.heldKey(a), Conditions.heldKey(a.copy(firedAt = "2026-12-25T10:00:00Z")))
        assertFalse(Conditions.heldKey(a) == Conditions.heldKey(a.copy(whenOf = noHinge)))
    }
}
