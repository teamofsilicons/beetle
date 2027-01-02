package com.teamofsilicons.beetle.ui.chat

import androidx.compose.runtime.mutableStateMapOf
import android.content.Context
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.provider.OpenableColumns
import android.webkit.MimeTypeMap
import androidx.compose.runtime.getValue
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.TextFieldValue
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.accounts.SeatModel
import com.teamofsilicons.beetle.data.turnElsewhere
import com.teamofsilicons.beetle.data.Attachment
import com.teamofsilicons.beetle.data.BeetleJson
import com.teamofsilicons.beetle.data.Change
import com.teamofsilicons.beetle.data.Changes
import com.teamofsilicons.beetle.data.ChatInfo
import com.teamofsilicons.beetle.data.Draft
import com.teamofsilicons.beetle.data.DraftState
import com.teamofsilicons.beetle.data.DraftSync
import com.teamofsilicons.beetle.data.Entry
import com.teamofsilicons.beetle.data.Gif
import com.teamofsilicons.beetle.data.History
import com.teamofsilicons.beetle.data.Live
import com.teamofsilicons.beetle.data.LocalError
import com.teamofsilicons.beetle.data.Locals
import com.teamofsilicons.beetle.data.Outbox
import com.teamofsilicons.beetle.data.Outgoing
import com.teamofsilicons.beetle.data.Pending
import com.teamofsilicons.beetle.data.People
import com.teamofsilicons.beetle.data.PeopleFound
import com.teamofsilicons.beetle.data.Reaction
import com.teamofsilicons.beetle.data.Reply
import com.teamofsilicons.beetle.data.SiliconSpec
import com.teamofsilicons.beetle.data.Step
import com.teamofsilicons.beetle.data.Who
import com.teamofsilicons.beetle.data.arr
import com.teamofsilicons.beetle.data.decode
import com.teamofsilicons.beetle.data.encode
import com.teamofsilicons.beetle.data.json
import com.teamofsilicons.beetle.data.matching
import com.teamofsilicons.beetle.data.obj
import com.teamofsilicons.beetle.data.requestIn
import com.teamofsilicons.beetle.data.str
import com.teamofsilicons.beetle.data.type
import com.teamofsilicons.beetle.feel.Feel
import com.teamofsilicons.beetle.live.Working
import com.teamofsilicons.beetle.net.Api
import com.teamofsilicons.beetle.net.ApiError
import com.teamofsilicons.beetle.ui.EmojiSet
import com.teamofsilicons.beetle.ui.Emojis
import com.teamofsilicons.beetle.ui.Ph
import kotlinx.coroutines.Job
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.Dispatchers
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import java.time.Instant
import java.util.UUID

/** A "/" command of the composer, as the web's (web/tab/tab.js COMMANDS). */
data class Command(val name: String, val icon: String, val hint: String, val words: Boolean = false)

/** What the list above the composer offers: a command, someone to mention, an emoji ([image]: one of the carbon's own). */
data class Suggestion(
    val kind: String, val id: String, val title: String, val detail: String = "", val icon: String? = null, val who: Who? = null,
    val emoji: String? = null, val image: String? = null,
)

/**
 * One chat on screen: a silicon's (`s:<handle>`) or any Silicon DM chat (`c:<conversation>`). It reads
 * the thread, follows its stream (server/routes-chat.js), and sends what the carbon writes with a
 * nonce, so a send tried again arrives once. What is typed and what is not sent yet is kept on the
 * phone as it changes ([com.teamofsilicons.beetle.data.Drafts]).
 */
class ChatModel(val key: String) : SeatModel() {
    private val repo = seat.repo
    private val api = seat.api
    private val drafts = seat.drafts
    private val owner = seat.store.current?.viewScope
    /** Still signed in as when the chat was opened. */
    private val mine: Boolean get() = owner != null && seat.store.current?.viewScope == owner
    var otherDraft by mutableStateOf<Draft?>(null)
        private set

    val silicon = key.startsWith("s:")
    val handle: String? = if (silicon) key.removePrefix("s:") else null
    private val cidOfKey: String? = if (!silicon) key.removePrefix("c:") else null
    val base = if (silicon) "/api/silicons/${Api.enc(handle!!)}" else "/api/chats/${Api.enc(cidOfKey!!)}"

    /** What a silicon made of this chat: buttons, panels and colours of its own (custom/Custom.kt). */
    val custom = com.teamofsilicons.beetle.custom.ChatCustom(base, api, scope, ::called) { com.teamofsilicons.beetle.ui.Told.say(it) }

    var item by mutableStateOf(repo.item(key))
    var spec by mutableStateOf<SiliconSpec?>(null)
    var info by mutableStateOf<ChatInfo?>(null)
    /** The thread as Beetle last said it. */
    private val truth = mutableStateListOf<Entry>()
    /** What the carbon changed in it that Beetle has not answered for yet, or refused (data/Changes.kt). */
    var changes by mutableStateOf(Changes.of(key))
        private set
    /** The thread as they left it, which the screen draws: an edit, an emoji or a pin is there the moment it is made. */
    val entries: List<Entry> by derivedStateOf { Pending.thread(truth.toList(), changes, repo.me.value?.account?.let { Who(id = it.id, name = it.name, uuid = it.uuid, me = true) }) }
    val outbox = mutableStateListOf<Outgoing>()
    var live by mutableStateOf<Live?>(null)
    var state by mutableStateOf(item?.state)
    var typing by mutableStateOf<Map<String, String>>(emptyMap())
    var loading by mutableStateOf(true)
    /** Where the page before the oldest message held is asked for; null at the chat's start (ui/chat/Paging.kt). */
    var older by mutableStateOf<String?>(null)
        private set
    var olderLoading by mutableStateOf(false)
        private set
    /** How many reads of an earlier page have failed in a row: the next one waits a little longer. */
    var olderTries by mutableStateOf(0)
        private set
    private var olderPages = 0
    /** The calls of this chat, among the messages held (ui/chat/ChatCalls.kt). */
    val calls = ChatCalls(key, base, scope) { if (older == null) "" else truth.firstOrNull()?.at }
    private var startAgain = false
    /** Counts the carbon's own sends: the thread goes to its end for each. */
    var sent by mutableStateOf(0)
        private set
    /** The chat was taken out of the list (here or on another device): the screen closes. */
    var gone by mutableStateOf(false)
        private set
    var problem by mutableStateOf<String?>(null)
    /** The silicon can't think now (its provider is signed out, or at its limit), as Beetle says it. */
    var blocked by mutableStateOf<com.teamofsilicons.beetle.data.Blocked?>(null)
        private set
    /** The stream has said whether it can think: that is trusted over a later read of the first page. */
    private var blockedSaid = false
    var via by mutableStateOf<String?>(null)
    var notice by mutableStateOf<String?>(null)
    /** The carbon wrote to a silicon here and it answered: time to offer notifications (once). */
    var offerNotifications by mutableStateOf(false)

