package com.teamofsilicons.beetle.ui.chat

import androidx.compose.runtime.mutableStateMapOf
import android.content.Context
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.provider.OpenableColumns
import android.webkit.MimeTypeMap
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.TextFieldValue
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.data.turnElsewhere
import com.teamofsilicons.beetle.data.Attachment
import com.teamofsilicons.beetle.data.BeetleJson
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
import com.teamofsilicons.beetle.data.obj
import com.teamofsilicons.beetle.data.str
import com.teamofsilicons.beetle.data.type
import com.teamofsilicons.beetle.feel.Feel
import com.teamofsilicons.beetle.live.Working
import com.teamofsilicons.beetle.net.Api
import com.teamofsilicons.beetle.net.ApiError
import com.teamofsilicons.beetle.ui.Ph
import kotlinx.coroutines.Job
import kotlinx.coroutines.cancel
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

/** What the list above the composer offers: a command, someone to mention. */
data class Suggestion(val kind: String, val id: String, val title: String, val detail: String = "", val icon: String? = null, val who: Who? = null)

/**
 * One chat on screen: a silicon's (`s:<handle>`) or any Silicon DM chat (`c:<conversation>`). It reads
 * the thread, follows its stream (server/routes-chat.js), and sends what the carbon writes with a
 * nonce, so a send tried again arrives once. What is typed and what is not sent yet is kept on the
 * phone as it changes ([com.teamofsilicons.beetle.data.Drafts]).
 */
class ChatModel(val key: String) : ViewModel() {
    private val repo = Beetle.repo
    private val api = Beetle.api
    private val drafts = Beetle.drafts
    private val owner = Beetle.store.current
    var otherDraft by mutableStateOf<Draft?>(null)
        private set

    val silicon = key.startsWith("s:")
    val handle: String? = if (silicon) key.removePrefix("s:") else null
    private val cidOfKey: String? = if (!silicon) key.removePrefix("c:") else null
    val base = if (silicon) "/api/silicons/${Api.enc(handle!!)}" else "/api/chats/${Api.enc(cidOfKey!!)}"

    var item by mutableStateOf(repo.item(key))
    var spec by mutableStateOf<SiliconSpec?>(null)
    var info by mutableStateOf<ChatInfo?>(null)
    val entries = mutableStateListOf<Entry>()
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

    var input by mutableStateOf(TextFieldValue(""))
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
    val title: String get() = item?.title?.takeIf { it.isNotBlank() } ?: info?.title?.takeIf { it.isNotBlank() } ?: spec?.name ?: key.substringAfter(':')
    val group: Boolean get() = item?.isGroup == true || info?.kind == "group"
    val who: Who get() = item?.who ?: spec?.who ?: Who(id = key.substringAfter(':'), name = title, pfp = info?.pfp?.takeIf { group }, kind = if (group) "group" else null)
    val guest: Boolean get() = (item?.role ?: spec?.role) == "guest"

    init {
        viewModelScope.launch {
            Beetle.store.signIn.first { it != owner }
            viewModelScope.cancel()
        }
        DraftSync.recover(key)
        readDraft()
        readOutbox()
        viewModelScope.launch { DraftSync.changed.collect { if (it == key) readDraft() } }
        viewModelScope.launch {
            while (true) {
                // The rail stream normally signals changes. This covers a silent or older stream.
                if (visible && Beetle.foreground) refreshDraft()
                delay(30_000)
            }
        }
        // The newest page as the phone kept it: the thread is there at once, and is read again behind it.
        Beetle.kept.read("chat:$key", History.serializer())?.let { h ->
            if (h.entries.isNotEmpty()) { entries.addAll(h.entries); older = h.older; via = h.via; loading = false }
        }
        viewModelScope.launch { load() }
        viewModelScope.launch { follow() }
        viewModelScope.launch { repo.events.collect { onFeed(it) } }
        // The chat as the list has it now: a group's new picture or name shows in the header too.
        viewModelScope.launch { repo.rail.collect { repo.item(key)?.let { now -> if (now != item) item = now } } }
        viewModelScope.launch { if (silicon) loadSpec() else loadInfo() }
        // What is on its way from this chat (data/Outbox.kt sends it, chat open or not): shown as it stands,
        // and taken into the thread the moment Beetle has it.
        viewModelScope.launch { Outbox.changed.collect { if (it == key) readOutbox() } }
        viewModelScope.launch {
            Outbox.sent.collect { s ->
                if (s.key != key) return@collect
                outbox.removeAll { it.nonce == s.nonce }
                if (s.entry != null) take(s.entry) else load()
            }
        }
        outbox.filter { !it.failed && !it.waiting }.forEach { Outbox.start(key, it.nonce) }
    }

