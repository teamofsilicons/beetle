package com.teamofsilicons.beetle.ui.chat

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.data.CallCard
import com.teamofsilicons.beetle.data.CallCards
import com.teamofsilicons.beetle.data.CallLog
import com.teamofsilicons.beetle.data.decode
import com.teamofsilicons.beetle.data.obj
import com.teamofsilicons.beetle.net.Api
import com.teamofsilicons.beetle.net.ApiError
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonObject

/**
 * The calls of one chat, as far back as its messages are held. The newest ones kept on this phone show at once;
 * Beetle is asked once the messages are there, and never waited for: Silicon Ring may be slow or away.
 * [reaches]: when the oldest message held was said ("": nothing of the chat comes before those held).
 */
class ChatCalls(private val key: String, private val base: String, private val scope: CoroutineScope, private val reaches: () -> String?) {
    /** Oldest first. */
    var list by mutableStateOf<List<CallCard>>(emptyList())
        private set
    /** Beetle said which there are from this time on ("": all of them). Null: not asked yet. */
    private var have: String? = null
    private var asking: Job? = null
    /** The messages were read afresh: what is asked for now may be old. */
    private var turn = 0
    /** What the feed said while Beetle was asked: newer than its answer. */
    private val heard = ArrayList<CallCard>()
    private val seat = Beetle.seat
    private val owner = seat.store.current?.viewScope

    // (One that went on when it was last heard of is over by now, or Beetle says so itself.)
    init { seat.kept.read("calls:$key", CallCards.serializer())?.let { k -> list = k.calls.filter { it.over } } }

    /** The ones to show among the messages held. */
    val shown: List<CallCard> get() = if (list.isEmpty()) list else reaches()?.let { from -> list.filter { it.at >= from } }.orEmpty()

    /** The messages were read again, from their end: a call may have gone unheard meanwhile. */
    fun again() { turn++; have = null; ask() }

    /** An earlier page of them is there: so are the calls of its time. */
    fun reach() { if (turn > 0) ask() }

    /** `call.log` of the feed: one was placed, goes on with others, or is over. */
    fun told(ev: JsonObject) {
        val c = runCatching { ev.obj("call")?.decode<CallCard>() }.getOrNull() ?: return
        if (asking?.isActive == true) heard.add(c)
        show(CallLog.with(listOf(c), list))
    }

    private fun show(now: List<CallCard>) {
        if (now == list) return
        list = now
        if (owner == seat.store.current?.viewScope) seat.kept.write("calls:$key", CallCards.serializer(), CallCards(now.filter { it.over }.takeLast(KEEP)))
    }

    private fun ask() { if (asking?.isActive != true) asking = scope.launch { read() } }

    private suspend fun read() {
        // What this Beetle can do may still be on its way when a chat is the first thing opened.
        seat.repo.features.first { it.callLog }
        var wait = 0L
        while (true) {
            val from = reaches() ?: return
            val until = have
            if (until != null && from >= until) return
            val asked = turn
            heard.clear()
            try {
                val got = seat.api.get("$base/calls?since=${Api.enc(from)}" + until?.let { "&until=${Api.enc(it)}" }.orEmpty()).decode<CallCards>().calls
                show(CallLog.with(CallLog.with(heard, got), from, until, list))
                if (asked == turn) have = from
                wait = 0
            } catch (e: ApiError) {
                // Not theirs to read, or a Beetle without it: no later try would say otherwise.
                if (e.status in 400..499 && e.status != 429) return
                wait = (wait * 2).coerceIn(4_000, 60_000)
                delay(wait)
            }
        }
    }

    private companion object { const val KEEP = 60 }
}