    var editing by mutableStateOf<Editing?>(null)
        private set

    /** The box and what is written in it. Read and changed as [input]. */
    val words = BoxWords(named = ::emojiOf, typed = ::typed)
    var input: TextFieldValue
        get() = words.value
        set(v) { words.value = v }
    var reply by mutableStateOf<Reply?>(null)
    /** What waits in the composer: GIFs, and files in Beetle's own storage ([Locals]) that go up when the message is sent. */
    val attachments = mutableStateListOf<Attachment>()
    /** Files picked just now that are still being copied in: the composer keeps their place. */
    var arriving by mutableStateOf(0)
        private set
    /** Where each file in the composer was picked from, so the same one picked twice is there once. */
    private val pickedFrom = HashMap<String, String>()
    var model by mutableStateOf<String?>(null)
    var suggestions by mutableStateOf<List<Suggestion>>(emptyList())
    private var found: List<Who> = emptyList()

    private var sentHere = false
    /** The newest message sent from this screen, by its nonce (the Ask sheet finds the answer to it). */
    var lastSent by mutableStateOf<String?>(null)
        private set
    private val early = HashMap<String, Pair<String, String?>>()
    private var lastTyping = 0L

    val cid: String? get() = item?.cid ?: cidOfKey
    /** The stranger's request this chat is, while it waits for the carbon's word. */
    var asked by mutableStateOf(repo.invitations.value.requestIn(key))
        private set
    /** Who that was, once it is answered: they keep their name here until the list has them. */
    private var stranger = asked
    private var known by mutableStateOf(repo.inboxRead.value)

    /** Whether opening this chat reads it: a stranger's is only looked at, and they are not told. */
    private val reads: Boolean get() = silicon || item != null || (known && asked == null)

    val title: String get() = item?.title?.takeIf { it.isNotBlank() } ?: stranger?.title?.takeIf { it.isNotBlank() } ?: info?.title?.takeIf { it.isNotBlank() } ?: spec?.name ?: key.substringAfter(':')
    val group: Boolean get() = item?.isGroup == true || info?.kind == "group"
    val who: Who get() = item?.who ?: spec?.who ?: stranger?.with ?: info?.takeIf { it.kind != "group" }?.members?.firstOrNull { !it.me } ?: Who(id = key.substringAfter(':'), name = title, pfp = info?.pfp?.takeIf { group }, kind = if (group) "group" else null)
    val guest: Boolean get() = (item?.role ?: spec?.role) == "guest"

    private val pressedAt = android.os.SystemClock.elapsedRealtime()
    private fun shown() { if (loading) com.teamofsilicons.beetle.count.Count.time("open_chat", android.os.SystemClock.elapsedRealtime() - pressedAt) }

    init {
        scope.launch {
            seat.store.signIn.first { it?.viewScope != owner }
            viewModelScope.cancel()
        }
        DraftSync.recover(key)
        readDraft()
        readOutbox()
        scope.launch { DraftSync.changed.collect { if (it == key) readDraft() } }
        // The newest page as the phone kept it: the thread is there at once, and is read again behind it.
        seat.kept.read("chat:$key", History.serializer())?.let { h ->
            if (h.entries.isNotEmpty()) { truth.addAll(h.entries); older = h.older; via = h.via; shown(); loading = false }
        }
        runCatching { seat.kept.read("custom:$key", JsonObject.serializer())?.let(custom::show) }
        scope.launch { load() }
        scope.launch { loadCustom() }
        scope.launch { follow() }
        scope.launch { repo.events.collect { onFeed(it) } }
        // The chat as the list has it now: a group's new picture or name shows in the header too.
        scope.launch { repo.rail.collect { repo.item(key)?.let { now -> if (now != item) { val before = reads; item = now; if (reads != before) look() } } } }
        // Answered here or on another device: from then on it is a chat like any other, and it is read.
        scope.launch {
            repo.invitations.combine(repo.inboxRead) { all, read -> all.requestIn(key) to read }.collect { (now, read) ->
                val before = reads
                asked = now
                if (now != null) stranger = now
                known = read
                if (reads != before) look()
            }
        }
        scope.launch { if (silicon) loadSpec() else loadInfo() }
        // What is on its way from this chat (data/Outbox.kt sends it, chat open or not): shown as it stands,
        // and taken into the thread the moment Beetle has it.
        scope.launch { Outbox.changed.collect { if (it == key) readOutbox() } }
        scope.launch {
            Outbox.sent.collect { s ->
                if (s.key != key) return@collect
                outbox.removeAll { it.nonce == s.nonce }
                if (s.entry != null) take(s.entry) else load()
            }
        }
        outbox.filter { !it.failed && !it.waiting }.forEach { Outbox.start(key, it.nonce) }
        scope.launch { Changes.all.collect { changes = Changes.of(key) } }
        scope.launch {
            Changes.done.collect { d ->
                if (d.change.key != key) return@collect
                when {
                    d.change.kind == Change.DELETE -> drop(d.change.message)
                    d.reactions != null -> setReactions(d.change.message, d.reactions)
                    d.entry?.id == d.change.message -> take(d.entry)
                    // Taken, with an answer this app can't read: as it was asked, until the thread says it.
                    else -> truth.indexOfFirst { it.id == d.change.message }.takeIf { it >= 0 }?.let { i -> Pending.over(truth[i], listOf(d.change))?.let { truth[i] = it } }
                }
            }
        }
    }

    // ---------- reading ----------

    suspend fun load() {
        try {
            // Read without a peek, Beetle takes the chat as read: only while someone looks at it.
            val h = api.get("$base/chat" + if (reads && looked) "" else "?peek=1").decode<History>()
            via = h.via
            takeHistory(h.entries, h.older)
            if (silicon) live = h.live
            if (silicon && !blockedSaid) blocked = h.blocked
            problem = null
            seat.kept.write("chat:$key", History.serializer(), h.copy(entries = h.entries.takeLast(com.teamofsilicons.beetle.data.Kept.MAX_ENTRIES), live = null, blocked = null))
        } catch (e: ApiError) {
            if (entries.isEmpty()) problem = e.saying
        } finally {
            shown(); loading = false
        }
    }

    private suspend fun loadSpec() {
        runCatching { spec = api.get("/api/silicons/${Api.enc(handle!!)}").decode<SiliconSpec>(); state = spec?.status?.state ?: state }
        if (model == null) model = models().default
        if (item?.cid != null) loadInfo()
    }

    private var customRead = false
    private suspend fun loadCustom() {
        val said = custom.read()
        customRead = true
        if (said != null && mine) seat.kept.write("custom:$key", JsonObject.serializer(), said)
    }

    /** What the carbon calls someone, for a line of a silicon's own panel. */
    fun called(id: String): String = if (id == repo.me.value?.account?.id) "You" else name(id)?.label ?: id.substringAfter(':')