    // ---------- reading ----------

    suspend fun load() {
        try {
            val h = api.get("$base/chat").decode<History>()
            via = h.via
            takeHistory(h.entries, h.older)
            if (silicon) live = h.live
            if (silicon && !blockedSaid) blocked = h.blocked
            problem = null
            Beetle.kept.write("chat:$key", History.serializer(), h.copy(entries = h.entries.takeLast(com.teamofsilicons.beetle.data.Kept.MAX_ENTRIES), live = null, blocked = null))
        } catch (e: ApiError) {
            if (entries.isEmpty()) problem = e.saying
        } finally {
            loading = false
        }
    }

    private suspend fun loadSpec() {
        runCatching { spec = api.get("/api/silicons/${Api.enc(handle!!)}").decode<SiliconSpec>(); state = spec?.status?.state ?: state }
        if (model == null) model = models().default
        if (item?.cid != null) loadInfo()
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
        viewModelScope.launch {
            try {
                val h = api.get("$base/chat?before=${Api.enc(asked)}").decode<History>()
                // Read again from its end meanwhile: this page belongs to the thread as it was.
                if (older == asked) {
                    val add = olderOnly(entries, h.entries)
                    entries.addAll(0, add)
                    older = nextOlder(asked, h.older, add.size)
                    olderPages++
                    olderTries = 0
                }
            } catch (e: ApiError) {
                // The place is gone (its message was deleted): the thread is read again from its end.
                if (e.status == 404) { startAgain = true; load() } else olderTries++
            } finally {
                olderLoading = false
            }
        }
    }

