package com.teamofsilicons.beetle.call

import com.teamofsilicons.beetle.data.Agreements
import com.teamofsilicons.beetle.data.bool
import com.teamofsilicons.beetle.data.str
import kotlinx.serialization.json.JsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** The notice before a call, and the word that silicons may see: only ever with a yes to today's. */
class CallNoticeTest {
    private class Kept(override val recordingConsent: Boolean = false) : Agreements {
        val yes = HashMap<String, Int>()
        override fun callNotice(account: String) = yes[account] ?: 0
        override fun agreed(account: String, notice: Int) { yes[account] = notice }
    }

    private var me: String? = "c:dev"

    /** Every request that hands back a grant: placed (with sound, with video), answered, moved here, joined again. */
    private fun all(n: CallNotice): List<JsonObject> = CallAsks("android-1", "Pixel 9", n).run { listOf(place("k", false), place("k", true), answer("inv_1"), answer(null), media(take = true), media()) }

    private fun never(n: CallNotice) = all(n).forEach { assertFalse(it.toString(), "silicon_video" in it) }
    private fun always(n: CallNotice) = all(n).forEach { assertTrue(it.toString(), it.bool("silicon_video")) }

    @Test fun `without a yes it is never said`() = never(CallNotice(Kept()) { me })

    @Test fun `a yes to the older notice is not one to this`() {
        val n = CallNotice(Kept(recordingConsent = true)) { me }
        assertTrue(n.before)
        assertFalse(n.agreed)
        never(n)
    }

    @Test fun `with today's yes it is always said`() {
        val n = CallNotice(Kept(recordingConsent = true)) { me }
        n.agree()
        always(n)
    }

    @Test fun `another account on the phone is asked itself`() {
        val kept = Kept()
        val n = CallNotice(kept) { me }
        n.agree()
        me = "c:ana"
        never(n)
        n.agree()
        always(n)
        // The first one's yes is still theirs.
        me = "c:dev"
        always(n)
        assertEquals(mapOf("c:dev" to CallNotice.NOW, "c:ana" to CallNotice.NOW), kept.yes)
    }

    @Test fun `with nobody signed in there is no yes, and none is kept`() {
        val kept = Kept()
        val n = CallNotice(kept) { me }
        for (nobody in listOf(null, "")) { me = nobody; n.agree(); never(n) }
        assertTrue(kept.yes.isEmpty())
    }

    @Test fun `a yes to another notice than today's doesn't count`() {
        val kept = Kept()
        kept.yes["c:dev"] = CallNotice.NOW - 1
        val n = CallNotice(kept) { me }
        never(n)
        assertTrue(n.before)
        me = "c:ana"
        assertFalse(n.before)
    }

    @Test fun `it is looked up at each request, not when the call began`() {
        val n = CallNotice(Kept()) { me }
        val asks = CallAsks("android-1", "Pixel 9", n)
        assertFalse(asks.media().bool("silicon_video"))
        n.agree()
        assertTrue(asks.media().bool("silicon_video"))
        me = null
        assertFalse(asks.media().bool("silicon_video"))
    }

    @Test fun `the rest of each request is as it was`() {
        val asks = CallAsks("android-1", "Pixel 9", CallNotice(Kept()) { me })
        assertEquals("""{"client":"android-1","name":"Pixel 9","key":"k"}""", asks.place("k", false).toString())
        assertEquals("""{"client":"android-1","name":"Pixel 9","key":"k","video":true}""", asks.place("k", true).toString())
        assertEquals("inv_1", asks.answer("inv_1").str("invitation"))
        assertTrue(asks.media(take = true).bool("take"))
        assertFalse("take" in asks.media())
    }

    @Test fun `the words are the same in every Beetle`() {
        assertEquals("Every call is recorded and written down, so you can look up later what was said. Everyone who was on it can do that too. Video isn’t recorded.", CallNotice.RECORDED)
        assertEquals("Silicon Ring keeps the recording, and Deepgram writes down what’s said. When a silicon is on the call, OpenAI hears it, and sees your camera or your screen while you share them.", CallNotice.HEARD)
        assertEquals("New since you agreed: silicons can now see your camera and your screen while you share them.", CallNotice.CHANGED)
    }
}