    /** Words a silicon's own button sends: the carbon's message, as if they typed it. */
    fun say(words: String) {
        if (words.isNotBlank()) post(listOf(Outgoing(nonce = nonce(), text = words, model = if (silicon) model else null, at = Instant.now().toString())))
    }

    suspend fun loadInfo() {
        val c = cid ?: return
        runCatching { info = api.get("/api/chats/${Api.enc(c)}").decode<ChatInfo>() }
    }

    /**
     * The page before the oldest message held, put in above it. One read at a time; a failed one
     * is counted and asked for again by the screen, a little later each time.
     */
    fun loadOlder() {
        val asked = older ?: return
        if (olderLoading || loading) return
        olderLoading = true
        scope.launch {
            try {
                val h = api.get("$base/chat?before=${Api.enc(asked)}").decode<History>()
                // Read again from its end meanwhile: this page belongs to the thread as it was.
                if (older == asked) {
                    val add = olderOnly(truth, h.entries)
                    truth.addAll(0, add)
                    older = nextOlder(asked, h.older, add.size)
                    olderPages++
                    olderTries = 0
                    calls.reach()
                }
            } catch (e: ApiError) {
                // The place is gone (its message was deleted): the thread is read again from its end.
                if (e.status == 404) { startAgain = true; load() } else olderTries++
            } finally {
                olderLoading = false
            }
        }
    }

    /** Whether the message [id] is in the thread, reading back through earlier pages until it is or there are no more. */
    suspend fun reach(id: String): Boolean {
        while (truth.none { it.id == id }) {
            val was = older ?: return false
            loadOlder()
            androidx.compose.runtime.snapshotFlow { olderLoading }.first { !it }
            if (older == was) return false                  // that page can't be read right now
        }
        return true
    }

    private fun takeHistory(list: List<Entry>, before: String?) {
        // The earlier pages the reader went back through stay above the newest one.
        val above = if (startAgain) emptyList() else keptAbove(truth, list)
        startAgain = false
        val ids = list.map { it.id }.toSet()
        // What arrived in the last moments while it was read stays; anything older it lacks was deleted.
        val newest = list.maxOfOrNull { it.at.orEmpty() }.orEmpty()
        val extra = truth.filter { it.id !in ids && it.at.orEmpty() > newest }
        // A send's own name stays with its entry, also when a later read comes without it.
        val named = truth.mapNotNull { e -> e.nonce?.let { e.id to it } }.toMap()
        truth.clear()
        truth.addAll(above)
        if (above.isEmpty()) { older = before; olderPages = 0; olderTries = 0 }
        truth.addAll(list.map { e0 ->
            val e = if (e0.nonce == null && named[e0.id] != null) e0.copy(nonce = named[e0.id]) else e0
            early.remove(e.id)?.let { (s, at) -> bump(e, s, at) } ?: e
        })
        extra.forEach { insert(it) }
        // Beetle has it after all (the answer to its send was lost on the way): nothing more to send.
        val nonces = list.mapNotNull { it.nonce }.toSet()
        outbox.filter { it.nonce in nonces }.forEach { Outbox.arrived(key, it.nonce) }
        outbox.removeAll { it.nonce in nonces }
        calls.again()
    }

    /** The messages on their way, as the phone keeps them. One Beetle refused says why, once. */
    private val toldFailed = HashSet<String>()
    private fun readOutbox() {
        val now = drafts.outbox(key)
        if (outbox.toList() != now) { outbox.clear(); outbox.addAll(now) }
        now.firstOrNull { it.failed && it.error != null && toldFailed.add(it.nonce) }?.let { notice = it.error }
    }

    private suspend fun follow() {
        api.stream("$base/events").collect { ev ->
            // One event this app can't read must not end the following of the chat (or the app).
            try { onEvent(ev) } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { android.util.Log.w("BeetleChat", "Could not take ${ev.type}", e) }
        }
    }

    private suspend fun onEvent(ev: JsonObject) {
        if (ev.turnElsewhere) return
        if (handle != null) seat.repo.atWork.on(ev, handle)
        when (ev.type) {
            "_open" -> { if (!loading) load(); if (customRead) scope.launch { loadCustom() } }
            "custom" -> scope.launch { loadCustom() }
            "storage" -> custom.onStorage(ev)
            "status" -> ev.obj("status")?.str("state")?.let { state = it }
            "message" -> ev.obj("entry")?.let { runCatching { it.decode<Entry>() }.getOrNull() }?.let { take(it) }
            "message.gone" -> ev.str("id")?.let { drop(it) }
            // Somebody (the carbon elsewhere, or anyone in the chat) gave a message an emoji, or took theirs back.
            "reaction" -> ev.str("id")?.let { id -> setReactions(id, ev.arr("reactions")?.let { runCatching { BeetleJson.decodeFromJsonElement(ListSerializer(Reaction.serializer()), it) }.getOrNull() }.orEmpty()) }
            "history" -> {
                // The newest page handed over again, with where the page before it is.
                ev.arr("entries")?.let { takeHistory(BeetleJson.decodeFromJsonElement(ListSerializer(Entry.serializer()), it), ev.str("older")) }
                if (silicon && ev.containsKey("live")) live = ev.obj("live")?.decode<Live>()
                if (silicon && ev.containsKey("blocked")) blocked = Stuck.read(ev["blocked"])
                problem = null
            }
            // Whether the silicon can think: null when it can. Said when the stream opens and whenever it changes.
            "blocked" -> if (silicon) { blockedSaid = true; blocked = Stuck.read(ev["blocked"]) }
            "receipt" -> receipt(ev.str("id").orEmpty(), ev.str("status").orEmpty(), ev.str("at"))
            "unavailable" -> problem = ev.str("message")
            "turn.start" -> live = Live(id = ev.obj("turn")?.str("id").orEmpty(), startedAt = ev.obj("turn")?.str("startedAt"))
            "turn.step" -> {
                val step = ev.obj("step")?.decode<Step>() ?: return
                val l = live ?: Live(id = ev.str("turnId").orEmpty(), startedAt = Instant.now().toString())
                val i = l.steps.indexOfFirst { it.id == step.id }
                live = l.copy(steps = if (i >= 0) l.steps.toMutableList().also { it[i] = step } else l.steps + step)
            }
            "turn.text" -> {
                val l = live ?: Live(id = ev.str("turnId").orEmpty(), startedAt = Instant.now().toString())
                live = l.copy(text = l.text + ev.str("delta").orEmpty())
            }
            "turn.end" -> {
                live = null
                Working.answered(key)
                ev.obj("entry")?.let { runCatching { it.decode<Entry>() }.getOrNull() }?.let { take(it) }
            }
        }
    }

