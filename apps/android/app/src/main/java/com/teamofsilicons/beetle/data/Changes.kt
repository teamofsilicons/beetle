package com.teamofsilicons.beetle.data

import android.util.Log
import android.widget.Toast
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.accounts.own
import com.teamofsilicons.beetle.net.Api
import com.teamofsilicons.beetle.net.ApiError
import com.teamofsilicons.beetle.notify.ReplyReceiver
import com.teamofsilicons.beetle.ui.chat.ReactAsk
import com.teamofsilicons.beetle.ui.chat.reacted
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.jsonObject
import java.time.Instant
import java.util.UUID

/**
 * Something the carbon changed that Beetle has not answered for yet: a message edited, deleted,
 * given an emoji or pinned ([message], with its [code] where Silicon DM names it), or a chat of the
 * list pinned, hidden or muted.
 */
@Serializable
data class Change(
    val id: String = UUID.randomUUID().toString().take(12),
    /** The chat. */
    val key: String,
    val kind: String,
    val message: String = "",
    val code: String? = null,
    /** An edit's words; the emoji given; for a chat's pin, the one whose place it takes. */
    val text: String? = null,
    val image: String? = null,
    /** Given, pinned, hidden, muted; false takes it back. */
    val on: Boolean = true,
    val at: String = Instant.now().toString(),
    /** There was no connection: it goes by itself once there is one. */
    val waiting: Boolean = false,
    /** Beetle said no, and why. */
    val failed: Boolean = false,
    val error: String? = null,
) {
    /** What it is about: a newer change about the same thing takes its place. */
    val about: String get() = when (kind) {
        REACT -> "$key $message $kind $text"
        // A pin moved to another's place counts from where the ones before it left it: each is sent.
        CHAT_PIN -> if (text != null) id else "$key $kind"
        else -> "$key $message $kind"
    }
    val ofMessage: Boolean get() = message.isNotEmpty()

    /** What is sent one after another: a chat's messages, and the list of chats. */
    val lane: String get() = if (ofMessage) key else "rail"

    companion object {
        const val EDIT = "edit"
        const val DELETE = "delete"
        const val REACT = "react"
        const val PIN = "pin"
        const val CHAT_PIN = "chat.pin"
        const val CHAT_HIDE = "chat.hide"
        const val CHAT_MUTE = "chat.mute"
    }
}

@Serializable
data class ChangeList(val items: List<Change> = emptyList())

/** What changes on their way do to what Beetle last said. No phone needed. */
object Pending {
    /** [c] added: in the place of an older one about the same thing; deleting a message ends whatever else was asked of it. */
    fun add(list: List<Change>, c: Change): List<Change> =
        list.filterNot {
            it.about == c.about || (c.kind == Change.DELETE && it.key == c.key && it.message == c.message) ||
                (c.kind == Change.CHAT_PIN && c.text == null && it.kind == Change.CHAT_PIN && it.key == c.key)
        } + c

    /** A thread as the carbon left it; what answered a message they deleted says it is gone. */
    fun thread(entries: List<Entry>, changes: List<Change>, me: Who? = null): List<Entry> {
        if (changes.isEmpty()) return entries
        val gone = changes.filter { it.kind == Change.DELETE && !it.failed }.mapTo(HashSet()) { it.message }
        return entries.mapNotNull { over(it, changes, me) }
            .map { e -> e.reply?.takeIf { it.id in gone && !it.gone }?.let { e.copy(reply = it.copy(text = "", gone = true)) } ?: e }
    }

    /** A message as the carbon left it, or null once they deleted it. An edit Beetle refused keeps its words, to be sent again. */
    fun over(e: Entry, changes: List<Change>, me: Who? = null): Entry? {
        var out = e
        for (c in changes) {
            if (c.message != e.id || (c.failed && c.kind != Change.EDIT)) continue
            out = when (c.kind) {
                Change.DELETE -> return null
                Change.EDIT -> out.copy(text = c.text.orEmpty(), edited = true)
                Change.REACT -> out.copy(reactions = reacted(out.reactions, ReactAsk(c.text.orEmpty(), remove = !c.on, image = c.image), me))
                Change.PIN -> out.copy(pinned = if (c.on) out.pinned ?: Pinned(at = c.at) else null)
                else -> out
            }
        }
        return out
    }

