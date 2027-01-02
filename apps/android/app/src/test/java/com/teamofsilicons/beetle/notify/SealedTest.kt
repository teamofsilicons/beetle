package com.teamofsilicons.beetle.notify

import com.teamofsilicons.beetle.data.RailItem
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The words in a push, as the server locks them (server/sealed.js) and this phone opens them. */
class SealedTest {
    /** Made by the server's own code, for c:dev, in the group c:g:club, from [AT] on: both ends have to agree on it. */
    private val words = "R0GleRKXFu4Ra75iJaZa99F58zlKgb00FptK+U64jMTxYs+JCTdwOep8WqAGqdi5AjTtj9lybLtGdF+fXT8urOdYv7UTSMGsyVNpfnMKd8dIcVMFDv2jW/VHD2pHjzsupiT4kkTwpZv3ieJ7sni+qo+IKVRywgz1MOSbCoGtt//pkf5NxO99JIxFnmyj3h4QsV/gOqogMshzAN3Ye609ZslM1mHfHqAfyO54BF3Ypi1vAlg/XEjJqNsRrub2Mz/vxNQtO3hEwkVNg2/t0tz/fL89yaybY1bQr1EZb8ZG64f92j+8lNNGdEiCOTBWOU5MvkbyOuXGP2J1YjfH2122ikYgss6Ev+0NDaXy2Q+pGzLy75kd9/E2st5pZkNNrBNHPulNvmzYynho1OX9JyRITvEVNdPVRYxqFYf3MrCdchsBSovbXuekSEHHyE/hyZXqBJvOy4fsMbLCfB+BP/vDx7ZNiZn/q1ChD20+bNIGexkmXImf1EE8jihGKmXQG5QHBGmTuJm5W793JJuldeKIlU3dFIJsa6G2Pdc8avYricUMY5NEiUU1nRE9R//iaB8nHBparL9foOPDqdySYOj/zVh1Td1tgNzVzeOMd8B33tTmsb5JPmlRoRNN9MwU5gQAuhWuZTxxVVIT1M5tkxv4yR/BxqduG/4vn39mgHWiYhYO"
    private val key = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8"

    private fun open(words: String? = this.words, key: String? = this.key, owner: String = "c:dev", chat: String = "c:g:club", at: String? = AT.toString()) = Sealed.open(words, key, owner, chat, at)

    @Test fun `what Beetle sealed is read here, and becomes the notification without asking anyone`() {
        val said = open()!!
        assertTrue(said.whole)
        val got = Arrivals.read("c:g:club", AT, said.entries, null, said.chat, emptyList()) as Arrival.Tell
        assertEquals("Club", got.title)
        assertTrue(got.group)
        assertEquals(listOf("Ana" to "Lunch? now 🪲", "Scout" to "Voice note: On my way"), got.lines.map { it.from?.label to it.text })
        assertEquals(listOf(AT, AT + 5_000), got.lines.map { it.at })
    }

    @Test fun `whoever wrote has the face this phone knows them by`() {
        val ana = RailItem(key = "c:x", kind = "carbon", id = "c:ana", title = "Ana Li", uuid = "u-1", pfp = "https://x.test/ana.png")
        val got = Arrivals.read("c:g:club", AT, open()!!.entries, null, open()!!.chat, listOf(ana)) as Arrival.Tell
        assertEquals("https://x.test/ana.png", got.lines.first().from?.photo)
    }

    @Test fun `a muted chat stays quiet, whatever a push says`() {
        assertEquals(Arrival.Quiet, Arrivals.read("c:g:club", AT, open()!!.entries, null, open()!!.chat!!.copy(muted = true), emptyList()))
    }

    @Test fun `another key, another carbon, another chat or another moment opens nothing`() {
        assertNull(open(key = Sealed.key()))
        assertNull(open(owner = "c:ana"))
        assertNull(open(chat = "c:g:other"))
        assertNull(open(at = null))
        assertNull(open(words = words.reversed()))
        assertNull(open(words = "no"))
        assertNull(open(words = null))
        assertNull(open(key = null))
    }

    @Test fun `a key is as the server takes it, and never the same twice`() {
        assertTrue(Regex("[A-Za-z0-9_-]{43}").matches(Sealed.key()))
        assertNotEquals(Sealed.key(), Sealed.key())
    }

    private companion object { const val AT = 1_796_724_000_000 }
}