    private fun onFeed(ev: JsonObject) {
        if (ev.str("key") != key) return
        when (ev.type) {
            "typing" -> {
                val whoId = ev.str("who") ?: ev.obj("who")?.str("id") ?: return
                val name = ev.obj("who")?.str("name") ?: info?.members?.firstOrNull { it.id == whoId }?.label ?: whoId.substringAfter(':')
                typing = if (ev["on"]?.toString() == "true") typing + (whoId to name) else typing - whoId
            }
            "conversation" -> scope.launch { loadInfo() }
            "call.log" -> calls.told(ev)
            "rail" -> item = repo.item(key) ?: item
            "rail.gone" -> gone = true
        }
    }

    private val rank = mapOf("sending" to -1, "sent" to 0, "delivered" to 1, "read" to 2)
    private fun higher(a: String?, b: String?): String? = if ((rank[b] ?: -2) > (rank[a] ?: -2)) b else a

    /** A receipt on one of the carbon's own: how far it got, and when (web/tab/tab.js bump). */
    private fun bump(e: Entry, status: String?, at: String?): Entry = e.copy(
        status = higher(e.status, status),
        deliveredAt = e.deliveredAt ?: at.takeIf { status == "delivered" || status == "read" },
        readAt = e.readAt ?: at.takeIf { status == "read" },
    )

    private fun receipt(id: String, status: String, at: String?) {
        val i = truth.indexOfFirst { it.id == id }
        if (i >= 0) {
            if (truth[i].mine) truth[i] = bump(truth[i], status, at)
        } else {
            early[id] = status to at
        }
    }

    private fun take(e0: Entry) {
        // One handed over again (edited, or given an emoji) takes the place of the one held, its
        // reactions with it; one this thread does not hold (older than what is loaded) is nothing new.
        if (stray(e0, truth.any { it.id == e0.id })) return
        var e = e0
        if (e.role == "divider") live = null                 // a fresh session: whatever it was working on is over (web/tab/tab.js)
        early.remove(e.id)?.let { (s, at) -> e = bump(e, s, at) }
        if (e.mine && e.nonce != null && outbox.removeAll { it.nonce == e.nonce }) Outbox.arrived(key, e.nonce)
        typing = typing - (e.from?.id ?: "")
        val i = truth.indexOfFirst { it.id == e.id }
        if (i >= 0) {
            val was = truth[i]
            truth[i] = e.copy(
                status = higher(was.status, e.status), changed = false, nonce = e.nonce ?: was.nonce, deliveredAt = e.deliveredAt ?: was.deliveredAt, readAt = e.readAt ?: was.readAt,
                // Its own pictures stay drawn from the phone's copies while the thread holds them.
                attachments = e.attachments.mapIndexed { n, a -> was.attachments.getOrNull(n)?.local?.takeIf { a.local == null && was.attachments.size == e.attachments.size }?.let { a.copy(local = it) } ?: a },
            )
        } else {
            insert(e)
            if (!e.mine && e.bubbly) {
                if (silicon) Working.answered(key)
                // Not while they are at a computer: this phone only lies there with the chat open.
                if (looked && Beetle.here.how.let { it == null || it == "aloud" }) {
                    val me = repo.me.value?.account?.id
                    if (me != null && e.text.contains("@$me")) Feel.mention() else Feel.receive()
                }
            }
            if (!e.mine && e.bubbly && silicon && sentHere) {
                seat.prefs.talkedToSilicon = true
                if (!seat.prefs.notifyAsked) offerNotifications = true
            }
        }
    }

    private fun insert(e: Entry) {
        val at = e.at.orEmpty()
        var i = truth.size
        while (i > 0 && truth[i - 1].at.orEmpty() > at && at.isNotEmpty()) i--
        truth.add(i, e)
    }

    // ---------- writing ----------

    /** The app wrote [v] for them (dictation, a shared text, an emoji from the picker): as if they had. */
    fun edited(v: TextFieldValue) {
        input = v
        written = true
        heed()
    }

    /** Whether something was written that [heed] has not seen. */
    private var written = false
    private fun typed() {
        written = true
        seat.scope.launch(Dispatchers.Main) { heed() }            // once it stands in the box, even as the chat closes
    }

    /** What follows from what was written: the draft, the list over the box, "is typing". */
    private fun heed() {
        if (!written) return
        written = false
        Beetle.here.touch()
        saveDraft()
        suggest()
        if (editing == null && !silicon && input.text.isNotBlank()) {
            val now = System.currentTimeMillis()
            if (now - lastTyping > 3000) { lastTyping = now; typingOut(true) }
        }
    }

    private fun typingOut(on: Boolean) {
        val c = cid ?: return
        scope.launch { runCatching { api.post("/api/chats/${Api.enc(c)}/typing", json("on" to on)) } }
    }

    /** What is in the composer, kept on the phone. Not a message's words while they are edited: the draft is what comes back after. */
    private fun readDraft() {
        if (editing != null || !mine) return
        heed()                                                       // the last letters are kept before anything is read over them
        val state = drafts.state(key)
        otherDraft = state.other
        val d = state.draft ?: Draft()
        if (input.text != d.text) input = TextFieldValue(d.text, TextRange(d.text.length))
        if (reply?.id != d.replyTo) reply = d.replyTo?.let { Reply(id = it, from = Who(name = d.replyFrom.orEmpty()), text = d.replyText.orEmpty()) }
        if (attachments.toList() != d.attachments) { attachments.clear(); attachments.addAll(d.attachments) }
    }

    fun refreshDraft() {
        if (mine && editing == null) seat.inside { DraftSync.sync(key) }
    }

    fun flushDraft() {
        if (mine) seat.inside { DraftSync.expedite(key) }
    }

    fun resolveDraft(useOther: Boolean) {
        if (!mine) return
        val state = drafts.state(key)
        val other = state.other ?: return
        val next = if (useOther) DraftState(other, state.otherVersion)
                   else state.copy(version = state.otherVersion, other = null, otherVersion = "")
        if (!drafts.save(key, next)) { notice = STORAGE; return }
        readDraft()
        DraftSync.sync(key)
    }

    fun saveDraft(): Boolean {
        if (editing != null || !mine) return false
        val d = Draft(input.text, reply?.id, reply?.from?.label, reply?.text, attachments.toList())
        val state = drafts.state(key)
        if (state.draft == d.takeUnless { it.isEmpty() }) return true
        if (!drafts.save(key, state.edited(d))) { notice = STORAGE; return false }
        DraftSync.sync(key, soon = !d.isEmpty())
        return true
    }

    /** What is attached, kept. While a message is being edited, [change] is made in the draft that comes back after it. */
    private fun keepAttached(change: (List<Attachment>) -> List<Attachment>): Boolean {
        if (editing == null) return saveDraft()
        if (!mine) return false
        val state = drafts.state(key)
        val d = state.draft ?: Draft()
        if (drafts.save(key, state.edited(d.copy(attachments = change(d.attachments))))) return true
        notice = STORAGE
        return false
    }

