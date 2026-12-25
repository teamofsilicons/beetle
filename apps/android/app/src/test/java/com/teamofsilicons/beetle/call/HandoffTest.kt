package com.teamofsilicons.beetle.call

import com.teamofsilicons.beetle.data.BeetleJson
import com.teamofsilicons.beetle.data.CallDevice
import com.teamofsilicons.beetle.data.CallOffer
import com.teamofsilicons.beetle.data.PlacedCall
import com.teamofsilicons.beetle.data.Who
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

/** A call sent from one of a carbon's devices to another. */
class HandoffTest {
    private val phone = CallDevice("d1", "iPhone 17", "ios", "Beetle", online = true, reachable = true)
    private val ring = CallDevice("d2", "Pixel 9", "android", "Ring", online = true, reachable = true)
    private val shut = CallDevice("d3", "Mac", "macos", "Beetle", online = false, reachable = false)

    // ---------- where it can go ----------

    @Test fun `only devices that can be reached are offered`() {
        val p = placesOf(listOf(phone, shut), ringHere = false)
        assertEquals(listOf(phone), p.to)
        assertFalse(p.ringHere)
        assertTrue(p.any)
        assertFalse(placesOf(listOf(shut), ringHere = false).any)
    }

    @Test fun `the one Ring on Android is this phone's, and is opened rather than sent to`() {
        val p = placesOf(listOf(phone, ring), ringHere = true)
        assertEquals(listOf(phone), p.to)
        assertSame(ring, p.ring)
    }

    @Test fun `without Ring's app here, a Ring on Android is another phone`() {
        val p = placesOf(listOf(ring), ringHere = false)
        assertEquals(listOf(ring), p.to)
        assertNull(p.ring)
    }

    @Test fun `with two of them nobody knows which is this phone's, so both are named and Ring only opens`() {
        val other = ring.copy(id = "d4", name = "Tablet")
        val p = placesOf(listOf(ring, other), ringHere = true)
        assertEquals(listOf(ring, other), p.to)
        assertNull(p.ring)
        assertTrue(p.ringHere)
    }

    @Test fun `Ring's app here that can't be reached opens without the call being sent`() {
        val p = placesOf(listOf(ring.copy(reachable = false)), ringHere = true)
        assertNull(p.ring)
        assertTrue(p.any)
    }

    @Test fun `devices are named as their carbon knows them`() {
        assertEquals("iPhone 17", placeWords(phone))
        assertEquals("Pixel 9 · Ring", placeWords(ring))
        assertEquals("Ring", placeWords(ring.copy(name = null)))
        assertEquals("another device", placeWords(CallDevice("x")))
    }

    // ---------- being asked ----------

    private val pushed = """{"ringid":"ring_1","with":{"id":"c:bo","uuid":"u-bo","kind":"carbon","name":"Bo","pfp":null},"video":true,"from":{"id":"d1","name":"iPhone 17","platform":"ios","app":"Beetle"},"to":{"id":"d9","name":"Pixel 9","platform":"android","app":"Beetle"},"expires_in_ms":58211}"""

    @Test fun `an offer reads as Beetle pushes it`() {
        val o = BeetleJson.decodeFromString(CallOffer.serializer(), pushed)
        assertEquals("Bo", callWith(o))
        assertEquals("From iPhone 17", offerFrom(o))
        assertEquals(58_211L, offerLasts(o.expiresInMs))
        val c = o.asCall()
        assertEquals("ring_1", c.ringid)
        assertEquals(true, c.video)
        assertEquals("Bo", c.with.label)
    }

    @Test fun `a call of several says how many more`() {
        val o = CallOffer("r", with = Who(id = "c:bo", name = "Bo"), group = true, count = 2)
        assertEquals("Bo and 2 others", callWith(o))
        assertEquals("Bo and 1 other", callWith(o.copy(count = 1)))
        assertNull(offerFrom(o))
    }

    @Test fun `it never stands longer than a minute`() {
        assertEquals(60_000L, offerLasts(null))
        assertEquals(60_000L, offerLasts(0))
        assertEquals(60_000L, offerLasts(900_000))
        assertEquals(4_000L, offerLasts(4_000))
    }

    @Test fun `the device that sent it says only what they did not do themselves`() {
        assertEquals("Not taken on iPhone 17.", notTaken("declined", "iPhone 17"))
        assertEquals("No answer on iPhone 17.", notTaken("expired", "iPhone 17"))
        for (quiet in listOf("taken", "withdrawn", "ended", "replaced", null)) assertNull(notTaken(quiet, "iPhone 17"))
    }

    // ---------- how it goes on ----------

    @Test fun `a call moved here goes on muted, with the camera as it was`() {
        val p = BeetleJson.decodeFromString(PlacedCall.serializer(), """{"call":{"ringid":"r","state":"active","video":true,"participants":[{"account":{"uuid":"u-bo","id":"c:bo"},"state":"joined","media_identity":"carbon:u-bo:d5"}]},"media":{"url":"ws://x","token":"t"},"handoff":{"from":{"id":"d1","name":"iPhone 17","platform":"ios","app":"Beetle"},"muted":true,"camera":true}}""")
        assertTrue(p.handoff!!.muted)
        assertTrue(p.handoff!!.camera)
        assertEquals("iPhone 17", p.handoff!!.from!!.name)
        assertEquals("carbon:u-bo:d5", p.call.participants.single().mediaIdentity)
        // One that was only joined again says nothing of another device.
        assertNull(BeetleJson.decodeFromString(PlacedCall.serializer(), """{"call":{"ringid":"r"}}""").handoff)
    }
}
