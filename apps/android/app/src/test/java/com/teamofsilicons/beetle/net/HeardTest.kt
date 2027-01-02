package com.teamofsilicons.beetle.net

import okhttp3.ConnectionPool
import okhttp3.OkHttpClient
import okhttp3.Request
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import kotlin.concurrent.thread

/** A phone that slept: the connections it had are dead, and nothing says so. */
class HeardTest {
    /** Answers every request, until the phone [sleeps]: on the connections open by then nothing is answered any more. */
    private class Far : AutoCloseable {
        private val server = ServerSocket(0)
        private val opened = AtomicInteger()
        @Volatile private var dead = 0
        val connections get() = opened.get()
        val url = "http://127.0.0.1:${server.localPort}/"

        init { thread(isDaemon = true) { while (!server.isClosed) { val s = runCatching { server.accept() }.getOrNull() ?: break; val n = opened.incrementAndGet(); thread(isDaemon = true) { answer(s, n) } } } }

        private fun answer(s: Socket, n: Int) = runCatching {
            val lines = s.getInputStream().bufferedReader()
            while (true) {
                while (true) if ((lines.readLine() ?: return@runCatching).isEmpty()) break
                if (n > dead) s.getOutputStream().apply { write("HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nok".toByteArray()); flush() }
            }
        }

        fun sleeps() { dead = opened.get() }
        override fun close() = server.close()
    }

    private val far = Far()
    private var now = 1_000_000L
    private val kept = ConnectionPool()
    private val heard = Heard(kept) { now }
    private fun client(renews: Boolean) = OkHttpClient.Builder().connectionPool(kept).readTimeout(400, TimeUnit.MILLISECONDS).retryOnConnectionFailure(false)
        .apply { if (renews) addInterceptor(heard) }.addNetworkInterceptor { c -> c.proceed(c.request()).also { heard.heard() } }.build()
    private fun OkHttpClient.asks(): String? = runCatching { newCall(Request.Builder().url(far.url).build()).execute().use { it.body?.string() } }.getOrNull()

    @After fun done() = far.close()

    @Test fun `what was kept from before the phone slept gives no answer, so it is not asked`() {
        val as_it_was = client(renews = false)
        assertEquals("ok", as_it_was.asks())
        far.sleeps(); now += 3_600_000
        assertEquals("the connection is dead, and the try is lost on it", null, as_it_was.asks())

        val app = client(renews = true)
        assertEquals("ok", app.asks())
        far.sleeps(); now += 3_600_000
        assertEquals("the first thing asked after an hour is answered", "ok", app.asks())
    }

    @Test fun `while Beetle is heard from, its connection is used again`() {
        val app = client(renews = true)
        repeat(5) { assertEquals("ok", app.asks()); now += Heard.OLD / 2 }
        assertEquals(1, far.connections)
    }

    @Test fun `a stream nothing was heard on is let go of, and only once`() {
        val c = client(renews = false)
        val stream = c.newCall(Request.Builder().url(far.url).build())
        heard.open(stream)
        now += Heard.OLD - 1
        assertFalse(heard.renew())
        assertFalse(stream.isCanceled())
        now += 1
        assertTrue(heard.renew())
        assertTrue(stream.isCanceled())
        assertFalse("what opened since is new", heard.renew())
    }
}