    fun startReply(e: Entry) {
        endEdit()
        val from = when {
            e.mine -> Who(id = repo.me.value?.account?.id.orEmpty(), name = "You")
            e.role == "silicon" -> who
            else -> e.from ?: Who(name = "Someone")
        }
        reply = Reply(id = e.id, code = e.code, from = from, text = snippet(e))
        saveDraft()
    }

    fun cancelReply() { reply = null; saveDraft() }

    /** Sends what is in the composer; a whole "/command" runs instead. */
    fun send() {
        val text = input.text.trim()
        if (editing != null) { saveEdit(text); return }
        if (attachments.isEmpty() && text.startsWith("/")) {
            val name = text.removePrefix("/").substringBefore(' ')
            commands().firstOrNull { it.name == name }?.let {
                input = TextFieldValue("")
                suggestions = emptyList()
                saveDraft()
                pendingCommand = it to text.substringAfter(' ', "").trim()
                return
            }
        }
        if (text.isEmpty() && attachments.isEmpty()) return
        if (text.length > 40_000) { notice = "That message is too long (40,000 characters at most)."; return }
        // In the thread at once, with a clock; its files go up from the phone's copies behind it (data/Outbox.kt).
        // A message carries so many files: more go as the messages after it, the words with the first.
        val groups = attachments.toList().chunked(com.teamofsilicons.beetle.conv.ShareIntake.PER_MESSAGE).ifEmpty { listOf(emptyList()) }
        val replyTo = reply?.id
        val batch = groups.mapIndexed { i, files ->
            Outgoing(nonce = nonce(), text = if (i == 0) text else "", attachments = files, replyTo = if (i == 0) replyTo else null, model = if (silicon) model else null, at = Instant.now().toString())
        }
        if (!post(batch)) return
        com.teamofsilicons.beetle.count.Count.control("composer.send")
        com.teamofsilicons.beetle.count.Count.feature(if (groups.first().isEmpty()) "text" else if (groups.first().all { it.kind == "image" || it.kind == "video" }) "photo" else "file")
        input = TextFieldValue("")
        attachments.clear()
        pickedFrom.clear()
        reply = null
        suggestions = emptyList()
        saveDraft()
        if (!silicon) typingOut(false)

    }

    /** What was asked before the answer [e] stopped halfway, where asking once more is all there is to do: nothing was written since, and it was words alone. */
    fun askedBefore(e: Entry): String? {
        if (e.cause != "stopped" || !silicon || live != null || outbox.isNotEmpty()) return null
        val at = entries.indexOfFirst { it.id == e.id }
        if (at < 0 || entries.drop(at + 1).any { it.bubbly }) return null
        return entries.take(at).lastOrNull { it.mine && it.bubbly }?.takeIf { it.attachments.isEmpty() && it.text.isNotBlank() }?.text
    }
    fun again(text: String) { post(listOf(Outgoing(nonce = nonce(), text = text, model = model, at = Instant.now().toString()))) }

    /** All groups must be on disk before sending the first one. */
    private fun post(batch: List<Outgoing>): Boolean {
        if (!mine || !Outbox.add(key, batch)) { notice = STORAGE; return false }
        readOutbox()
        sent += batch.size
        lastSent = batch.last().nonce
        sentHere = true
        sent()
        return true
    }

    /** Sent from here: a click in the hand, and a silicon’s work is followed. */
    private fun sent() {
        Feel.send()
        if (silicon) Working.expect(key, title, who)
        // Writing back lets a stranger in.
        asked?.let { a -> repo.settled(a); People.offer(a.with) }
    }

    /** A command picked or typed; the screen runs it (some open a sheet or the call). */
    var pendingCommand by mutableStateOf<Pair<Command, String>?>(null)

    fun retry(o: Outgoing) {
        toldFailed.remove(o.nonce)
        Outbox.retry(key, o.nonce)
        readOutbox()
    }

    fun discard(o: Outgoing) {
        Outbox.discard(key, o.nonce)
        readOutbox()
    }

    fun attachGif(g: Gif) {
        if (attachments.any { it.gif != null }) { notice = "Send one GIF at a time."; return }
        if (attachments.size >= com.teamofsilicons.beetle.conv.ShareIntake.PER_MESSAGE) { notice = "Up to 100 files in one message."; return }
        val a = Attachment(kind = "gif", url = g.url, preview = g.previewUrl, name = g.title.ifBlank { "GIF" }, width = g.width, height = g.height, gif = g)
        attachments.add(a)
        keepAttached { it + a }
    }

    /** A sticker goes by itself, at once: what is written or attached stays for the next message. */
    fun sticker(s: PackSticker) {
        val o = Outgoing(
            nonce = nonce(), text = "", at = Instant.now().toString(), replyTo = reply?.id,
            attachments = listOf(Attachment(kind = "gif", url = s.url, preview = s.url, name = if (s.emoji.isBlank()) "Sticker" else "Sticker ${s.emoji}", sticker = com.teamofsilicons.beetle.data.Sticker(id = s.id, emoji = s.emoji))),
        )
        if (!post(listOf(o))) return
        reply = null
        saveDraft()
    }

    // ---------- one message: its words changed, or deleted for everyone ----------

    /** The message whose words are in the composer, and what was there before ([was]) to put back after. */
    data class Editing(val id: String, val was: TextFieldValue, val snippet: String)

    fun startEdit(e: Entry) {
        if (!held(e, repo.features.value.dm)) return
        endEdit()
        cancelReply()
        editing = Editing(e.id, input, snippet(e))
        input = TextFieldValue(e.text, TextRange(e.text.length))
        suggestions = emptyList()
    }

    fun endEdit() {
        val was = editing?.was ?: return
        editing = null
        input = was
        suggestions = emptyList()
        // A remote draft could have arrived while this message was being edited.
        readDraft()
        refreshDraft()
    }

    private fun saveEdit(text: String) {
        val id = editing?.id ?: return
        val e = entries.firstOrNull { it.id == id }
        val code = e?.code
        if (e == null || code == null) { endEdit(); return }
        if (text.isEmpty()) { notice = "Write something, or delete the message."; return }
        if (text.length > 40_000) { notice = "That message is too long (40,000 characters at most)."; return }
        val before = truth.firstOrNull { it.id == id }
        // Back to the words Beetle has, with an edit of it still to go: that one is taken back. Nothing else to say.
        if (text == e.text.trim() && changes.none { it.message == id && it.kind == Change.EDIT && it.failed }) { endEdit(); return }
        endEdit()
        if (text == before?.text?.trim() && changes.any { it.message == id && it.kind == Change.EDIT && it.failed }) { changes.filter { it.message == id && it.kind == Change.EDIT }.forEach { Changes.undo(it.id) }; return }
        change(Change(key = key, kind = Change.EDIT, message = id, code = code, text = text))
    }