    private fun takeHistory(list: List<Entry>, before: String?) {
        // The earlier pages the reader went back through stay above the newest one.
        val above = if (startAgain) emptyList() else keptAbove(entries, list)
        startAgain = false
        val ids = list.map { it.id }.toSet()
        // What arrived in the last moments while it was read stays; anything older it lacks was deleted.
        val newest = list.maxOfOrNull { it.at.orEmpty() }.orEmpty()
        val extra = entries.filter { it.id !in ids && it.at.orEmpty() > newest }
        // A send's own name stays with its entry, also when a later read comes without it.
        val named = entries.mapNotNull { e -> e.nonce?.let { e.id to it } }.toMap()
        entries.clear()
        entries.addAll(above)
        if (above.isEmpty()) { older = before; olderPages = 0; olderTries = 0 }
        entries.addAll(list.map { e0 ->
            val e = if (e0.nonce == null && named[e0.id] != null) e0.copy(nonce = named[e0.id]) else e0
            early.remove(e.id)?.let { (s, at) -> bump(e, s, at) } ?: e
        })
        extra.forEach { insert(it) }
        // Beetle has it after all (the answer to its send was lost on the way): nothing more to send.
        val nonces = list.mapNotNull { it.nonce }.toSet()
        outbox.filter { it.nonce in nonces }.forEach { Outbox.arrived(key, it.nonce) }
        outbox.removeAll { it.nonce in nonces }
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
        when (ev.type) {
            "_open" -> if (!loading) load()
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
            "conversation" -> viewModelScope.launch { loadInfo() }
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
        val i = entries.indexOfFirst { it.id == id }
        if (i >= 0) {
            if (entries[i].mine) entries[i] = bump(entries[i], status, at)
        } else {
            early[id] = status to at
        }
    }

    private fun take(e0: Entry) {
        // One handed over again (edited, or given an emoji) takes the place of the one held, its
        // reactions with it; one this thread does not hold (older than what is loaded) is nothing new.
        if (stray(e0, entries.any { it.id == e0.id })) return
        var e = e0
        if (e.role == "divider") live = null                 // a fresh session: whatever it was working on is over (web/tab/tab.js)
        early.remove(e.id)?.let { (s, at) -> e = bump(e, s, at) }
        if (e.mine && e.nonce != null && outbox.removeAll { it.nonce == e.nonce }) Outbox.arrived(key, e.nonce)
        typing = typing - (e.from?.id ?: "")
        val i = entries.indexOfFirst { it.id == e.id }
        if (i >= 0) {
            val was = entries[i]
            entries[i] = e.copy(
                status = higher(was.status, e.status), changed = false, nonce = e.nonce ?: was.nonce, deliveredAt = e.deliveredAt ?: was.deliveredAt, readAt = e.readAt ?: was.readAt,
                // Its own pictures stay drawn from the phone's copies while the thread holds them.
                attachments = e.attachments.mapIndexed { n, a -> was.attachments.getOrNull(n)?.local?.takeIf { a.local == null && was.attachments.size == e.attachments.size }?.let { a.copy(local = it) } ?: a },
            )
        } else {
            insert(e)
            if (!e.mine && e.bubbly) {
                if (silicon) Working.answered(key)
                if (visible && Beetle.foreground) {
                    val me = repo.me.value?.account?.id
                    if (me != null && e.text.contains("@$me")) Feel.mention() else Feel.receive()
                }
            }
            if (!e.mine && e.bubbly && silicon && sentHere) {
                Beetle.prefs.talkedToSilicon = true
                if (!Beetle.prefs.notifyAsked) offerNotifications = true
            }
        }
    }

    private fun insert(e: Entry) {
        val at = e.at.orEmpty()
        var i = entries.size
        while (i > 0 && entries[i - 1].at.orEmpty() > at && at.isNotEmpty()) i--
        entries.add(i, e)
    }

    // ---------- writing ----------

    fun edited(v: TextFieldValue) {
        input = v
        saveDraft()
        suggest()
        if (editing == null && !silicon && v.text.isNotBlank()) {
            val now = System.currentTimeMillis()
            if (now - lastTyping > 3000) { lastTyping = now; typingOut(true) }
        }
    }

    private fun typingOut(on: Boolean) {
        val c = cid ?: return
        viewModelScope.launch { runCatching { api.post("/api/chats/${Api.enc(c)}/typing", json("on" to on)) } }
    }

    /** What is in the composer, kept on the phone. Not a message's words while they are edited: the draft is what comes back after. */
    private fun readDraft() {
        if (editing != null || owner != Beetle.store.current) return
        val state = drafts.state(key)
        otherDraft = state.other
        val d = state.draft ?: Draft()
        if (input.text != d.text) input = TextFieldValue(d.text, TextRange(d.text.length))
        if (reply?.id != d.replyTo) reply = d.replyTo?.let { Reply(id = it, from = Who(name = d.replyFrom.orEmpty()), text = d.replyText.orEmpty()) }
        if (attachments.toList() != d.attachments) { attachments.clear(); attachments.addAll(d.attachments) }
    }

    fun refreshDraft() {
        if (owner == Beetle.store.current && editing == null) DraftSync.sync(key)
    }

    fun flushDraft() {
        if (owner == Beetle.store.current) DraftSync.expedite(key)
    }

    fun resolveDraft(useOther: Boolean) {
        if (owner != Beetle.store.current) return
        val state = drafts.state(key)
        val other = state.other ?: return
        val next = if (useOther) DraftState(other, state.otherVersion)
                   else state.copy(version = state.otherVersion, other = null, otherVersion = "")
        if (!drafts.save(key, next)) { notice = STORAGE; return }
        readDraft()
        DraftSync.sync(key)
    }

    fun saveDraft(): Boolean {
        if (editing != null || owner != Beetle.store.current) return false
        val d = Draft(input.text, reply?.id, reply?.from?.label, reply?.text, attachments.toList())
        val state = drafts.state(key)
        if (state.draft == d.takeUnless { it.isEmpty() }) return true
        if (!drafts.save(key, state.edited(d))) { notice = STORAGE; return false }
        DraftSync.sync(key, soon = !d.isEmpty())
        return true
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
        input = TextFieldValue("")
        attachments.clear()
        pickedFrom.clear()
        reply = null
        suggestions = emptyList()
        saveDraft()
        if (!silicon) typingOut(false)

    }

    /** All groups must be on disk before sending the first one. */
    private fun post(batch: List<Outgoing>): Boolean {
        if (owner != Beetle.store.current || !Outbox.add(key, batch)) { notice = STORAGE; return false }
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
        attachments.add(Attachment(kind = "gif", url = g.url, preview = g.previewUrl, name = g.title.ifBlank { "GIF" }, width = g.width, height = g.height, gif = g))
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
        endEdit()
        if (text == e.text.trim()) return
        // Shown at once, and put back if it did not go.
        fun show(words: String, edited: Boolean) {
            val i = entries.indexOfFirst { it.id == id }
            if (i >= 0) entries[i] = entries[i].copy(text = words, edited = edited)
        }
        show(text, true)
        viewModelScope.launch {
            try {
                val got = api.patch("$base/chat/messages/${Api.enc(code)}", json("text" to text)).decode<Entry>()
                if (got.id == id) take(got)
            } catch (err: ApiError) {
                show(e.text, e.edited)
                notice = err.saying
            }
        }
    }

    private fun setReactions(id: String, reactions: List<Reaction>) {
        val i = entries.indexOfFirst { it.id == id }
        if (i >= 0 && entries[i].reactions != reactions) entries[i] = entries[i].copy(reactions = reactions)
    }

    /** An emoji given to a message beside any the carbon gave before, or one of theirs taken back. Shown at once; put back if Beetle refuses. */
    fun react(id: String, ask: ReactAsk) = viewModelScope.launch {
        val was = entries.firstOrNull { it.id == id }?.reactions ?: return@launch
        val meNow = repo.me.value?.account?.let { Who(id = it.id, name = it.name, uuid = it.uuid, me = true) }
        setReactions(id, reacted(was, ask, meNow))
        try {
            val body = buildMap {
                put("emoji", JsonPrimitive(ask.emoji))
                if (ask.remove) put("remove", JsonPrimitive(true))
                if (!ask.remove && ask.image != null) put("image", JsonPrimitive(ask.image))
            }
            val got = api.put("$base/chat/messages/${Api.enc(id)}/reaction", JsonObject(body)).jsonObject
            setReactions(id, got.arr("reactions")?.let { BeetleJson.decodeFromJsonElement(ListSerializer(Reaction.serializer()), it) }.orEmpty())
        } catch (err: ApiError) {
            setReactions(id, was)
            notice = err.saying
        }
    }

    /** Out of the thread; a reply that quoted it says it is gone, as a thread read again would. */
    private fun drop(id: String) {
        entries.removeAll { it.id == id }
        for (i in entries.indices) entries[i].reply?.takeIf { it.id == id && !it.gone }?.let { entries[i] = entries[i].copy(reply = it.copy(text = "", gone = true)) }
        if (reply?.id == id) cancelReply()
        if (editing?.id == id) endEdit()
    }

    /** Deletes these messages for everyone in the chat (the screen asked first). They leave the thread at once; one Beetle would not delete comes back. */
    fun remove(ids: Collection<String>) = viewModelScope.launch {
        var problem: ApiError? = null
        val going = entries.filter { it.id in ids && it.code != null }
        going.forEach { entries.remove(it) }
        for (e in going) {
            try { api.delete("$base/chat/messages/${Api.enc(e.code!!)}"); drop(e.id) } catch (err: ApiError) {
                problem = problem ?: err
                if (entries.none { it.id == e.id }) insert(e)
            }
        }
        problem?.let { notice = it.saying }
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
        Beetle.scope.launch {
            try {
                val about = withContext(Dispatchers.IO) { Locals.about(context.applicationContext, uri) }
                val file = Locals.copyIn(context.applicationContext, uri, about, repo.features.value.maxBytes)
                val a = withContext(Dispatchers.IO) { Locals.attachment(file, about) }
                if (owner != Beetle.store.current) return@launch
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
        saveDraft()
    }

    /** Out of the composer: its copy leaves the phone. */
    fun removeAttachment(a: Attachment) {
        attachments.remove(a)
        if (saveDraft()) a.local?.let { pickedFrom.remove(it); Locals.forget(Beetle.app, it) }
    }

    // ADTS is a stream of self-contained frames. Even without MediaRecorder.stop(), all
    // complete frames on disk can play. A recorded note is never sent just because the app closed.
    fun voice(file: java.io.File, durationMs: Long, send: Boolean) {
        if (owner != Beetle.store.current) return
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

    fun stop() = viewModelScope.launch {
        try { api.post("$base/chat/stop"); live = null } catch (e: ApiError) { notice = e.saying }
    }

    fun fresh() = viewModelScope.launch {
        try { api.post("$base/chat/fresh"); notice = "${title} starts fresh. The messages stay here."; load() } catch (e: ApiError) { notice = e.saying }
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

    // ---------- "/" and "@" ----------

    fun commands(): List<Command> = buildList {
        val talk = !(problem != null && entries.isEmpty())
        if (silicon && !guest) add(Command("new-session", Ph.NotePencil, "Start fresh, keep messages"))
        add(Command("call", Ph.Phone, "Start a call"))
        if (silicon && live != null) add(Command("stop", Ph.Stop, "Stop the reply"))
        if (silicon && !guest && models().names.size > 1) add(Command("model", Ph.Brain, "Change the model", words = true))
        if (repo.features.value.gifs && talk) add(Command("gif", Ph.Gif, "Add a GIF", words = true))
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
            val all = commands()
            val first = all.filter { it.name.startsWith(q) }
            val rest = all.filter { it !in first && it.name.split('-').any { p -> p.startsWith(q) } }
            show((first + rest).map { Suggestion("command", it.name, "/${it.name}", it.hint, it.icon) })
            return
        }
        val m = Regex("(^|[\\s(])@([\\w:.-]*)$").find(before)
        if (m == null) { suggestions = emptyList(); return }
        val q = m.groupValues[2].lowercase()
        show(mentionsFor(q))
        looking?.cancel()
        if (repo.features.value.people) looking = viewModelScope.launch {
            delay(180)
            runCatching {
                found = api.get("/api/people/search?q=${Api.enc(q.substringAfter(':'))}").decode<PeopleFound>().items
                if (input.text.substring(0, input.selection.start.coerceIn(0, input.text.length)).endsWith("@$q") || q.isEmpty()) show(mentionsFor(q))
            }
        }
    }

    /** The "/" or "@" list opening is felt, lightly, as a tick. */
    private fun show(list: List<Suggestion>) {
        if (suggestions.isEmpty() && list.isNotEmpty()) Feel.tick()
        suggestions = list
    }

    private fun mentionsFor(q: String): List<Suggestion> {
        val me = repo.me.value?.account?.id
        val pool = LinkedHashMap<String, Who>()
        info?.members?.forEach { if (!it.me && it.id != me && !it.deleted) pool[it.id] = it }
        if (silicon) pool[who.id] = who
        found.forEach { if (it.id != me) pool.putIfAbsent(it.id, it) }
        repo.rail.value.items.filter { !it.isGroup && it.id != null }.forEach { pool.putIfAbsent(it.id!!, it.who) }
        return pool.values.filter { w -> q.isEmpty() || w.id.lowercase().contains(q) || w.label.lowercase().split(' ').any { it.startsWith(q) } }
            .take(8).map { Suggestion("mention", it.id, it.label, it.id, who = it) }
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
        found.firstOrNull { it.id == id }?.let { return it }
        repo.me.value?.account?.let { if (it.id == id) return Who(id = it.id, name = it.name, uuid = it.uuid) }
        return null
    }

    private var visible = false

    /** The screen closed because the chat was taken out of the list: said once, so the chat opens again if it is listed again. */
    fun left() { gone = false }

    fun onScreen(on: Boolean, reading: Boolean = false) {
        // A restored scroll position (e.g. rotation) can still point into the earlier pages.
        if (on && !visible && olderPages > 0 && !reading) { startAgain = true; viewModelScope.launch { load() } }
        visible = on
        if (owner != Beetle.store.current) return
        if (on) {
            repo.focus(key, cid)
            Beetle.notifier.clearChat(key)
            readDraft()
            refreshDraft()
        } else {
            // During navigation the next chat can take focus before this composable leaves.
            if (repo.focusedKey == key) repo.focus(null, null)
            flushDraft()
        }
    }

    override fun onCleared() {
        if (owner == Beetle.store.current && repo.focusedKey == key) repo.focus(null, null)
        super.onCleared()
    }

    companion object {
        private const val STORAGE = "Couldn’t save on this phone. Free up space before closing the chat."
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