    /** The list of chats as the carbon left it. */
    fun over(rail: Repo.RailState, changes: List<Change>): Repo.RailState {
        var items = rail.items
        var hidden = rail.hidden
        for (c in changes) {
            if (c.failed) continue
            when (c.kind) {
                Change.CHAT_MUTE -> items = items.muted(c.key, c.on)
                Change.CHAT_PIN -> items = pinned(items, c.key, c.on, c.text)
                Change.CHAT_HIDE -> {
                    val item = (if (c.on) items else hidden).firstOrNull { it.key == c.key } ?: continue
                    if (c.on) { items = pinned(items, c.key, false).without(c.key); hidden = listOf(item.copy(pin = null)) + hidden.without(c.key) }
                    else { hidden = hidden.without(c.key); items = items.with(item) }
                }
            }
        }
        return if (items === rail.items && hidden === rail.hidden) rail else rail.copy(items = items, hidden = hidden)
    }

    /** A chat pinned after the others (or in [target]'s place), or no longer; the rest close up (server/rail.js pin). */
    fun pinned(items: List<RailItem>, key: String, on: Boolean, target: String? = null): List<RailItem> {
        val was = items.filter { it.pin != null }.sortedBy { it.pin }.map { it.key }
        if (target == null && on == (key in was)) return items
        val pins = was.filter { it != key }.toMutableList()
        if (on) { if (target != null && target in was) pins.add(was.indexOf(target), key) else pins.add(key) }
        return items.map { i -> i.copy(pin = pins.indexOf(i.key).takeIf { it >= 0 }?.plus(1)) }.inChatOrder()
    }

    /** What stands under a message whose change Beetle refused. */
    fun words(c: Change): String = when (c.kind) {
        Change.EDIT -> "Edit not saved"
        Change.DELETE -> "Not deleted"
        Change.REACT -> if (c.on) "Reaction not sent" else "Reaction not removed"
        else -> if (c.on) "Not pinned" else "Not unpinned"
    }

    /** Beetle was busy or out of reach: tried again. Anything else is an answer. */
    fun soft(e: ApiError): Boolean = e.offline || e.status >= 500 || e.status == 429 || e.status == 408 || e.status == 401
}

/**
 * The changes on their way, as [Outbox] is for messages: shown the moment they are made, kept on the
 * phone, sent one after another for each chat, and tried again by themselves when there was no
 * connection. Only an answer that says no is ever shown as a failure.
 */
object Changes {
    private val _all by own { MutableStateFlow<List<Change>>(emptyList()) }
    val all: StateFlow<List<Change>> get() = _all

    /** Beetle took a change; what the message is now, when it said. */
    data class Done(val change: Change, val entry: Entry? = null, val reactions: List<Reaction>? = null)
    val done by own { MutableSharedFlow<Done>(extraBufferCapacity = 64) }

    private val jobs by own { HashMap<String, Job>() }

    fun of(key: String): List<Change> = _all.value.filter { it.key == key }

    /** Reads what the phone kept (the app started, or someone signed in), and sends what is left of it. */
    fun resume() {
        _all.value = Beetle.drafts.changes()
        Beetle.repo.changed()
        _all.value.filter { !it.failed }.map { it.lane }.distinct().forEach(::start)
    }

    /** Made just now. False when the phone could not keep it (no space): nothing changed then. */
    fun add(c: Change): Boolean {
        // One made without a connection and then taken back, all before Beetle heard of it, is still sent: it knows best.
        if (!put(Pending.add(_all.value, c))) return false
        start(c.lane)
        Outbox.later(Beetle.app, fresh = true)   // the app closed before it went: it still goes
        return true
    }

    fun retry(id: String) {
        val c = _all.value.firstOrNull { it.id == id } ?: return
        put(_all.value.map { if (it.id == id) it.copy(failed = false, waiting = false, error = null) else it })
        start(c.lane)
    }

    /** The message is gone: nothing more is asked of it. */
    fun forget(key: String, message: String) {
        if (_all.value.any { it.key == key && it.message == message }) put(_all.value.filterNot { it.key == key && it.message == message })
    }

    /** The carbon lets it go: the message is as Beetle has it. */
    fun undo(id: String) { put(_all.value.filterNot { it.id == id }) }

    private fun put(list: List<Change>): Boolean {
        if (!Beetle.drafts.saveChanges(list)) return false
        _all.value = list
        Beetle.repo.changed()
        return true
    }