    /** Shown at once and kept on the phone; sent behind that, tried again without a word, and only marked when Beetle says no (data/Changes.kt). */
    private fun change(c: Change) {
        if (!mine || !Changes.add(c)) { notice = STORAGE; return }
        changes = Changes.of(key)
    }

    /** What stands under the message [id]: a change of it that Beetle refused. */
    fun trouble(id: String): Change? = changes.firstOrNull { it.failed && it.message == id }

    private fun setReactions(id: String, reactions: List<Reaction>) {
        val i = truth.indexOfFirst { it.id == id }
        if (i >= 0 && truth[i].reactions != reactions) truth[i] = truth[i].copy(reactions = reactions)
    }

    /** An emoji given to a message beside any the carbon gave before, or one of theirs taken back. */
    fun react(id: String, ask: ReactAsk) {
        if (entries.any { it.id == id }) change(Change(key = key, kind = Change.REACT, message = id, text = ask.emoji, image = ask.image, on = !ask.remove))
    }

    /** Pinned for everyone in the chat, or no longer. */
    fun pin(e: Entry, on: Boolean) = change(Change(key = key, kind = Change.PIN, message = e.id, code = e.code, on = on))

    /** Out of the thread; a reply that quoted it says it is gone, as a thread read again would. */
    private fun drop(id: String) {
        truth.removeAll { it.id == id }
        Changes.forget(key, id)
        for (i in truth.indices) truth[i].reply?.takeIf { it.id == id && !it.gone }?.let { truth[i] = truth[i].copy(reply = it.copy(text = "", gone = true)) }
        if (reply?.id == id) cancelReply()
        if (editing?.id == id) endEdit()
    }

    /** Deletes these messages for everyone in the chat (the screen asked first). They leave the thread at once; one Beetle would not delete comes back, and says so. */
    fun remove(ids: Collection<String>) = entries.filter { it.id in ids && it.code != null }.forEach { e ->
        if (reply?.id == e.id) cancelReply()
        if (editing?.id == e.id) endEdit()
        change(Change(key = key, kind = Change.DELETE, message = e.id, code = e.code))
    }

    fun insertText(s: String) {
        val t = input.text
        val a = input.selection.start.coerceIn(0, t.length)
        val b = input.selection.end.coerceIn(0, t.length)
        val next = t.substring(0, a) + s + t.substring(b)
        edited(TextFieldValue(next, TextRange(a + s.length)))
    }

    // ---------- files and voice notes ----------

    /**
     * A file picked in the composer: copied into Beetle's storage first, so sending it never depends
     * on the app it came from, then it waits in the composer. One too big to send is refused here.
     */
    fun attach(context: Context, uri: Uri) {
        val from = uri.toString()
        if (pickedFrom.any { (path, u) -> u == from && attachments.any { it.local == path } }) return       // picked twice: it is already there
        arriving++
        seat.scope.launch {
            try {
                val about = withContext(Dispatchers.IO) { Locals.about(context.applicationContext, uri) }
                val file = Locals.copyIn(context.applicationContext, uri, about, repo.features.value.maxBytes)
                val a = withContext(Dispatchers.IO) { Locals.attachment(file, about) }
                if (!mine) return@launch
                readDraft()
                pickedFrom[file.path] = from
                attachLocal(a)
                DraftSync.changed.emit(key)
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: Exception) {
                notice = (e as? LocalError)?.message ?: "That file couldn’t be read."
            } finally {
                arriving--
            }
        }
    }

    /** A file already in Beetle's storage (picked just now, or shared from another app): into the composer. */
    fun attachLocal(a: Attachment) {
        if (attachments.any { it.local == a.local }) return
        val max = repo.features.value.maxBytes
        if ((a.size ?: 0) > max) { notice = Locals.tooBig(a.name, max); Locals.forget(Beetle.app, a.local); return }
        attachments.add(a)
        keepAttached { it + a }
    }

    /** Out of the composer: its copy leaves the phone. */
    fun removeAttachment(a: Attachment) {
        attachments.remove(a)
        // By its copy as well: Beetle's name for it may have come to the draft meanwhile (DraftSync).
        if (keepAttached { l -> l.filterNot { it == a || (a.local != null && it.local == a.local) } }) a.local?.let { pickedFrom.remove(it); Locals.forget(Beetle.app, it) }
    }

    /** All of them at once, with a way back: until that is gone their copies stay. */
    private fun takeOut() {
        val out = attachments.toList()
        attachments.clear()
        keepAttached { emptyList() }
        var back = false
        com.teamofsilicons.beetle.ui.Told.say(if (out.size == 1) "${out[0].name} is taken out." else "${out.size} files are taken out.", "Undo") { back = true; attachments.addAll(0, out); keepAttached { out + it } }
        seat.scope.launch { kotlinx.coroutines.delay(12_000); if (!back) out.forEach { a -> a.local?.let { pickedFrom.remove(it); Locals.forget(Beetle.app, it) } } }
    }

    // ADTS is a stream of self-contained frames. Even without MediaRecorder.stop(), all
    // complete frames on disk can play. A recorded note is never sent just because the app closed.
    fun voice(file: java.io.File, durationMs: Long, send: Boolean) {
        if (!mine) return
        val a = DraftSync.voice(file, durationMs)
        if (send && post(listOf(Outgoing(nonce = nonce(), text = "", attachments = listOf(a), replyTo = reply?.id, model = if (silicon) model else null, at = Instant.now().toString())))) {
            reply = null
        } else if (attachments.none { it.local == file.path } && outbox.none { o -> o.attachments.any { it.local == file.path } }) {
            attachments.add(a)
            notice = "Voice note saved as a draft."
        }
        if (saveDraft()) drafts.recording(key, null)
    }

    // ---------- what the silicon is doing ----------

    fun stop() = scope.launch {
        com.teamofsilicons.beetle.count.Count.control("composer.stop")
        try { api.post("$base/chat/stop"); live = null } catch (e: ApiError) { notice = e.saying }
    }

    fun fresh() = scope.launch {
        com.teamofsilicons.beetle.count.Count.control("composer.fresh")
        try { api.post("$base/chat/fresh"); notice = "$title starts over."; load() } catch (e: ApiError) { notice = e.saying }
    }

    data class Models(val names: List<String> = emptyList(), val default: String? = null)

    /** web/tabhost.js modelsFor: the running silicon's own list, else the models it was set up with. */
    fun models(): Models {
        val s = spec ?: return Models()
        val live = s.status?.models?.takeIf { s.status.state == "running" && it.isNotEmpty() }
        val names = live?.keys?.filter { it != "default" } ?: s.omni?.models?.map { it.name } ?: emptyList()
        val def = live?.get("default")?.let { d -> names.firstOrNull { live[it].toString() == d.toString() } }
            ?: s.omni?.default?.takeIf { it in names } ?: names.firstOrNull()
        return Models(names, def)
    }

    // ---------- "/", "@" and ":" ----------

