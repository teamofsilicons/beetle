package com.teamofsilicons.beetle.org

import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant

class WordsTest {
    @Test fun `an id comes from a name`() {
        assertEquals("zeta-works", OrgId.slug("Zeta Works"))
        assertEquals("creme-brulee", OrgId.slug("  Crème  Brûlée! "))
        assertEquals("", OrgId.slug("株式会社"))
        assertEquals(30, OrgId.slug("a".repeat(50)).length)
        assertEquals("acme_2", OrgId.clean("C:Acme_2"))
        assertTrue(OrgId.valid("a-1")); assertFalse(OrgId.valid("ab")); assertFalse(OrgId.valid("Acme"))
    }

    @Test fun `who can be invited`() {
        assertTrue(isWho("bea@example.com")); assertTrue(isWho("c:bea")); assertTrue(isWho("bea"))
        assertFalse(isWho("bea@")); assertFalse(isWho("")); assertFalse(isWho("two words"))
        assertEquals("bea-r", handleFrom("bea+r@example.com"))
        assertEquals("bea", handleFrom("c:bea.globex"))
        assertEquals(listOf("bea@example.com", "c:kim"), whoIn("bea@example.com, c:kim;\n<"))
        val l = InviteLine(1)
        assertNotNull(l.lacks(false))
        l.write("bea@example.com"); assertEquals("bea", l.handle); assertNull(l.lacks(false)); assertEquals("Choose a team.", l.lacks(true))
        l.named("Beatrix"); l.write("bea@example.org"); assertEquals("beatrix", l.handle)
    }

    @Test fun `a link is known wherever it was copied from`() {
        assertEquals("org/join" to "abcdef123456", linkIn(" https://beetle.example/#/org/join/abcdef123456 "))
        assertEquals("invite" to "abcdef123456", linkIn("Come along: https://beetle.example/#/invite/abcdef123456"))
        assertNull(linkIn("https://beetle.example/#/settings")); assertNull(linkIn(null))
    }

    @Test fun `what a link says about itself`() {
        val now = Instant.parse("2027-01-10T10:00:00Z")
        fun link(ends: String?, used: Int = 0, max: Int? = null, ask: Boolean = false) = OrgLink(endsAt = ends, used = used, max = max, ask = ask, teams = listOf(Named(id = "1", name = "Design"))).words(now = now)
        assertEquals("Into Design · Used 3 of 10 · Ends in 4 days", link("2027-01-14T10:00:00Z", 3, 10))
        assertEquals("Into Design · Used 1 time · Doesn’t end · Asks first", link(null, 1, ask = true))
        assertEquals("Into Design · Ended", link("2027-01-09T10:00:00Z"))
        assertEquals("Into Design · Ends within the hour", link("2027-01-10T10:30:00Z"))
    }

    @Test fun `what is asked for a link`() {
        val now = Instant.parse("2027-01-10T10:00:00Z")
        val c = LinkChoices()
        assertEquals("2027-01-17T10:00:00Z", c.body(now)["ends_at"]!!.jsonPrimitive.content)
        assertEquals(JsonNull, c.body(now)["max"])
        assertTrue(c.ok(false)); assertFalse(c.ok(true))
        c.limited = true; c.max = "0"; assertFalse(c.ok(false)); c.max = "5"; assertTrue(c.ok(false))
        // One that is being changed keeps its end, unless another is chosen.
        assertNull(LinkChoices(OrgLink(endsAt = "2027-01-12T10:00:00Z")).body(now)["ends_at"])
    }

    @Test fun `the part of a picture stays inside it`() {
        val c = Cut.of(400f, 200f)
        assertEquals(100f, c.x, 0f); assertEquals(200f, c.side, 0f)
        assertEquals(200f, c.moved(999f, 999f).x, 0f); assertEquals(0f, c.moved(999f, 999f).y, 0f)
        val z = c.zoomed(2f)
        assertEquals(100f, z.side, 0f); assertEquals(150f, z.x, 0f); assertEquals(50f, z.y, 0f)
        assertEquals(c.side, z.zoomed(0.1f).side, 0f)
    }

    @Test fun `a code is a square with its three corners`() {
        val q = Qr.of("https://beetle.example/#/org/join/0123456789abcdef0123456789abcdef01234567")!!
        assertTrue(q.all { it.size == q.size }); assertEquals(1, q.size % 4)
        fun corner(x: Int, y: Int) = (0..6).all { i -> q[y][x + i] && q[y + 6][x + i] && q[y + i][x] && q[y + i][x + 6] } && !q[y + 1][x + 1] && q[y + 3][x + 3]
        assertTrue(corner(0, 0)); assertTrue(corner(q.size - 7, 0)); assertTrue(corner(0, q.size - 7))
    }
}
