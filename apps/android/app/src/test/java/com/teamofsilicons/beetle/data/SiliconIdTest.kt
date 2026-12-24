package com.teamofsilicons.beetle.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SiliconIdTest {
    @Test fun aNameSuggestsItsId() {
        assertEquals("pebble", SiliconId.slug("Pebble"))
        assertEquals("my-week-planner", SiliconId.slug("  My Week  Planner! "))
        assertEquals("zoe-bot", SiliconId.slug("Zoë Bot"))
        assertEquals("", SiliconId.slug("!!!"))
        assertEquals("scout-2", SiliconId.slug("Scout_2"))
    }

    @Test fun aLongNameNeverLeavesAHyphenAtTheEnd() {
        val id = SiliconId.slug("The quick brown fox jumps over- the lazy dog")
        assertEquals("the-quick-brown-fox-jumps-over", id)
        assertTrue(id.length <= 30)
        assertEquals("abcdefghijklmnopqrstuvwxyz012", SiliconId.slug("abcdefghijklmnopqrstuvwxyz012 4"))
    }

    @Test fun whatIsTypedIsKeptClean() {
        assertEquals("scout", SiliconId.clean("si:Scout"))
        assertEquals("my-bot_2", SiliconId.clean("My Bot_2"))
        assertEquals(30, SiliconId.clean("x".repeat(40)).length)
    }

    @Test fun anIdIsThreeToThirtyAndStartsAndEndsWithALetterOrNumber() {
        assertTrue(SiliconId.valid("abc"))
        assertTrue(SiliconId.valid("a-b_c9"))
        assertTrue(SiliconId.valid("a".repeat(30)))
        assertFalse(SiliconId.valid("ab"))
        assertFalse(SiliconId.valid("a".repeat(31)))
        assertFalse(SiliconId.valid("-abc"))
        assertFalse(SiliconId.valid("abc_"))
        assertFalse(SiliconId.valid("Abc"))
        assertFalse(SiliconId.valid("a b c"))
    }

    // ---------- whose picture is what ----------

    @Test fun irisDefaultIsNoPhotoForASilicon() {
        val iris = "https://iris.teamofsilicons.com/pfp/silicon?id=3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b"
        assertNull(Who(id = "si:scout", kind = "silicon", pfp = iris).photo)
        assertNull(RailItem(key = "s:scout", kind = "silicon", id = "si:scout", pfp = iris).who.photo)
        assertEquals("/pfp/scout-ab12c.png", Who(id = "si:scout", kind = "silicon", pfp = "/pfp/scout-ab12c.png").photo)
        assertEquals("https://example.com/me.jpg", Who(id = "c:ana", kind = "carbon", pfp = "https://example.com/me.jpg").photo)
        assertNull(Who(id = "c:ana", pfp = null).photo)
    }

    @Test fun aSiliconIsDrawnFromItsSeedThenItsUuidThenItsId() {
        assertEquals("seed-1", Who(id = "si:scout", uuid = "uuid-1", seed = "seed-1").creature)
        assertEquals("uuid-1", Who(id = "si:scout", uuid = "uuid-1").creature)
        assertEquals("si:scout", Who(id = "si:scout").creature)
        // The seed travels with every shape a silicon comes in.
        val json = """{"key":"s:scout","kind":"silicon","id":"si:scout","uuid":"uuid-1","seed":"seed-1","pfp":null,"handle":"scout","role":"custodian","stage":"setup"}"""
        val item = BeetleJson.decodeFromString(RailItem.serializer(), json)
        assertEquals("seed-1", item.who.creature)
        assertTrue(item.unfinished)
        val spec = BeetleJson.decodeFromString(SiliconSpec.serializer(), """{"handle":"scout","id":"si:scout","uuid":"uuid-1","seed":"seed-1","displayName":"Scout"}""")
        assertEquals("seed-1", spec.who.creature)
        assertEquals("seed-2", BeetleJson.decodeFromString(PhoneSilicon.serializer(), """{"handle":"scout","id":"si:scout","seed":"seed-2"}""").who.creature)
        assertFalse(RailItem(key = "s:x", kind = "silicon", handle = "x", stage = "deployed", role = "custodian").unfinished)
        assertFalse(RailItem(key = "s:x", kind = "silicon", handle = "x", stage = "setup", role = "guest").unfinished)
    }
}