    fun commands(): List<Command> = buildList {
        val talk = !(problem != null && entries.isEmpty())
        if (silicon && !guest) add(Command("new-session", Ph.NotePencil, "Start fresh, keep messages"))
        add(Command("call", Ph.Phone, "Start a call"))
        if (silicon && live != null) add(Command("stop", Ph.Stop, "Stop the reply"))
        if (silicon && !guest && models().names.size > 1) add(Command("model", Ph.Brain, "Change the model", words = true))
        if (repo.features.value.gifs && talk) add(Command("gif", Ph.Gif, "Add a GIF", words = true))
        if (repo.features.value.stickers && talk) add(Command("sticker", Ph.Sticker, "Send a sticker"))
        add(Command("emoji", Ph.Smiley, "Pick an emoji"))
        if (talk) add(Command("attach", Ph.Paperclip, "Attach files"))
        if (talk) add(Command("voice", Ph.Microphone, "Record a voice note"))
        if (silicon && !guest) add(Command("settings", Ph.GearSix, "Open settings"))
        if (silicon && !guest) add(Command("share", Ph.UserPlus, "Share this silicon"))
        if (!silicon || cid != null) add(Command("info", Ph.Info, "About this chat"))
    }

    private var looking: Job? = null

    private fun suggest() {
        val t = input.text
        val c = input.selection.start.coerceIn(0, t.length)
        val before = t.substring(0, c)
        // Keyboards may put a space first (Gboard does after a sentence), so leading spaces don't count.
        // A message being edited is never a command: Send saves its words.
        if (editing == null) Regex("^\\s*/([\\w-]*)$").find(before)?.let { m ->
            val q = m.groupValues[1].lowercase()
            if (closed(before.lastIndexOf('/'))) { suggestions = emptyList(); return }
            val all = commands()
            val first = all.filter { it.name.startsWith(q) }
            val rest = all.filter { it !in first && it.name.split('-').any { p -> p.startsWith(q) } }
            show((first + rest).map { Suggestion("command", it.name, "/${it.name}", it.hint, it.icon) })
            return
        }
        val m = Regex("(^|[\\s(])@([\\w:.-]*)$").find(before)
        if (m == null) { offerEmoji(before); return }
        val q = m.groupValues[2].lowercase()
        if (closed(before.lastIndexOf('@'))) { suggestions = emptyList(); return }
        show(mentionsFor(q))
        looking?.cancel()
        looking = scope.launch {
            fun stillTyping() = input.text.substring(0, input.selection.start.coerceIn(0, input.text.length)).endsWith("@$q", ignoreCase = true) && closedAt == null
            // Everyone they know, read once a minute at most: from the first letter on, all of them can be named.
            People.read()
            if (stillTyping()) show(mentionsFor(q))
            if (People.everyone.isNotEmpty() || !repo.features.value.people) return@launch
            // A Beetle that can't say who they know: whoever the search by name finds.
            delay(180)
            runCatching {
                found = api.get("/api/people/search?q=${Api.enc(q.substringAfter(':'))}").decode<PeopleFound>().items
                if (stillTyping()) show(mentionsFor(q))
            }
        }
    }

    /** The list opening is felt, lightly, as a tick. A "/" with nothing after it picks no row: Return sends it as typed. */
    private fun show(list: List<Suggestion>) {
        if (suggestions.isEmpty() && list.isNotEmpty()) Feel.tick()
        if (list.map { it.id } != suggestions.map { it.id }) chosen = if (list.firstOrNull()?.kind == "command" && input.text.trim() == "/") -1 else 0
        suggestions = list
    }

    /** The row a real keyboard's Return takes. */
    var chosen by mutableStateOf(0)
        private set
    /** Where the word began whose list was closed with Esc: it stays closed until that word is left. */
    private var closedAt: Int? = null
    private var readingEmoji: Job? = null

    /** Whether the list of the word that begins [at] was closed; another word, or none, forgets it. */
    private fun closed(at: Int?): Boolean { if (closedAt != at) closedAt = null; return closedAt != null }

    /** What stands before the caret; null while text is selected. The word being composed by the keyboard counts like any other. */
    private fun beforeCaret(): String? = if (input.selection.collapsed) input.text.take(input.selection.start) else null

    /** ":smi" offers what fits: the carbon's own emoji first, then Beetle's. Nothing until the list has been read. */
    private fun offerEmoji(before: String) {
        val at = if (input.selection.collapsed) colonAt(before) else null
        if (at != null && !Emojis.ready && readingEmoji?.isActive != true) readingEmoji = scope.launch {
            Emojis.read()
            // What was written meanwhile counts as if it were written now.
            if (Emojis.now != null) { if (named()) saveDraft(); suggest() }
        }
        val set = Emojis.now
        val q = colonWord(before)
        if (closed(at) || q == null || set == null) { suggestions = emptyList(); return }
        val mine = Emojis.mine.filter { EmojiSet.spaced(it.name).contains(EmojiSet.spaced(q)) }.sortedBy { !EmojiSet.spaced(it.name).startsWith(EmojiSet.spaced(q)) }
        show((mine.map { Suggestion("emoji", ":${it.name}:", ":${it.name}:", emoji = ":${it.name}:", image = it.image) } +
            set.fits(q).map { (e, name) -> Suggestion("emoji", e.emoji, ":$name:", emoji = e.emoji) }).take(40))
    }

    /** ":smile:" written in full is 😄 at once ([BoxWords]). The name of one of the carbon's own stays as written. */
    private fun emojiOf(name: String): String? = if (Emojis.mine.any { it.name.equals(name, ignoreCase = true) }) null else Emojis.now?.named(name)

    /** The same for what stood there before the emoji had been read. */
    private fun named(): Boolean {
        val name = beforeCaret()?.let(::colonFull) ?: return false
        put(name.length + 2, emojiOf(name) ?: return false, space = false)
        suggestions = emptyList()
        return true
    }

    /** [with] in the place of the [n] characters before the caret. The keyboard reads the box again and goes on from there. */
    private fun put(n: Int, with: String, space: Boolean) {
        val (text, caret) = replaced(input.text, input.selection.start, n, with, space)
        input = TextFieldValue(text, TextRange(caret))
    }

