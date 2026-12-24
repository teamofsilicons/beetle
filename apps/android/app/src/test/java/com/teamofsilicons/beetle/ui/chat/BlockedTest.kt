package com.teamofsilicons.beetle.ui.chat

import com.teamofsilicons.beetle.data.BeetleJson
import com.teamofsilicons.beetle.data.Blocked
import com.teamofsilicons.beetle.data.Entry
import com.teamofsilicons.beetle.data.History
import com.teamofsilicons.beetle.data.Step
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.time.Instant
import java.time.ZoneId
import java.util.Locale

/** The line a silicon's chat shows when it can't think: reading it, when it shows, and its words. */
class BlockedTest {
    private val out = Blocked(reason = "signed_out", providers = listOf("Claude"), canFix = true)
    private fun mine(id: String, text: String = "hello") = Entry(id = id, role = "user", text = text)
    private fun said(id: String, text: String = "hi") = Entry(id = id, role = "silicon", text = text)
    private fun failed(id: String, why: String = "Claude is signed out.") = Entry(id = id, role = "silicon", error = JsonPrimitive(why))
    private fun worked(id: String) = Entry(id = id, role = "silicon", steps = listOf(Step(id = "s1")))
    private fun over(entries: List<Entry>, blocked: Blocked? = out, working: Boolean = false, onTheWay: Boolean = false) = Stuck.over(blocked, working, onTheWay, entries)

    // ---------- reading ----------

    @Test fun theFirstPageCarriesIt() {
        val h = BeetleJson.decodeFromString(History.serializer(), """{"entries":[],"live":null,"blocked":{"reason":"limit","providers":["Claude"],"resets":"2026-12-12T18:40:00.000Z","canFix":true}}""")
        assertEquals(Blocked("limit", listOf("Claude"), "2026-12-12T18:40:00.000Z", true, null), h.blocked)
        assertNull(BeetleJson.decodeFromString(History.serializer(), """{"entries":[]}""").blocked)
        assertNull(BeetleJson.decodeFromString(History.serializer(), """{"entries":[],"blocked":null}""").blocked)
    }

    @Test fun theStreamSaysItAndTakesItBack() {
        val ev = BeetleJson.parseToJsonElement("""{"type":"blocked","blocked":{"reason":"signed_out","providers":["Claude","ChatGPT"],"canFix":false,"custodian":"Dev Carbon","later":1}}""") as JsonObject
        assertEquals(Blocked("signed_out", listOf("Claude", "ChatGPT"), null, false, "Dev Carbon"), Stuck.read(ev["blocked"]))
        assertNull(Stuck.read(JsonNull))
        assertNull(Stuck.read(null))
        assertNull(Stuck.read(JsonPrimitive("yes")))
    }

    // ---------- when it shows ----------

    @Test fun onlyWhileSomethingIsUnanswered() {
        assertEquals(emptySet<String>(), over(listOf(said("a"), mine("b"))))
        assertNull(over(listOf(mine("a"), said("b"))))                       // all answered: nothing on opening the chat
        assertNull(over(emptyList()))
        assertNull(over(listOf(mine("a")), blocked = null))                   // it can think
    }

    @Test fun theFailedTurnsSinceGiveWayToTheLine() {
        assertEquals(setOf("c", "d"), over(listOf(said("a"), mine("b"), failed("c"), worked("w"), failed("d"))))
        // A turn that only worked is passed over, and is not one of the failed.
        assertEquals(emptySet<String>(), over(listOf(mine("b"), worked("w"))))
        // An answer after the failure: answered.
        assertNull(over(listOf(mine("b"), failed("c"), said("d"))))
        // "error": false, or empty, is no failure.
        assertEquals(emptySet<String>(), over(listOf(mine("b"), Entry(id = "c", role = "silicon", error = JsonPrimitive(false)), Entry(id = "d", role = "silicon", error = JsonNull))))
    }

    @Test fun aLiveTurnShowsTheWorkingIndicatorInstead() {
        assertNull(over(listOf(mine("b")), working = true))
        assertEquals(setOf("c"), over(listOf(mine("b"), failed("c"))))       // and when that turn fails, the line is back
    }

    @Test fun aMessageStillOnItsWayHoldsItBack() {
        assertNull(over(listOf(mine("a"), failed("c")), onTheWay = true))
        // One marked "Not delivered" is not on its way: the line stays for what did arrive.
        assertEquals(setOf("c"), over(listOf(mine("a"), failed("c")), onTheWay = false))
    }

    @Test fun aNewSessionOrSomeoneElsesWordsEndIt() {
        assertNull(over(listOf(mine("a"), Entry(id = "d", role = "divider", text = "New session"))))
        assertNull(over(listOf(mine("a"), Entry(id = "o", role = "other", text = "hm"))))
    }

    // ---------- the words ----------

    private val zone = ZoneId.of("Asia/Kolkata")
    private val now = Instant.parse("2026-12-12T10:00:00Z")                  // 3:30 PM there
    private fun words(b: Blocked) = Stuck.words(b, zone, now, Locale.US) { "%d:%02d %s".format(if (it.hour % 12 == 0) 12 else it.hour % 12, it.minute, if (it.hour < 12) "AM" else "PM") }

    @Test fun signedOut() {
        assertEquals("Can’t answer: Claude is signed out.", words(out))
        assertEquals("Sign in", Stuck.button(out))
        val guest = out.copy(canFix = false, custodian = "Dev Carbon")
        assertEquals("Can’t answer: Claude is signed out. Ask Dev Carbon to sign it in again.", words(guest))
        assertNull(Stuck.button(guest))
        assertEquals("Can’t answer: Claude is signed out.", words(out.copy(canFix = false)))
        assertEquals("Can’t answer: Claude and ChatGPT are signed out.", words(out.copy(providers = listOf("Claude", "ChatGPT"))))
        assertEquals("Can’t answer: Claude, ChatGPT and Gemini are signed out.", words(out.copy(providers = listOf("Claude", "ChatGPT", "Gemini"))))
        assertEquals("Can’t answer: its provider is signed out.", words(out.copy(providers = emptyList())))
    }

    @Test fun atItsLimit() {
        val limit = Blocked(reason = "limit", providers = listOf("Claude"), resets = "2026-12-12T13:10:00.000Z", canFix = true)
        assertEquals("Can’t answer: Claude has reached its limit. Back at 6:40 PM.", words(limit))
        assertEquals("Add an account", Stuck.button(limit))
        assertNull(Stuck.button(limit.copy(canFix = false)))
        assertEquals("Can’t answer: Claude has reached its limit. Back on Mon, Dec 14 at 1:32 AM.", words(limit.copy(resets = "2026-12-13T20:02:00.000Z")))
        assertEquals("Can’t answer: Claude has reached its limit.", words(limit.copy(resets = null)))
        assertEquals("Can’t answer: Claude has reached its limit.", words(limit.copy(resets = "soon")))
        assertEquals("Can’t answer: Claude and ChatGPT have reached their limits. Back at 6:40 PM.", words(limit.copy(providers = listOf("Claude", "ChatGPT"))))
        // A guest is told, with nothing to press and nobody to ask (a limit lifts by itself).
        assertEquals("Can’t answer: Claude has reached its limit. Back at 6:40 PM.", words(limit.copy(canFix = false, custodian = "Dev Carbon")))
    }
}
