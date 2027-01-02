package com.teamofsilicons.beetle.data

import com.teamofsilicons.beetle.net.ApiError
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.JsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

/** Waiting for a silicon to be made, however long it takes and whatever the line does. */
class MakingTest {
    private fun lost() = ApiError(0, "offline", "Can’t reach Beetle right now.", "Check your connection.")

    /** A Beetle whose work goes on whoever waits for it, on a clock of its own. Its line can be cut, and it can take as long as a sleeping Home does. */
    private inner class SlowBeetle(var makes: Double = 60.0, var deploys: Double = 90.0, val older: Boolean = false, val proxy: Double = Double.MAX_VALUE, var gone: ClosedRange<Double>? = null) {
        var clock = 0.0
        var made = 0
        var deployed = 0
        val heard = mutableListOf<String>()
        private var making: Double? = null                       // when each is done
        private var deploying: Double? = null

        private fun answer(done: Double, slow: Boolean) {
            val most = if (slow) 900.0 else 45.0
            val limit = clock + minOf(most, proxy)
            gone?.let { if (it.start <= done && clock <= it.endInclusive) { clock = maxOf(clock, it.start); throw lost() } }
            if (done > limit) { clock = limit; throw if (proxy < most) ApiError(504, "http_504", "Beetle answered 504.") else lost() }
            clock = maxOf(clock, done)
        }

        fun ask(method: String, path: String, slow: Boolean): JsonObject {
            heard += "$method $path"
            val busy = ApiError(409, "busy", "It is already being deployed.")
            if (method == "GET") {
                answer(clock, slow)
                return if (making?.let { clock >= it } == true) silicon() else throw ApiError(404, "not_found", "No silicon.")
            }
            if (gone?.contains(clock) == true) throw lost()
            if (path == "/api/silicons") {
                making?.let { if (older) { answer(clock, slow); throw if (clock < it) busy else ApiError(409, "exists", "si:scout already exists here.") } }
                val done = making ?: (clock + makes).also { making = it; made++ }
                answer(done, slow)
                return silicon()
            }
            deploying?.let { if (older && clock < it) { answer(clock, slow); throw busy } }
            val done = deploying?.takeIf { clock < it } ?: (clock + deploys).also { deploying = it; deployed++ }
            answer(done, slow)
            return json("ok" to true, "silicon" to silicon())
        }

        private fun silicon(): JsonObject {
            val up = deploying?.let { clock >= it } == true
            return json("handle" to "scout", "role" to "custodian", "stage" to if (up) "deployed" else "setup", "deployedAt" to if (up) "then" else null)
        }

        fun app(said: (String) -> Unit = {}) = Making({ method, path, _, slow -> ask(method, path, slow) }, said, { clock += it }, { clock })
    }

    private val form = json("handle" to "scout")

    /** What people met: a Home that had been asleep took longer than the app waited for an ordinary answer. */
    @Test fun anAccountThatTakesLongerThanAnOrdinaryAnswerIsWaitedFor() = runBlocking {
        val b = SlowBeetle(makes = 70.0)
        val m = b.app()
        assertEquals("setup", m.account("scout", form).str("stage"))
        assertTrue(m.deploy("scout", null).bool("ok"))
        assertEquals(listOf("POST /api/silicons", "POST /api/silicons/scout/deploy"), b.heard)
    }

    @Test fun aLineThatDropsIsPickedUpAgain() = runBlocking {
        for (older in listOf(false, true)) {
            val b = SlowBeetle(older = older, gone = 10.0..22.0)
            val words = mutableListOf<String>()
            val m = b.app { words += it }
            m.account("scout", form)
            assertEquals(Making.TRYING, words.first())
            assertEquals("", words.last())
            b.gone = (b.clock + 6)..(b.clock + 25)
            assertEquals("deployed", m.deploy("scout", null).obj("silicon")?.str("stage"))
            assertEquals(1 to 1, b.made to b.deployed)
        }
    }

    @Test fun aProxyThatStopsWaitingIsNoFailure() = runBlocking {
        val b = SlowBeetle(older = true, proxy = 30.0)
        val m = b.app()
        m.account("scout", form)
        m.deploy("scout", null)
        assertEquals(1 to 1, b.made to b.deployed)
    }

    @Test fun givingUpSaysSoAndTryingAgainGoesOnFromThere() = runBlocking {
        val b = SlowBeetle(older = true, gone = 10.0..200.0)
        val words = mutableListOf<String>()
        val m = b.app { words += it }
        try { m.account("scout", form); fail("It was never reached.") } catch (e: ApiError) {
            assertTrue(Making.unfinished(e))
            assertEquals("Can’t reach Beetle right now. Check your connection, then try again. It goes on from where it stopped.", e.saying)
            assertTrue(b.clock < 90)
            assertEquals("", words.last())
        }
        b.clock = 300.0
        assertEquals("scout", m.account("scout", form).str("handle"))
        assertEquals(1, b.made)
    }

    /** What Beetle refuses is said at once, and asked again only by who reads it. */
    @Test fun aRefusalIsNotAskedAgain() = runBlocking {
        var asked = 0
        val m = Making({ _, _, _, _ -> asked++; throw ApiError(502, "accounts_unreachable", "Silicon Accounts can’t be reached.") }, wait = {})
        try { m.account("scout", form); fail("It was refused.") } catch (e: ApiError) { assertFalse(Making.unfinished(e)) }
        assertEquals(1, asked)
    }

    /** One deployed before is done only once it was deployed again. */
    @Test fun anEarlierDeployIsNotTakenForThisOne() = runBlocking {
        var clock = 0.0
        var asked = 0
        val m = Making({ method, _, _, _ ->
            if (method == "GET") json("stage" to "deployed", "deployedAt" to if (clock < 20) "before" else "now")
            else throw if (++asked == 1) lost() else ApiError(409, "busy", "It is already being deployed.")
        }, wait = { clock += it }, now = { clock })
        assertEquals("now", m.deploy("scout", "before").obj("silicon")?.str("deployedAt"))
        assertTrue(clock >= 20)
    }
}
