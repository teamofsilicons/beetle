package com.teamofsilicons.beetle.call

import com.teamofsilicons.beetle.data.BeetleJson
import com.teamofsilicons.beetle.data.OnCall
import com.teamofsilicons.beetle.data.Who
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Who rings for a call coming in, and a call moved between a carbon's devices. */
class CallsTest {
    @Test fun `without Ring's app, Beetle rings`() {
        assertTrue(ringsHere(null, null, null))
        assertTrue("kept from when it was here", ringsHere(null, null, "100:ring"))
    }

    @Test fun `with Ring's app, Ring rings until Beetle says otherwise`() {
        assertFalse(ringsHere(null, 100, null))
        assertFalse(ringsHere(null, 100, "100:ring"))
    }

    @Test fun `Ring's app here and signed out, Beetle rings`() = assertTrue(ringsHere(null, 100, "100:beetle"))

    @Test fun `what was said of an install that is gone says nothing of a new one`() = assertFalse(ringsHere(null, 200, "100:beetle"))

    @Test fun `the carbon's own choice wins`() {
        assertTrue(ringsHere(true, 100, "100:ring"))
        assertFalse(ringsHere(false, null, null))
    }

    private val scout = OnCall(ringid = "r1", state = "active", with = Who(id = "si:scout", name = "Scout"), client = "ios-1")

    @Test fun `a call on another device can be moved here`() = assertEquals(scout, elsewhere(listOf(scout), "android-1", busy = false))

    @Test fun `no call is offered while this phone has one, nor one that takes a message`() {
        assertNull(elsewhere(listOf(scout), "android-1", busy = true))
        assertNull(elsewhere(listOf(scout.copy(state = "voicemail")), "android-1", busy = false))
    }

    @Test fun `a call Beetle was closed on can be gone back to, one hung up here can't`() {
        val mine = scout.copy(client = "android-1", here = true)
        assertEquals(mine, elsewhere(listOf(mine), "android-1", busy = false))
        assertEquals("Still on a call with Scout", onCallWords(mine, isHere(mine, "android-1")))
        // What Beetle still says a moment after it ended here.
        assertNull(elsewhere(listOf(mine), "android-1", busy = false, over = setOf("r1")))
        assertNull(elsewhere(listOf(mine.copy(here = false)), "android-1", busy = false, over = setOf("r1")))
        // Moved on from here to another device: it can come back.
        assertEquals("r1", elsewhere(listOf(scout), "android-1", busy = false, over = setOf("r1"))?.ringid)
    }

    @Test fun `a call in Ring's own app has no client, and can be moved too`() = assertEquals("r1", elsewhere(listOf(scout.copy(client = null)), "android-1", busy = false)?.ringid)

    @Test fun `it says who with and where, as Beetle's feed tells it`() {
        val c = BeetleJson.decodeFromString(OnCall.serializer(), """{"ringid":"ring_1","state":"active","since":"2026-12-25T10:00:05Z","with":{"id":"si:scout","uuid":"u-scout","kind":"silicon","name":"Scout","pfp":null},"device":{"name":"iPhone 17","platform":null},"beetle":true,"client":"ios-1"}""")
        assertEquals("On a call with Scout · iPhone 17", onCallWords(c))
        assertEquals("On a call with Scout and 2 others", onCallWords(c.copy(group = true, count = 2, device = null)))
        assertEquals("On a call with Scout and 1 other · iPhone 17", onCallWords(c.copy(group = true, count = 1)))
    }

    @Test fun `moved away, it says where to`() {
        assertEquals("Moved to iPhone 17", movedTo("iPhone 17"))
        assertEquals("Moved to another device", movedTo(null))
    }
}