    private fun start(lane: String) {
        if (jobs[lane]?.isActive == true) return
        val job = Beetle.scope.launch(Dispatchers.Main.immediate) { try { run(lane) } finally { if (jobs[lane] === coroutineContext[Job]) jobs.remove(lane) } }
        if (job.isActive) jobs[lane] = job
    }

    private suspend fun run(lane: String) {
        val owner = Beetle.store.current ?: return
        var tries = 0
        while (owner == Beetle.store.current) {
            val c = _all.value.firstOrNull { it.lane == lane && !it.failed && !it.waiting } ?: return
            try {
                val got = send(c)
                if (owner != Beetle.store.current) return
                tries = 0
                // What it did is told first, then it leaves the queue: nothing blinks in between.
                if (c.ofMessage) done.emit(got) else Beetle.repo.took(c)
                put(_all.value.filterNot { it.id == c.id })
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (owner != Beetle.store.current) return
                val err = e as? ApiError
                if (err == null) Log.w("BeetleChanges", "Could not send a change", e)
                if (err != null && Pending.soft(err)) {
                    if (++tries < 4) { delay(1500L * tries); continue }
                    put(_all.value.map { if (it.lane == lane && !it.failed) it.copy(waiting = true) else it })
                    Outbox.later(Beetle.app)
                    return
                }
                tries = 0
                Log.i("BeetleChanges", "Beetle refused a ${c.kind}: ${err?.code}")
                val said = err?.saying ?: "That couldn’t be saved."
                if (c.ofMessage) put(_all.value.map { if (it.id == c.id) it.copy(failed = true, error = said) else it })
                else {
                    // A chat of the list is as Beetle has it again, and it says why.
                    put(_all.value.filterNot { it.id == c.id })
                    if (Beetle.foreground) Toast.makeText(Beetle.app, said, Toast.LENGTH_LONG).show()
                }
            }
        }
    }

    private suspend fun send(c: Change): Done {
        val api = Beetle.api
        val message = "${ReplyReceiver.pathOf(c.key)}/chat/messages/${Api.enc(c.code ?: c.message)}"
        val rail = "/api/rail/${Api.enc(c.key)}"
        return when (c.kind) {
            Change.EDIT -> Done(c, api.patch(message, json("text" to c.text)).let { runCatching { it.decode<Entry>() }.getOrNull() })
            Change.DELETE -> {
                // Gone already is what was asked.
                try { api.delete(message) } catch (e: ApiError) { if (e.status != 404 && e.status != 410) throw e }
                Done(c)
            }
            Change.REACT -> {
                val got = api.put("${ReplyReceiver.pathOf(c.key)}/chat/messages/${Api.enc(c.message)}/reaction", json("emoji" to c.text, "remove" to true.takeIf { !c.on }, "image" to c.image?.takeIf { c.on })).jsonObject
                Done(c, reactions = runCatching { got.arr("reactions")?.let { BeetleJson.decodeFromJsonElement(ListSerializer(Reaction.serializer()), it) }.orEmpty() }.getOrNull())
            }
            Change.PIN -> Done(c, (if (c.on) api.put("$message/pin", json()) else api.delete("$message/pin")).jsonObject.obj("entry")?.let { runCatching { it.decode<Entry>() }.getOrNull() })
            Change.CHAT_PIN -> { api.put("$rail/pin", json("pinned" to c.on, "target" to c.text)); Done(c) }
            Change.CHAT_HIDE -> { api.put("$rail/hidden", json("hidden" to c.on)); Done(c) }
            Change.CHAT_MUTE -> { api.put("$rail/mute", json("muted" to c.on)); Done(c) }
            else -> Done(c)
        }
    }

    /** Sends what waited for a connection. True when some of it still does. */
    suspend fun flush(): Boolean = withContext(Dispatchers.Main.immediate) {
        nudge().forEach { jobs[it]?.join() }
        _all.value.any { it.waiting }
    }

    /** There is a connection: whatever waited goes now. Answers the lanes with something on its way. */
    fun nudge(): List<String> {
        if (_all.value.any { it.waiting }) put(_all.value.map { if (it.waiting) it.copy(waiting = false) else it })
        return _all.value.filter { !it.failed }.map { it.lane }.distinct().onEach(::start)
    }

    fun cancel() {
        jobs.values.toList().forEach { it.cancel() }
        jobs.clear()
        _all.value = emptyList()
    }
}
