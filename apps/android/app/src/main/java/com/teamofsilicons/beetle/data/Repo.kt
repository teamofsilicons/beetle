package com.teamofsilicons.beetle.data


import android.util.Log
import com.teamofsilicons.beetle.conv.Sharing
import com.teamofsilicons.beetle.net.Api
import com.teamofsilicons.beetle.net.ApiError
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import java.util.UUID
import java.util.concurrent.atomic.AtomicLong

/**
 * Everything the app shows that is not one chat: who is signed in, their list of chats, what waits
 * for their answer, their Home, and Beetle's live feed while the app is open (server/feed.js).
 */
class Repo(
    val api: Api,
    private val store: SessionStore,
    private val prefs: Prefs,
    private val drafts: Drafts,
    private val scope: CoroutineScope,
    private val kept: Kept,
) {
    // What Beetle last said, from the phone (data/Kept.kt): the app opens on it at once, and reads the news behind it.
    private val _me = MutableStateFlow<Me?>(if (store.current != null) kept.read("me", Me.serializer())?.takeIf { it.account != null } else null)
    val me: StateFlow<Me?> = _me.asStateFlow()
    private val railRead = AtomicLong()
    private val _rail = MutableStateFlow(_me.value?.let { kept.read("rail", Rail.serializer()) }?.asState() ?: RailState())
    val rail: StateFlow<RailState> = _rail.asStateFlow()
    private val _invitations = MutableStateFlow<List<Invitation>>(emptyList())
    val invitations: StateFlow<List<Invitation>> = _invitations.asStateFlow()
    private val _home = MutableStateFlow<HomeView?>(_me.value?.let { kept.read("home", HomeView.serializer()) })
    val home: StateFlow<HomeView?> = _home.asStateFlow()
    private val _features = MutableStateFlow(_me.value?.let { kept.read("features", Features.serializer()) } ?: Features())
    val features: StateFlow<Features> = _features.asStateFlow()
    private val _silicons = MutableStateFlow<List<SiliconSpec>>(_me.value?.let { kept.read("silicons", ListSerializer(SiliconSpec.serializer())) } ?: emptyList())
    val silicons: StateFlow<List<SiliconSpec>> = _silicons.asStateFlow()

    /** Every event of the feed, for whoever wants it (an open chat, calls). */
    private val _events = MutableSharedFlow<JsonObject>(extraBufferCapacity = 128)
    val events: SharedFlow<JsonObject> = _events.asSharedFlow()

    /** This app's name for its feed, which Beetle uses to know which chat is on screen. */
    val tab = "android-" + UUID.randomUUID().toString().take(8)
    private var feed: Job? = null
    private var onScreen: String? = null

    val signedIn: Boolean get() = store.current != null

    data class RailState(
        val items: List<RailItem> = emptyList(),
        val hidden: List<RailItem> = emptyList(),
        val loaded: Boolean = false,
        val dm: Boolean = false,
        val error: String? = null,
    )

    private fun RailState.chat(key: String) = items.firstOrNull { it.key == key } ?: hidden.firstOrNull { it.key == key }

    // Only the open chat needs the whole draft. A change can be an edit or a clear.
    private fun followDraft(before: RailState) {
        val key = onScreenKey ?: return
        val next = _rail.value.chat(key) ?: return
        if (next.draftChangedSince(before.chat(key))) DraftSync.sync(key, refresh = true)
    }

    /** A direct draft response can beat its own feed event, or arrive while the stream is offline. */
    fun showDraft(key: String, draft: Draft?, version: String) {
        val rail = _rail.value
        val item = rail.chat(key) ?: return
        val next = item.copy(draftPreview = draft?.preview(), draftVersion = version.takeIf { it.isNotEmpty() })
        if (next == item) return
        fun List<RailItem>.updated() = map { if (it.key == key) next else it }
        val fresh = rail.copy(items = rail.items.updated(), hidden = rail.hidden.updated())
        _rail.value = fresh
        kept.write("rail", Rail.serializer(), Rail(dm = fresh.dm, items = fresh.items, hidden = fresh.hidden))
    }

    private fun Rail.asState() = RailState(items = items.inChatOrder(), hidden = hidden, loaded = true, dm = dm)

    /** Reads everything the app opens on: who this is, their chats, Home and silicons. */
    suspend fun load(): Boolean {
        val me = try { api.get("/api/me", Me.serializer()) } catch (e: ApiError) { _rail.update { it.copy(error = e.saying) }; return false }
        if (me.account == null) return false
        _me.value = me
        kept.write("me", Me.serializer(), me)
        scope.launch { loadRail() }
        scope.launch { loadInbox() }
        scope.launch { loadSilicons() }
        scope.launch { runCatching { _features.value = api.get("/api/chat/features", Features.serializer()).also { kept.write("features", Features.serializer(), it) } } }
        if (me.member) scope.launch { loadHome() }
        return true
    }

    suspend fun loadRail() {
        val read = railRead.incrementAndGet()
        val before = _rail.value
        try {
            val response = api.get("/api/rail", Rail.serializer())
            if (read != railRead.get()) return
            val current = _rail.value
            val r = response.reconcile(before, current)
            _rail.value = r.asState()
            followDraft(current)
            kept.write("rail", Rail.serializer(), r)
        } catch (e: ApiError) {
            if (read == railRead.get()) _rail.update { it.copy(loaded = true, error = e.saying) }
        }
    }

    suspend fun loadInbox() {
        runCatching { _invitations.value = api.get("/api/inbox", Inbox.serializer()).invitations }
    }

    suspend fun loadHome(): HomeView? = try {
        api.get("/api/home", HomeView.serializer()).also { _home.value = it; kept.write("home", HomeView.serializer(), it) }
    } catch (e: ApiError) {
        null
    }

    suspend fun loadSilicons() {
        runCatching {
            val items = api.get("/api/silicons").jsonObject["items"] ?: return
            _silicons.value = BeetleJson.decodeFromJsonElement(ListSerializer(SiliconSpec.serializer()), items)
            kept.write("silicons", ListSerializer(SiliconSpec.serializer()), _silicons.value)
        }
    }

    /** The carbon still has to set up their Home (the same test the desktop makes). */
    fun needsHome(): Boolean {
        val me = _me.value ?: return false
        val home = _home.value ?: return false
        val own = _silicons.value.any { it.owner == me.account?.id }
        return me.member && !home.ready && !own
    }

    fun item(key: String): RailItem? = _rail.value.items.firstOrNull { it.key == key }

    /** Someone with the face the list of chats draws, when it has a chat with them alone. */
    fun known(who: Who): Who = who.asKnown(_rail.value.items)

    // ---------- the live feed ----------

    /** Follows the feed while the app is on screen; [stopFeed] when it leaves. */
    fun startFeed() {
        if (feed?.isActive == true || !signedIn) return
        feed = scope.launch {
            api.stream("/api/feed?tab=$tab").collect { ev -> onFeed(ev) }
        }
    }

    fun stopFeed() {
        feed?.cancel()
        feed = null
    }

    private suspend fun onFeed(ev: JsonObject) {
        when (ev.type) {
            "_open" -> {
                onScreenKey?.let { DraftSync.sync(it, refresh = true) }
                onScreen?.let { focusNow(it) }
            }
            "hello" -> { loadRail(); loadInbox() }
            // A silicon sent this phone something, or changed its places or rules.
            "phone" -> com.teamofsilicons.beetle.Beetle.let { b -> b.scope.launch { b.phone.sync() } }
            "rail" -> ev.obj("item")?.let { runCatching { it.decode<RailItem>() }.getOrNull() }?.let { next ->
                val before = _rail.value
                upsert(next.withPreview(item(next.key), ev.bool("stale")))
                if (next.key == onScreenKey) followDraft(before)
            }
            "rail.gone" -> ev.str("key")?.let { k -> _rail.update { s -> s.copy(items = s.items.without(k)) } }
            "rail.hidden" -> ev.arr("items")?.let { list ->
                runCatching { list.decode<List<RailItem>>() }.getOrNull()?.let { hidden ->
                    val before = _rail.value
                    _rail.update { it.copy(hidden = hidden) }
                    followDraft(before)
                }
            }
            "invitations" -> ev.arr("items")?.let { list ->
                _invitations.value = runCatching { BeetleJson.decodeFromJsonElement(ListSerializer(Invitation.serializer()), list) }.getOrDefault(_invitations.value)
            }
            "status" -> {
                val handle = ev.str("handle")
                val state = ev.obj("status")?.str("state")
                if (handle != null) _rail.update { s -> s.copy(items = s.items.map { if (it.handle == handle) it.copy(state = state) else it }) }
            }
            "message" -> {
                // The list's own item arrives as `rail` too; until then the newest line moves the chat up.
                val key = ev.str("key")
                val entry = ev.obj("entry")?.let { runCatching { it.decode<Entry>() }.getOrNull() }
                // One handed over again (edited, or given an emoji) is no arrival: the chat stays where it is.
                if (key != null && entry != null && entry.bubbly && !entry.changed) {
                    _rail.update { s ->
                        val i = s.items.indexOfFirst { it.key == key }
                        if (i < 0) s else {
                            val item = s.items[i]
                            val unread = if (entry.mine || key == onScreenKey) item.unread else item.unread + 1
                            val moved = item.copy(last = Last(text = entry.text.ifBlank { labelOf(entry) }, at = entry.at, from = entry.from, mine = entry.mine), at = entry.at ?: item.at, unread = unread)
                            s.copy(items = s.items.with(moved))
                        }
                    }
                }
            }
        }
        _events.emit(ev)
    }

    private fun upsert(item: RailItem) = _rail.update { s -> s.copy(items = s.items.with(item)) }

    fun pin(key: String, pinned: Boolean, target: String? = null, said: (String) -> Unit) =
        changeRail(key, "pin", json("pinned" to pinned, "target" to target), said)

    fun hide(key: String, hidden: Boolean, said: (String) -> Unit) =
        changeRail(key, "hidden", json("hidden" to hidden), said)

    private fun changeRail(key: String, action: String, body: JsonObject, said: (String) -> Unit) {
        scope.launch {
            try {
                api.put("/api/rail/${Api.enc(key)}/$action", body)
                loadRail()
            } catch (e: ApiError) {
                said(e.saying)
            }
        }
    }

    // ---------- legacy chat requests (data/Requests.kt) ----------

    /** "Continue chat": the chat someone else began stays, as a chat like any other. Shown at once; Beetle answers the item as it now is, and a refusal puts the request back. */
    suspend fun continueChat(item: RailItem) {
        answered(item.key)
        try {
            val now = api.post("/api/rail", json("cid" to item.cid)).decode<RailItem>()
            if (now.key.isNotBlank()) upsert(now)
        } catch (e: ApiError) {
            if (this.item(item.key) != null) upsert(item)
            throw e
        }
    }

    /** "Remove from Beetle": out of the list at once; it does not list itself again. Refused, it is back where it was. */
    suspend fun removeChat(key: String) {
        val was = item(key)
        _rail.update { s -> s.copy(items = s.items.without(key)) }
        try { api.delete("/api/rail/${Api.enc(key)}") } catch (e: ApiError) {
            if (was != null) upsert(was)
            throw e
        }
    }

    /**
     * Mute or unmute a chat: shown the moment it is pressed, put back with Beetle's words ([said]) if it
     * refuses. The feed's `rail` event is the truth after.
     */
    fun mute(key: String, on: Boolean, said: (String) -> Unit = {}) {
        val was = item(key)?.muted ?: return
        if (was == on) return
        _rail.update { s -> s.copy(items = s.items.muted(key, on)) }
        scope.launch {
            try { api.put("/api/rail/${Api.enc(key)}/mute", json("muted" to on)) } catch (e: ApiError) {
                _rail.update { s -> s.copy(items = s.items.muted(key, was)) }
                said(e.saying)
            }
        }
    }

    /** The carbon wrote in the chat: Beetle takes that as the answer to a request, with no call of its own. */
    fun answered(key: String) = _rail.update { s -> s.items.answered(key).let { if (it === s.items) s else s.copy(items = it) } }

    private var onScreenKey: String? = null

    /** Which chat is on screen: Beetle marks what arrives there read, and the phone shows no notification for it. */
    fun focus(key: String?, cid: String?) {
        onScreenKey = key
        onScreen = cid
        if (key != null) _rail.update { s -> s.copy(items = s.items.map { if (it.key == key) it.copy(unread = 0) else it }) }
        scope.launch { focusNow(cid) }
    }

    val focusedKey: String? get() = onScreenKey

    /** Read from outside the chat (a notification's "Mark as read"): the list stops counting it. */
    fun readHere(key: String) = _rail.update { s -> s.copy(items = s.items.map { if (it.key == key) it.copy(unread = 0) else it }) }

    private suspend fun focusNow(cid: String?) {
        runCatching { api.post("/api/feed/$tab/focus", json("cid" to cid)) }
    }

    // ---------- signing in and out ----------

    /** Takes the one-time code Beetle handed back after Silicon Accounts, with this phone's secret half. */
    suspend fun redeem(code: String, verifier: String): Boolean {
        val r = api.post("/api/auth/app/redeem", json("code" to code, "verifier" to verifier)).jsonObject
        val sid = r.str("sid") ?: return false
        store.save(SignIn(base = api.base, sid = sid, accountId = r.obj("account")?.str("id").orEmpty()))
        return load()
    }

    suspend fun signOut() {
        runCatching { api.delete("/api/phone/devices/${prefs.deviceId}") }
        runCatching { api.post("/api/auth/logout") }
        drafts.clearAll()
        forget()
    }

    /** Forgets everything of the sign-in on this phone (it ended, or the carbon signed out). */
    fun forget() {
        stopFeed()
        store.clear()
        prefs.clearForSignOut()
        Sharing.waiting.toList().forEach(Sharing::drop)
        DraftSync.stop()
        kept.clear()
        Outbox.cancel(com.teamofsilicons.beetle.Beetle.app)
        scope.launch(kotlinx.coroutines.Dispatchers.IO) { runCatching { Locals.sweep(com.teamofsilicons.beetle.Beetle.app, drafts.keptFiles()) } }
        _me.value = null
        onScreenKey = null
        onScreen = null
        railRead.incrementAndGet()
        _rail.value = RailState()
        _invitations.value = emptyList()
        _home.value = null
        _silicons.value = emptyList()
    }

    companion object {
        fun labelOf(e: Entry): String {
            val a = e.attachments.firstOrNull() ?: return ""
            return when {
                a.voice -> "Voice note"
                a.kind == "image" -> "Photo"
                a.kind == "gif" -> "GIF"
                a.kind == "video" -> "Video"
                a.kind == "link" -> "Link"
                a.kind == "audio" -> "Audio"
                else -> "File"
            }
        }

        /** Waits and tries again, for reads that may fail while the phone wakes up. */
        suspend fun <T> retrying(times: Int = 3, block: suspend () -> T): T {
            var last: Exception? = null
            repeat(times) { i ->
                try { return block() } catch (e: ApiError) {
                    if (!e.offline && e.status != 503) throw e
                    last = e
                    delay(800L * (i + 1))
                }
            }
            Log.w("Beetle", "Gave up", last)
            throw last!!
        }
    }
}
