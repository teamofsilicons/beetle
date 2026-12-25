package com.teamofsilicons.beetle.notify

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.withTimeoutOrNull
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** What this phone says of the carbon to Beetle, and when. */
@OptIn(ExperimentalCoroutinesApi::class)
class HereTest {
    private var now = 100_000L
    private fun pass(seconds: Long) { now += seconds * 1000 }
    private fun opened() = Presence { now }.apply { speaks(true); front(true) }

    @Test fun `opening the app is being here, with no wait since the last touch`() {
        val p = Presence { now }
        assertEquals(Said(here = false, idle = 100, speaks = true, front = false), p.speaks(true))
        assertEquals(Said(here = true, idle = 0, speaks = true, front = true), p.front(true))
        assertTrue(p.looking)
    }

    @Test fun `every half minute it says how long ago the last touch was`() {
        val p = opened()
        pass(30); assertEquals(30L, p.beat()?.idle)
        pass(5); p.touch()
        pass(25); assertEquals(25L, p.beat()?.idle)
    }

    @Test fun `touches in a row say nothing, the first after a while does at once`() {
        val p = opened()
        pass(4); assertNull(p.touch())
        pass(9); assertNull(p.touch())
        pass(10); assertEquals(Said(here = true, idle = 0, speaks = true, front = true), p.touch())
    }

    @Test fun `locking says at once that nobody is here, and unlocking that they are back`() {
        val p = opened()
        pass(12)
        assertEquals(Said(here = false, idle = 12, speaks = true, front = false), p.awake(false))
        // Android puts the app away a moment later: known already.
        assertNull(p.front(false))
        assertNull(p.beat())
        assertNull(p.touch())
        pass(600)
        assertNull(p.awake(true))
        assertEquals(Said(here = true, idle = 0, speaks = true, front = true), p.front(true))
    }

    @Test fun `a screen over the lock is not the app in front of them`() {
        val p = Presence { now }
        p.awake(false)
        p.front(true)
        assertFalse(p.looking)
        assertTrue(p.awake(true)!!.here)
    }

    @Test fun `another app in front says so once`() {
        val p = opened()
        pass(3)
        assertEquals(Said(here = false, idle = 3, speaks = true, front = false), p.front(false))
        assertNull(p.front(false))
    }

    @Test fun `a feed that opened anew hears it all again`() {
        val p = opened()
        pass(40)
        assertEquals(Said(here = true, idle = 40, speaks = true, front = true), p.opened())
        p.front(false)
        pass(5)
        assertEquals(Said(here = false, idle = 45, speaks = true, front = false), p.opened())
    }

    @Test fun `notifications turned off in Android are said`() {
        val p = opened()
        assertNull(p.speaks(true))
        assertEquals(false, p.speaks(false)?.speaks)
    }

    @Test fun `a chat left open at an empty desk is not looked at once the screen is off, and its idle time grows until then`() {
        val p = opened()
        pass(180)
        assertEquals(180L, p.beat()?.idle)          // Beetle takes two minutes without a touch for nobody there
        p.awake(false)
        assertFalse(p.looking)                      // no focus, and every read of the chat is a peek
    }

    private val gone = Said(here = false, idle = 0, speaks = true, front = false)

    @Test fun `a word that did not arrive is said again, also that nobody is here`() = runBlocking {
        val sent = Channel<Said>(Channel.UNLIMITED)
        var fails = 1
        lateinit var teller: Teller
        teller = Teller(this, 20, { sent.send(it); fails-- <= 0 }) { teller.say(gone.copy(idle = 30)) }
        val running = teller.start()
        teller.say(gone)
        withTimeout(5_000) {
            assertEquals(gone, sent.receive())
            teller.settled()                        // failed is an answer too: the chat on screen is told after it
            assertEquals(30L, sent.receive().idle)  // as it is by then
            teller.settled()
        }
        delay(80)
        assertTrue(sent.isEmpty)                    // arrived: not said a third time
        running.cancel()
    }

    @Test fun `the chat on screen waits until Beetle has heard who is there`() = runBlocking {
        val answer = CompletableDeferred<Boolean>()
        val teller = Teller(this, 60_000, { answer.await() }) { }
        val running = teller.start()
        teller.settled()                            // nothing on its way: nothing to wait for
        teller.say(gone.copy(here = true, front = true))
        assertNull(withTimeoutOrNull(60) { teller.settled() })
        answer.complete(true)
        withTimeout(5_000) { teller.settled() }
        running.cancel()
    }
}
