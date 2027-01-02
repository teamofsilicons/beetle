package com.teamofsilicons.beetle.accounts

import android.app.Application
import android.os.Bundle
import android.os.Looper
import com.google.firebase.messaging.RemoteMessage
import com.sun.net.httpserver.HttpExchange
import com.sun.net.httpserver.HttpServer
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.data.Account
import com.teamofsilicons.beetle.data.Me
import com.teamofsilicons.beetle.data.SignIn
import com.teamofsilicons.beetle.net.Api
import com.teamofsilicons.beetle.push.PushService
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.net.InetSocketAddress
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicInteger
import kotlin.concurrent.thread

/** A call for an account this phone doesn't know by that id yet: it waits until the phone does, and isn't thrown away. */
@RunWith(RobolectricTestRunner::class)
@Config(application = Application::class, sdk = [35])
class UnknownYetTest {
    private lateinit var beetle: HttpServer
    private val asked = AtomicInteger()
    /** What the one stream says as soon as it is open. */
    @Volatile private var says = ""
    /** So many times Beetle doesn't answer before it does. */
    @Volatile private var away = 0
    private val at get() = "http://127.0.0.1:${beetle.address.port}"

    private fun HttpExchange.give(code: Int, body: String) { responseHeaders.add("Content-Type", "application/json"); body.toByteArray().let { sendResponseHeaders(code, it.size.toLong()); responseBody.write(it) }; close() }

    @Before fun start() {
        beetle = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
            executor = Executors.newCachedThreadPool { Thread(it).apply { isDaemon = true } }
            createContext("/") { it.give(404, """{"error":"not here","code":"not_found"}""") }
            createContext("/api/device/accounts") { x ->
                // Long enough that what came is there well before the list.
                Thread.sleep(300)
                if (asked.incrementAndGet() <= away) x.give(502, """{"error":"away"}""")
                else x.give(200, """{"accounts":[{"account":{"id":"c:dev","uuid":"u-1","display_name":"Dev"}},{"account":{"id":"c:devon.acme","uuid":"u-2","display_name":"Dev"}}]}""")
            }
            createContext("/api/feed") { x ->
                x.responseHeaders.add("Content-Type", "text/event-stream")
                x.sendResponseHeaders(200, 0)
                x.responseBody.write(says.toByteArray()); x.responseBody.flush()
                runCatching { Thread.sleep(20_000) }; x.close()
            }
            start()
        }
        Api.at = at
    }
    @After fun stop() { Beetle.accounts.all.value.forEach { s -> s.inside { s.repo.stopFeed() } }; beetle.stop(0); Api.at = com.teamofsilicons.beetle.BuildConfig.BASE_URL }

    /** Two accounts; the second one's handle was changed while the app was closed, which the phone hasn't heard. */
    private fun two(): Seat {
        Fresh.start().let { all ->
            all.add(SignIn(at, "sid-1", "c:dev")).let { all.use(it); it.kept.write("me", Me.serializer(), Me(account = Account(id = "c:dev", uuid = "u-1"))) }
            all.add(SignIn(at, "sid-2", "c:dev.acme")).kept.write("me", Me.serializer(), Me(account = Account(id = "c:dev.acme", uuid = "u-2")))
            // (It is written beside everything else.)
            until { all.all.value.all { it.kept.read("me", Me.serializer()) != null } }
        }
        // And the app starts again.
        return Fresh.start().of("c:dev.acme")!!
    }
    private fun call(ring: String) = """{"ringid":"$ring","from":{"id":"s:atlas","name":"Atlas"}}"""
    private fun push(ring: String, whose: String) = RemoteMessage(Bundle().apply { putString("type", "call"); putString("for", whose); putString("ringing", call(ring)) })
    private fun until(so: () -> Boolean) { val end = System.currentTimeMillis() + 15_000; while (!so()) { assertTrue("it never came", System.currentTimeMillis() < end); shadowOf(Looper.getMainLooper()).idle(); Thread.sleep(10) } }
    private fun rings() = Beetle.calls.ringing.value.map { it.ringid to it.account }
    /** As Firebase hands it over: on a thread of its own. */
    private fun comes(m: RemoteMessage) { val t = thread { PushService().onMessageReceived(m) }; until { !t.isAlive } }

    @Test fun `a push that comes before the list is shown in its account`() {
        val work = two()
        comes(push("r-1", "c:devon.acme"))
        assertEquals(listOf("r-1" to "c:devon.acme"), rings())
        assertEquals("c:devon.acme", work.id)
    }

    @Test fun `also when Beetle doesn't answer the first time`() {
        two(); away = asked.get() + 1
        comes(push("r-1", "c:devon.acme"))
        assertEquals(listOf("r-1" to "c:devon.acme"), rings())
    }

    @Test fun `what the stream says before the list waits, and in its order`() {
        says = listOf("r-1", "r-2").joinToString("") { """data: {"type":"call.ring","for":"c:devon.acme","call":${call(it)}}""" + "\n\n" } +
            """data: {"type":"call.gone","for":"c:devon.acme","ringid":"r-1"}""" + "\n\n"
        two()
        Beetle.accounts.now.value.let { s -> s.inside { s.repo.startFeed() } }
        until { rings().map { it.first } == listOf("r-2") }
        assertEquals("c:devon.acme", rings().single().second)
    }

    @Test fun `one for somebody who is really not here is dropped, and asks Beetle no more than it must`() {
        two()
        comes(push("r-1", "c:someone"))
        assertTrue(rings().isEmpty())
        val n = asked.get()
        comes(push("r-2", "c:someone"))
        assertTrue(rings().isEmpty())
        assertEquals(n, asked.get())
    }
}