    /**
     * A key of a real keyboard (a tablet's, a Chromebook's), before the box sees it: in the list it moves, takes and
     * closes, and Return with no list sends. The keyboard on the screen writes words, and its Return is a new line.
     */
    fun key(e: android.view.KeyEvent): Boolean {
        if (e.action == android.view.KeyEvent.ACTION_UP && e.keyCode == took) { took = 0; return true }
        if (e.action != android.view.KeyEvent.ACTION_DOWN || e.flags and android.view.KeyEvent.FLAG_SOFT_KEYBOARD != 0) return false
        // A word of these is chosen and confirmed with the same keys: as long as one is held, they are the writing's.
        if (words.state.composition != null && confirmsWords(Beetle.app.getSystemService(android.view.inputmethod.InputMethodManager::class.java)?.currentInputMethodSubtype?.languageTag)) return false
        val list = suggestions
        when (keyDoes(e.keyCode, plain = !e.isAltPressed && !e.isCtrlPressed && !e.isMetaPressed, shift = e.isShiftPressed, open = list.isNotEmpty(), row = chosen in list.indices, along = list.firstOrNull()?.kind == "emoji")) {
            KeyDoes.Nothing -> return false
            KeyDoes.Up -> chosen = if (chosen <= 0) list.size - 1 else chosen - 1
            KeyDoes.Down -> chosen = (chosen + 1) % list.size
            KeyDoes.Take -> pick(list[chosen])
            KeyDoes.Close -> closeOffers()
            KeyDoes.Send -> if (e.repeatCount == 0) send()
        }
        took = e.keyCode
        return true
    }
    /** What is offered under the caret goes, and stays away for this word. */
    private fun closeOffers() {
        closedAt = beforeCaret()?.lastIndexOf(when (suggestions.firstOrNull()?.kind) { "emoji" -> ':'; "command" -> '/'; else -> '@' })
        suggestions = emptyList()
    }

    /** Esc, in the message box: one thing that is half done goes, as its own button does it. What is typed stays. False: there is none. */
    fun escape(): Boolean {
        when {
            suggestions.isNotEmpty() -> closeOffers()
            editing != null -> endEdit()
            reply != null -> cancelReply()
            attachments.isNotEmpty() -> takeOut()
            else -> return false
        }
        return true
    }
    /** The key [key] took, until it is let go. */
    private var took = 0

    private fun mentionsFor(q: String): List<Suggestion> {
        val me = repo.me.value?.account?.id
        val pool = LinkedHashMap<String, Who>()
        info?.members?.forEach { if (!it.me && it.id != me && !it.deleted) pool[it.id] = it }
        if (silicon) pool[who.id] = who
        // Right after the "@", who is here; from the first letter on, everyone they know.
        if (q.isNotEmpty() || pool.isEmpty()) {
            People.everyone.forEach { if (it.id != me && !it.deleted) pool.putIfAbsent(it.id, it) }
            repo.rail.value.items.filter { !it.isGroup && it.id != null }.forEach { pool.putIfAbsent(it.id!!, it.who) }
            found.forEach { if (it.id != me) pool.putIfAbsent(it.id, it) }
        }
        return matching(q, pool.values).take(40).map { Suggestion("mention", it.id, it.label, it.id, who = it) }
    }

    fun pick(s: Suggestion) {
        Feel.tap()
        val t = input.text
        val c = input.selection.start.coerceIn(0, t.length)
        if (s.kind == "command") {
            val cmd = commands().firstOrNull { it.name == s.id } ?: return
            input = TextFieldValue("")
            saveDraft()
            suggestions = emptyList()
            pendingCommand = cmd to ""
            return
        }
        if (s.kind == "emoji") {
            val q = beforeCaret()?.let(::colonWord) ?: return
            put(q.length + 1, s.emoji ?: return, space = true)
            suggestions = emptyList()
            saveDraft()
            return
        }
        val start = t.substring(0, c).lastIndexOf('@')
        if (start < 0) return
        val next = t.substring(0, start) + "@${s.id} " + t.substring(c)
        input = TextFieldValue(next, TextRange(start + s.id.length + 2))
        suggestions = emptyList()
        saveDraft()
    }

    /** Who an id is, for a mention chip: the chat's people, this silicon, the list, or the carbon. */
    fun name(id: String): Who? {
        info?.members?.firstOrNull { it.id == id }?.let { return it }
        if (silicon && who.id == id) return who
        repo.rail.value.items.firstOrNull { it.id == id }?.let { return it.who }
        People.everyone.firstOrNull { it.id == id }?.let { return it }
        found.firstOrNull { it.id == id }?.let { return it }
        repo.me.value?.account?.let { if (it.id == id) return Who(id = it.id, name = it.name, uuid = it.uuid) }
        return null
    }

    private var visible = false
    /** Until it is on screen for the first time: a chat is only read to be shown. */
    private var opening = true
    /** Its window is the one they use. */
    private var front = true
    /** Someone has the chat in front of them: not behind the lock screen, another app or another window. */
    private val looked get() = (visible || opening) && front && Beetle.here.looking

    /** The screen closed because the chat was taken out of the list: said once, so the chat opens again if it is listed again. */
    fun left() { gone = false }

    /** Said of its own account also when another one has just come on screen instead. */
    fun onScreen(on: Boolean, reading: Boolean = false) = seat.inside {
        // A restored scroll position (e.g. rotation) can still point into the earlier pages.
        if (on && !visible && olderPages > 0 && !reading) { startAgain = true; scope.launch { load() } }
        visible = on
        opening = false
        if (!mine) return@inside
        if (on) {
            look()
            seat.notifier.clearChat(key)
            readDraft()
            refreshDraft()
        } else {
            // During navigation the next chat can take focus before this composable leaves.
            if (repo.focusedKey == key) repo.focus(null, null)
            flushDraft()
        }
    }

    /** Its window became the one they use, or another did: what comes then is not read here. */
    fun front(on: Boolean) {
        if (front == on) return
        front = on
        if (!visible || !mine) return
        if (on) { look(); seat.notifier.clearChat(key) } else if (repo.focusedKey == key) repo.focus(null, null)
    }

    /** On screen: Beetle hears this chat is being read, unless it is a stranger's that is only looked at. */
    private fun look() {
        if (!visible || !front || !mine) return
        if (reads) repo.focus(key, cid) else repo.focus(null, null)
    }

    override fun onCleared() {
        if (mine && repo.focusedKey == key) repo.focus(null, null)
        super.onCleared()
    }

    companion object {
        private const val STORAGE = "We can’t save on this phone right now. Before you close this chat, please copy what you wrote, or make some room."
        fun nonce() = "an-" + UUID.randomUUID().toString().replace("-", "").take(20)

        fun kindOf(mime: String): String = Locals.kindOf(mime)

        fun snippet(e: Entry): String {
            val t = e.text.replace(Regex("```[^\\n]*\\n?"), "").replace(Regex("[*_`#>|]+"), "").replace(Regex("\\s+"), " ").trim()
            if (t.isNotEmpty()) return if (t.length > 160) t.take(159) + "…" else t
            val a = e.attachments.firstOrNull() ?: return ""
            return when (a.kind) { "audio" -> if (a.voice) "Voice note" else a.name.ifBlank { "Audio" }; "image" -> "Photo"; "gif" -> "GIF"; "video" -> "Video"; "link" -> "Link"; else -> "File" }
        }
    }
}

/** A typed list of anything, for JSON arrays the screen reads. */
@Suppress("unused")
private fun JsonObject.items(): JsonArray = this["items"]?.jsonArray ?: JsonArray(emptyList())
