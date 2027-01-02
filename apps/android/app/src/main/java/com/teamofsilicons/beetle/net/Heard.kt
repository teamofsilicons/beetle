package com.teamofsilicons.beetle.net

import okhttp3.Call
import okhttp3.ConnectionPool
import okhttp3.Interceptor
import okhttp3.Response
import java.util.concurrent.ConcurrentHashMap

/**
 * When Beetle was last heard from, and so whether the connections kept open to it are still any good. While a phone
 * sleeps its network lets go of them without a word: what is sent on one afterwards gets no answer, and no error. With
 * HTTP/2 every try goes out on that same connection, also after one was given up on, so none of them ever arrives.
 * After [OLD] without a word, everything kept goes before anything is asked, and the feed opens anew.
 */
class Heard(private val kept: ConnectionPool, private val clock: () -> Long) : Interceptor {
    private val streams: MutableSet<Call> = ConcurrentHashMap.newKeySet()
    @Volatile private var at = clock()

    /** Something came from Beetle. */
    fun heard() { at = clock() }

    /** A stream that is open: Beetle says something on it every 25 s. */
    fun open(stream: Call) { streams.add(stream) }
    fun closed(stream: Call) { streams.remove(stream) }

    /** What is kept from before a long silence goes. True when it did. */
    fun renew(): Boolean {
        val gone = synchronized(this) {
            if (clock() - at < OLD) return false
            // Whatever opens from here on is new.
            at = clock()
            streams.toList()
        }
        gone.forEach { it.cancel() }
        kept.evictAll()
        return true
    }

    override fun intercept(chain: Interceptor.Chain): Response {
        renew()
        return chain.proceed(chain.request())
    }

    companion object { const val OLD = 60_000L }
}
