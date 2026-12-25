package com.teamofsilicons.beetle.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Test

/** Which silicons are at work, as the feed says it: the whole set, then each change. */
class AtWorkTest {
    private val work = AtWork()
    private fun on(json: String, handle: String? = null) {
        val ev = BeetleJson.parseToJsonElement(json) as kotlinx.serialization.json.JsonObject
        if (handle == null) work.on(ev) else work.on(ev, handle)
    }
    private fun say(handle: String) = work.all.value[handle]?.say

    @Test fun `a feed that opens says the whole set, and what is not in it is over`() {
        on("""{"type":"doings","doings":{"scout":{"say":"Using git","since":"2026-12-25T04:00:00Z"},"pebble":{"say":"Thinking","since":null}}}""")
        assertEquals(Doing("Using git", "2026-12-25T04:00:00Z"), work.all.value["scout"])
        assertEquals("Thinking", say("pebble"))
        on("""{"type":"doings","doings":{"pebble":{"say":"Writing"}}}""")
        assertNull(say("scout"))
        assertEquals("Writing", say("pebble"))
        on("""{"type":"doings","doings":{}}""")
        assertEquals(emptyMap<String, Doing>(), work.all.value)
    }

    @Test fun `each change is one silicon's, and null ends it`() {
        on("""{"type":"doing","handle":"scout","doing":{"say":"Reading a file"}}""")
        on("""{"type":"doing","handle":"pebble","doing":{"say":"Browsing the web"}}""")
        on("""{"type":"doing","handle":"scout","doing":{"say":"Using git"}}""")
        assertEquals("Using git", say("scout"))
        on("""{"type":"doing","handle":"scout","doing":null}""")
        assertNull(say("scout"))
        assertEquals("Browsing the web", say("pebble"))
    }

    @Test fun `a silicon's own stream says it without its name`() {
        on("""{"type":"doing","doing":{"say":"Thinking"}}""", handle = "scout")
        assertEquals("Thinking", say("scout"))
        on("""{"type":"status","status":{"state":"running","doing":null}}""", handle = "scout")
        assertNull(say("scout"))
        on("""{"type":"doing","doing":{"say":"Thinking"}}""")       // whose, nobody knows
        assertEquals(0, work.all.value.size)
    }

    @Test fun `a status carries it too, and one from an older Beetle changes nothing`() {
        on("""{"type":"status","handle":"scout","status":{"state":"running","doing":{"say":"Writing"},"activityUrl":"https://stream.example/a"}}""")
        assertEquals("Writing", say("scout"))
        on("""{"type":"status","handle":"scout","status":{"state":"running"}}""")
        assertEquals("Writing", say("scout"))
    }

    @Test fun `it counts only while the silicon runs`() {
        val d = Doing("Using git")
        assertSame(d, d.whileIn("running"))
        for (state in listOf("starting", "paused", "stopped", "crashed", null)) assertNull(d.whileIn(state))
        assertNull((null as Doing?).whileIn("running"))
    }

    @Test fun `other events and odd words leave it as it is`() {
        on("""{"type":"doing","handle":"scout","doing":{"say":"Using git"}}""")
        on("""{"type":"message","handle":"scout","key":"s:scout"}""")
        on("""{"type":"doings"}""")
        assertEquals("Using git", say("scout"))
        on("""{"type":"doing","handle":"scout","doing":{"say":"  "}}""")
        assertNull(say("scout"))
        on("""{"type":"doing","handle":"scout","doing":{"say":"${"x".repeat(60)}"}}""")
        assertEquals(40, say("scout")?.length)
    }
}
