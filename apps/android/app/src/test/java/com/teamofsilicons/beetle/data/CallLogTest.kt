package com.teamofsilicons.beetle.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The calls of a chat: where they go among its messages, what is known of them, and one of them opened. */
class CallLogTest {
    private fun time(at: String) = "2026-12-31T$at:00.000Z"
    private fun call(id: String, at: String, how: String = "answered", state: String = "ended") = CallCard(ringid = id, at = time(at), how = how, state = state, back = "Call back")
    private inline fun <reified T> read(json: String): T = BeetleJson.parseToJsonElement(json).decode<T>()

    @Test fun `they go where they happened`() {
        val calls = listOf(call("a", "09:00"), call("b", "10:30"), call("c", "10:31"), call("d", "12:00"))
        val among = CallLog.among(calls, listOf(time("10:00"), null, time("11:00"), time("11:30")))
        assertEquals(listOf("a"), among[0]?.map { it.ringid })
        assertEquals(listOf("b", "c"), among[2]?.map { it.ringid })
        assertEquals("after the last message", listOf("d"), among[4]?.map { it.ringid })
        assertEquals(3, among.size)
        assertEquals("a chat with calls only", 4, CallLog.among(calls, emptyList())[0]?.size)
        assertTrue(CallLog.among(emptyList(), listOf(time("10:00"))).isEmpty())
    }

    @Test fun `what Beetle says of a stretch of time is all there is of it`() {
        val had = listOf(call("a", "09:00"), call("b", "10:00"), call("c", "11:00"))
        assertEquals(listOf("a", "x", "c"), CallLog.with(listOf(call("x", "10:30")), time("09:30"), time("11:00"), had).map { it.ringid })
        assertEquals(emptyList<CallCard>(), CallLog.with(emptyList(), "", null, had))
        val now = CallLog.with(listOf(call("b", "10:00", "missed")), had)
        assertEquals(listOf("a", "b", "c"), now.map { it.ringid })
        assertEquals("missed", now[1].how)
    }

    @Test fun `the card offers to call when nobody talked`() {
        assertEquals("Call back", call("a", "09:00", "missed").offers)
        assertNull(call("a", "09:00").offers)
        assertNull(call("a", "09:00", "going").offers)
        val c = read<CallCard>("""{"ringid":"r","at":"x","how":"going","state":"active","join":true,"text":"Ana called the group","note":"Ana is on it","ms":null,"new":1}""")
        assertTrue(c.join)
        assertFalse(c.over)
        assertEquals("Ana called the group, Ana is on it", c.words)
    }

    private val past = read<CallPast>("""{
        "call":{"ringid":"r","at":"2026-12-31T10:00:00.000Z","text":"Ana called you","note":"25 min"},
        "people":[{"id":"c:ana","name":"Ana Ruiz","placed":true,"stays":[{"from":"2026-12-31T10:00:00.000Z","to":"2026-12-31T10:25:00.000Z"}]},{"id":"c:me","name":"Me Too","me":true,"stays":[],"note":"No answer"}],
        "recording":{"state":"archived","ms":1500000},"voicemail":null,
        "lines":[{"id":1,"ms":4000,"from":{"id":"c:ana","name":"Ana Ruiz"},"text":"Did you book the train?"},{"id":2,"ms":3845000,"from":{"id":"c:me","name":"Me Too","me":true},"text":"Yes, the early TRAIN, train 7."}]
    }""")

    @Test fun `a call opened`() {
        assertTrue(past.people[0].words.startsWith("Called · "))
        assertTrue(past.people[0].words.contains(" – "))
        assertEquals("No answer", past.people[1].words)
        assertEquals("The recording is in Silicon Ring’s archive. Getting it back takes up to 12 hours.", past.recording?.words)
        assertNull(CallRecording("ready").words)
        assertTrue(CallRecording("restoring", readyBy = time("10:00")).words!!.contains("It is here by "))
        assertNull(past.voicemail)
        assertTrue(past.copied.startsWith("Ana called you\n"))
        assertTrue(past.copied.endsWith(" · 25 min\n\n[0:04] Ana Ruiz: Did you book the train?\n[1:04:05] Me Too: Yes, the early TRAIN, train 7.\n"))
        assertEquals("Call with Ana 2026-12-31", past.file("Ana"))
    }

    @Test fun `what was said is searched`() {
        assertEquals(2, past.found("").size)
        assertEquals(listOf(1L, 2L), past.found("train").map { it.id })
        assertEquals("by who said it too", listOf(2L), past.found("you early").map { it.id })
        assertTrue(past.found("plane").isEmpty())
    }

    @Test fun `a missed call is the last line of its chat`() {
        val item = read<RailItem>("""{"key":"c:1","unread":1,"last":{"text":"Missed call from Ana","at":"3","mine":false,"status":null,"call":{"ringid":"r","video":false}}}""")
        assertNotNull(item.last?.call)
        assertNull(read<RailItem>("""{"key":"c:1","last":{"text":"Hi","at":"3"}}""").last?.call)
    }
}
