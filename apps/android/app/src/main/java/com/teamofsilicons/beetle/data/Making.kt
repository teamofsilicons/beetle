package com.teamofsilicons.beetle.data

import com.teamofsilicons.beetle.net.ApiError
import kotlinx.coroutines.delay
import kotlinx.serialization.json.JsonObject
import java.net.URLEncoder

/**
 * The two long requests that make a silicon: its account and files, then its deploy. Each can take minutes, and Beetle
 * goes on with them when the line drops or an app stops waiting. So the app waits as long as they take, and when no
 * answer comes it looks at what there is by then and asks again, which joins what runs (server/making.js): never one
 * from the start. Apple's Making.swift, Windows' Making.cs and web/making.js do the same.
 */
class Making(
    /** One request: method, path, body, and whether it may take minutes. */
    private val ask: suspend (String, String, JsonObject?, Boolean) -> JsonObject,
    private val said: (String) -> Unit = {},
    private val wait: suspend (Double) -> Unit = { delay((it * 1000).toLong()) },
    private val now: () -> Double = { System.nanoTime() / 1e9 },
) {
    /** What was asked for and never answered: it may be done all the same. */
    private val open = mutableSetOf<String>()

    /** The silicon, once its account is there. */
    suspend fun account(handle: String, form: JsonObject): JsonObject = until("make $handle", {
        try {
            ask("GET", at(handle), null, false).takeIf { it.str("stage") == "setup" && it.str("role") == "custodian" }
        } catch (e: ApiError) { if (e.status == 404) null else throw e }
    }) { ask("POST", "/api/silicons", form, true) }

    /** The answer of its deploy. [was] is when it was deployed before, if it ever was. */
    suspend fun deploy(handle: String, was: String?): JsonObject = until("deploy $handle", {
        ask("GET", at(handle), null, false).takeIf { it.str("stage") == "deployed" && it.str("deployedAt") != was }?.let { json("ok" to true, "silicon" to it) }
    }) { ask("POST", "${at(handle)}/deploy", json(), true) }

    private fun at(handle: String) = "/api/silicons/${URLEncoder.encode(handle, "UTF-8")}"

    private suspend fun until(what: String, look: suspend () -> JsonObject?, go: suspend () -> JsonObject): JsonObject {
        val began = now()
        var silent: Double? = null                               // since when nothing answers
        while (true) {
            try {
                if (what in open) {
                    val there = look()
                    silent = null
                    said("")
                    if (there != null) { open -= what; return there }
                }
                val answer = go()
                open -= what
                said("")
                return answer
            } catch (e: ApiError) {
                if (!noAnswer(e) && e.code != "busy") throw e
                open += what
                val t = now()
                if (e.code == "busy") { silent = null; said("") } else { silent = silent ?: t; said(TRYING) }
                if (silent != null && t - silent >= ALONE) { said(""); throw ApiError(0, "lost", "Can’t reach Beetle right now.", "Check your connection, then try again. It goes on from where it stopped.") }
                if (t - began >= MOST) throw ApiError(0, "slow", "This is taking longer than usual.", "Try again in a while. It goes on from where it stopped.")
            }
            wait(EVERY)
        }
    }

    companion object {
        /** Said beside the step while Beetle can't be reached. */
        const val TRYING = "No connection. Trying again…"
        /** How long until it looks again, how long it goes on with no answer at all, and how long it waits altogether. */
        const val EVERY = 2.5
        const val ALONE = 60.0
        const val MOST = 15 * 60.0

        /** Nothing was refused, no answer came: asked again, it goes on from where it stopped. */
        fun unfinished(e: ApiError) = e.code == "lost" || e.code == "slow"

        /** The line dropped, or something between here and Beetle gave up waiting for it (its own answers have words). */
        private fun noAnswer(e: ApiError) = e.offline || e.status >= 502 && e.code == "http_${e.status}"
    }
}
