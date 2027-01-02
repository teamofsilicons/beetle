package com.teamofsilicons.beetle.data


import android.util.Log
import com.teamofsilicons.beetle.accounts.Seat
import com.teamofsilicons.beetle.conv.Sharing
import com.teamofsilicons.beetle.conv.Shortcuts
import com.teamofsilicons.beetle.feel.Feel
import com.teamofsilicons.beetle.net.Api
import com.teamofsilicons.beetle.net.ApiError
import com.teamofsilicons.beetle.notify.Arrivals
import com.teamofsilicons.beetle.notify.Tellings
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
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import java.util.UUID
import java.util.concurrent.atomic.AtomicLong
import com.teamofsilicons.beetle.org.Orgs
import com.teamofsilicons.beetle.org.Taken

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
    private val seat: Seat,
) {
    // What Beetle last said, from the phone (data/Kept.kt): the app opens on it at once, and reads the news behind it.
    private val _me = MutableStateFlow<Me?>(if (store.current != null) kept.read("me", Me.serializer())?.takeIf { it.account != null } else null)
    val me: StateFlow<Me?> = _me.asStateFlow()
    private val railRead = AtomicLong()
    /** The list as Beetle last said it; [rail] is that with what the carbon changed since ([Changes]). */
    private val said = MutableStateFlow(_me.value?.let { kept.read("rail", Rail.serializer()) }?.asState() ?: RailState())
    private val _rail = MutableStateFlow(Pending.over(said.value, Changes.all.value))
    val rail: StateFlow<RailState> = _rail.asStateFlow()
    /** Which silicons are at work now, whoever it is for. */
    val atWork = AtWork()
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

    private fun list(change: (RailState) -> RailState) { said.update(change); changed() }

    /** A change was made, answered or let go: the list shows it. */
    fun changed() { _rail.value = Pending.over(said.value, Changes.all.value) }

    /** Beetle took a change to the list: it is what Beetle says now, until its own word of it comes. */
    fun took(c: Change) = list { Pending.over(it, listOf(c)) }

    private fun RailState.chat(key: String) = items.firstOrNull { it.key == key } ?: hidden.firstOrNull { it.key == key }

    // Only the open chat needs the whole draft. A change can be an edit or a clear.
    private fun followDraft(before: RailState) {
        val key = onScreenKey ?: return
        val next = _rail.value.chat(key) ?: return
        if (next.draftChangedSince(before.chat(key))) DraftSync.sync(key, refresh = true)
    }

    /** A direct draft response can beat its own feed event, or arrive while the stream is offline. */
    fun showDraft(key: String, draft: Draft?, version: String) {
        val rail = said.value
        val item = rail.chat(key) ?: return
        val next = item.copy(draftPreview = draft?.preview(), draftVersion = version.takeIf { it.isNotEmpty() })
        if (next == item) return
        fun List<RailItem>.updated() = map { if (it.key == key) next else it }
        val fresh = rail.copy(items = rail.items.updated(), hidden = rail.hidden.updated())
        list { fresh }
        kept.write("rail", Rail.serializer(), Rail(dm = fresh.dm, items = fresh.items, hidden = fresh.hidden))
    }

    private fun Rail.asState() = RailState(items = items.inChatOrder(), hidden = hidden, loaded = true, dm = dm)

    /** Who this is, where, and what they may do. Null when Beetle didn't say. */
    suspend fun readMe(): Me? {
        val me = try { api.get("/api/me", Me.serializer()) } catch (e: ApiError) { list { it.copy(error = e.saying) }; return null }
        val account = me.account ?: return null
        com.teamofsilicons.beetle.Beetle.accounts.known(seat, account.id)
        val was = _me.value
        _me.value = me
        if (was?.org?.name != me.org?.name) com.teamofsilicons.beetle.Beetle.accounts.named()
        kept.write("me", Me.serializer(), me)
        com.teamofsilicons.beetle.Beetle.accounts.let { if (me.org?.state == "blocked") it.shut(seat, null) else it.opened(seat) }
        return me
    }

    /** They said how they use Beetle with this account: "individual" or "organization". The other can be had as well, later. */
    suspend fun start(way: String) {
        val got = api.post("/api/me/start", json("as" to way)).decode<Me>()
        // What the choice changed, not all there is about them.
        val me = (_me.value ?: got).copy(start = got.start, space = got.space, org = got.org, can = got.can, homeMade = got.homeMade)
        _me.value = me
        kept.write("me", Me.serializer(), me)
        scope.launch { load() }
        com.teamofsilicons.beetle.Beetle.accounts.read()
    }

    /** Reads everything the app opens on: who this is, their chats, Home and silicons. */
    suspend fun load(): Boolean {
        val me = readMe() ?: return false
        if (!seat.open) return true
        // Everything else says no until the steps are passed; then it is read (trust/Trust.kt, took).
        if (me.trust?.must == true) return true
        scope.launch { loadRail() }
        scope.launch { loadSilicons() }
        scope.launch { com.teamofsilicons.beetle.open.Apps.read() }
        scope.launch { runCatching { _features.value = api.get("/api/chat/features", Features.serializer()).also { kept.write("features", Features.serializer(), it) } } }
        if (me.member || me.can?.home == true) scope.launch { loadHome() }
        return true
    }

    suspend fun loadRail() {
        val read = railRead.incrementAndGet()
        val before = said.value
        try {
            val response = api.get("/api/rail", Rail.serializer())
            if (read != railRead.get()) return
            val current = said.value
            val r = response.reconcile(before, current)
            list { r.asState() }
            followDraft(current)
            kept.write("rail", Rail.serializer(), r)
            com.teamofsilicons.beetle.Beetle.notifier.sweep(response)
            // Who waits in Requests comes with the list: a stranger's chat that Silicon DM holds back, and
            // one that is only not in the list. A Beetle from before that keeps the first kind on its own.
            response.invitations?.let { _invitations.value = it; _inboxRead.value = true } ?: loadInbox()
        } catch (e: ApiError) {
            if (read == railRead.get()) list { it.copy(loaded = true, error = e.saying) }
        }
    }

    /**
     * After the feed was away for a while the list is read anew; where Beetle can't push, the phone tells of what
     * came meanwhile ([before] is what it knew). With push, those have told of it.
     */
    private suspend fun caughtUp(before: RailState) {
        val beetle = com.teamofsilicons.beetle.Beetle
        if (!before.loaded || beetle.phone.pushes) return
        val hush = beetle.here.how != "aloud"
        for ((key, since) in Tellings.news(before.items, said.value.items, onScreenKey.takeIf { beetle.here.looking })) scope.launch { Arrivals.arrived(key, since, hush) }
    }

    private suspend fun loadInbox() {
        runCatching { _invitations.value = api.get("/api/inbox", Inbox.serializer()).invitations; _inboxRead.value = true }
    }

    private val _inboxRead = MutableStateFlow(false)
    /** Whether it is known who waits in Requests: until then a chat that is not in the list may be a stranger's. */
    val inboxRead: StateFlow<Boolean> = _inboxRead.asStateFlow()

    /** They wrote back, which lets a stranger in: no request any more. */
    fun settled(asked: Invitation) = _invitations.update { l -> l.filterNot { it.kind == asked.kind && it.id == asked.id } }

    /**
     * A stranger's request answered, at once: accepted, their chat is one of the list and this answers
     * who may be saved as a contact now; declined, it is gone. Refused, it waits where it was.
     */
    suspend fun answerRequest(asked: Invitation, yes: Boolean): Who? {
        com.teamofsilicons.beetle.count.Count.control(if (yes) "list.accept" else "list.refuse")
        settled(asked)
        try {
            val got = api.post("/api/chat-invitations/request/${Api.enc(asked.id)}/${if (yes) "accept" else "decline"}").jsonObject
            if (yes) loadRail() else asked.cid?.let { cid -> list { s -> s.copy(items = s.items.without("c:$cid")) } }
            return got.obj("contact")?.let { runCatching { it.decode<Who>() }.getOrNull() }
        } catch (e: ApiError) {
            _invitations.update { l -> if (l.any { it.kind == asked.kind && it.id == asked.id }) l else listOf(asked) + l }
            throw e
        }
    }

    /** The Home as it is now; with [refresh], every limit is asked for again. */
    suspend fun readHome(refresh: Boolean = false): HomeView =
        api.get("/api/home" + if (refresh) "?refresh=1" else "", HomeView.serializer()).also { _home.value = it; kept.write("home", HomeView.serializer(), it) }

    suspend fun loadHome(): HomeView? = try { readHome() } catch (e: ApiError) { null }

    suspend fun loadSilicons() {
        runCatching {
            val items = api.get("/api/silicons").jsonObject["items"] ?: return
            _silicons.value = BeetleJson.decodeFromJsonElement(ListSerializer(SiliconSpec.serializer()), items)
            kept.write("silicons", ListSerializer(SiliconSpec.serializer()), _silicons.value)
        }
    }

    /** The step for the Home is done. */
    fun homeMade() { _me.update { it?.copy(homeMade = true) }; scope.launch { readMe() } }

    /** Nothing of theirs can think yet: there is no Home, or no AI account in it. Making the first silicon begins with that. */
    fun noHome(): Boolean {
        val me = _me.value ?: return false
        if (!me.member || _silicons.value.any { me.org != null || it.owner == me.account?.id }) return false
        return me.homeMade == false || _home.value?.ready == false
    }

    fun item(key: String): RailItem? = _rail.value.items.firstOrNull { it.key == key }

    /** Someone with the face the list of chats draws, when it has a chat with them alone. */
    fun known(who: Who): Who = who.asKnown(_rail.value.items)

    // ---------- the live feed ----------

    /** Follows the feed while the app is on screen; [stopFeed] when it leaves. */
    fun startFeed() {
        if (feed?.isActive == true || !seat.open) return
        opened = 0
        feed = scope.launch {
            // `says`: no chat on screen counts as seen until this phone has said who is there (notify/Here.kt).
            // `beside`: what comes for the other accounts on this phone comes with it. There is one stream, however many they are.
            api.stream("/api/feed?tab=$tab&says=1&beside=1", beside = true).collect { ev -> take(ev) }
        }
    }

    fun stopFeed() {
        if (feed == null) return
        feed?.cancel()
        feed = null
        com.teamofsilicons.beetle.Beetle.here.closed()
    }

    /** The accounts beside this one changed: the stream says from now on what comes for those there are. */
    fun feedAnew() { if (feed?.isActive == true) { stopFeed(); startFeed() } }

    private suspend fun take(ev: JsonObject) {
        val whose = ev.str("for")
        // What comes for somebody this phone doesn't know yet waits here until it does: what came after it stays after it.
        val of = com.teamofsilicons.beetle.Beetle.accounts.whose(whose)
        when {
            ev.type == "account.gone" -> of?.let { s -> com.teamofsilicons.beetle.Beetle.accounts.ended(s, ev.str("why") ?: "ended") }
            whose == null || of === seat -> { onFeed(ev); com.teamofsilicons.beetle.Beetle.accounts.heard(seat, ev) }
            else -> of?.let { s -> com.teamofsilicons.beetle.Beetle.accounts.beside(s, ev) }
        }
    }

    /** How often the feed opened since the app last came on screen: from the second time on it was away in between. */
    private var opened = 0

    private suspend fun onFeed(ev: JsonObject) {
        atWork.on(ev)
        when (ev.type) {
            "_open" -> {
                opened++
                com.teamofsilicons.beetle.Beetle.here.opened(tab)
                onScreenKey?.let { DraftSync.sync(it, refresh = true) }
                Outbox.nudge()                       // there is a connection: nothing waits for a better moment
            }
            "hello" -> {
                com.teamofsilicons.beetle.Beetle.here.hello()
                if (onScreen != null) scope.launch { focusNow() }
                SiliconAsks.load()
                val before = said.value
                loadRail()
                if (opened > 1) caughtUp(before)
            }
            // Which of their devices sounds now: this one, or one they are using instead.
            // What they may do, or the organization, is another: pages show and hide by it.
            "me" -> { scope.launch { load() }; Orgs.changed("me") }
            // Something of the organization is another: a page that shows it reads it again.
            "org" -> ev.str("change")?.let { Orgs.changed(it) }
            "accounts" -> com.teamofsilicons.beetle.Beetle.accounts.read()
            "trust", "act", "report", "blocks", "my_data" -> seat.inside { com.teamofsilicons.beetle.trust.Trust.now.heard(ev.type) }
            // What is celebrated was closed elsewhere, chosen differently, or switched off.
            "today" -> seat.inside { com.teamofsilicons.beetle.today.Today.now.changed() }
            "notify" -> com.teamofsilicons.beetle.Beetle.accounts.loud(seat, ev)
            "attention" -> com.teamofsilicons.beetle.Beetle.here.attention(ev.str("how"))
            // A silicon sent this phone something, or changed its places or rules.
            "phone" -> com.teamofsilicons.beetle.Beetle.let { b -> b.scope.launch { b.phone.sync() } }
            // A silicon asked for a new silicon, or one of those was answered.
            "silicon-requests" -> { SiliconAsks.load(); Orgs.changed("requests") }
            // Something changed in what silicons do on the carbon's computers.
            "computer" -> com.teamofsilicons.beetle.Beetle.computers.changed()
            "rail" -> ev.obj("item")?.let { runCatching { it.decode<RailItem>() }.getOrNull() }?.let { next ->
                val before = _rail.value
                upsert(next.withPreview(item(next.key), ev.bool("stale")))
                if (next.key == onScreenKey) followDraft(before)
                if (!ev.bool("stale")) com.teamofsilicons.beetle.Beetle.notifier.readElsewhere(next)
            }
            "rail.gone" -> ev.str("key")?.let { k ->
                val org = me.value?.org
                val name = item(k)?.title
                if (org != null && name != null && k == onScreenKey && k.startsWith("s:")) scope.launch { Taken.look(k, name, org.title, api) }
                list { s -> s.copy(items = s.items.without(k)) }
                com.teamofsilicons.beetle.Beetle.notifier.clearChat(k)
            }
            "rail.hidden" -> ev.arr("items")?.let { list ->
                runCatching { list.decode<List<RailItem>>() }.getOrNull()?.let { hidden ->
                    val before = _rail.value
                    list { it.copy(hidden = hidden) }
                    followDraft(before)
                }
            }
            "invitations" -> ev.arr("items")?.let { list ->
                _invitations.value = runCatching { BeetleJson.decodeFromJsonElement(ListSerializer(Invitation.serializer()), list) }.getOrDefault(_invitations.value)
            }
            "status" -> {
                val handle = ev.str("handle")
                val state = ev.obj("status")?.str("state")
                if (handle != null) list { s -> s.copy(items = s.items.map { if (it.handle == handle) it.copy(state = state) else it }) }
            }
            "message" -> {
                // The list's own item arrives as `rail` too; until then the newest line moves the chat up.
                val key = ev.str("key")
                val entry = ev.obj("entry")?.let { runCatching { it.decode<Entry>() }.getOrNull() }
                val here = com.teamofsilicons.beetle.Beetle.here
                val open = key != null && key == onScreenKey && here.looking
                // Seen as it came: on screen in front of them, here or on another device. One open here that nobody
                // has touched for a while is not, and stays unread until they are back at it.
                val seen = Tellings.seen(ev.bool("seen"), open, here.told)
                // One handed over again (edited, or given an emoji) is no arrival: the chat stays where it is.
                if (key != null && entry != null && entry.bubbly && !entry.changed) {
                    list { s ->
                        val i = s.items.indexOfFirst { it.key == key }
                        if (i < 0) s else {
                            val item = s.items[i]
                            val unread = if (entry.mine || seen) item.unread else item.unread + 1
                            val moved = item.copy(last = Last(text = entry.text.ifBlank { labelOf(entry) }, at = entry.at, from = entry.from, mine = entry.mine), at = entry.at ?: item.at, unread = unread)
                            s.copy(items = s.items.with(moved))
                        }
                    }
                    if (Tellings.softly(open, seen, entry.mine, here.how) && com.teamofsilicons.beetle.Beetle.notifier.sounds()) Feel.unseen()
                }
                // Its words are followed where it is the newest line, though.
                else if (key != null && entry != null && entry.changed && entry.at != null) list { s ->
                    s.copy(items = s.items.map { i ->
                        val last = i.last
                        if (i.key != key || last == null || last.at != entry.at || last.mine != entry.mine) i
                        else i.copy(last = last.copy(text = entry.text.ifBlank { labelOf(entry) }.ifBlank { last.text }))
                    })
                }
            }
        }
        _events.emit(ev)
    }

    private fun upsert(item: RailItem) = list { s -> s.copy(items = s.items.with(item)) }

    // Shown the moment they are pressed, and sent behind that, connection or not (data/Changes.kt).
    fun pin(key: String, pinned: Boolean, target: String? = null) = com.teamofsilicons.beetle.count.Count.control(if (target == null) "list.pin" else "list.move").let { Changes.add(Change(key = key, kind = Change.CHAT_PIN, on = pinned, text = target)) }

    fun hide(key: String, hidden: Boolean) { if (hidden) com.teamofsilicons.beetle.count.Count.control("list.hide"); Changes.add(Change(key = key, kind = Change.CHAT_HIDE, on = hidden)) }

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
        val was = said.value.items.firstOrNull { it.key == key }
        list { s -> s.copy(items = s.items.without(key)) }
        try { api.delete("/api/rail/${Api.enc(key)}") } catch (e: ApiError) {
            if (was != null) upsert(was)
            throw e
        }
    }

    /** Mute or unmute a chat. The feed's `rail` event is the truth after. */
    fun mute(key: String, on: Boolean) { if (item(key)?.muted != on) com.teamofsilicons.beetle.count.Count.control("list.mute"); if (item(key)?.muted != on) Changes.add(Change(key = key, kind = Change.CHAT_MUTE, on = on)) }

    /** The carbon wrote in the chat: Beetle takes that as the answer to a request, with no call of its own. */
    fun answered(key: String) = list { s -> s.items.answered(key).let { if (it === s.items) s else s.copy(items = it) } }

    private var onScreenKey: String? = null

    /** Which chat is on screen: Beetle marks what arrives there read, and the phone shows no notification for it. */
    fun focus(key: String?, cid: String?) {
        onScreenKey = key
        onScreen = cid
        if (key != null && com.teamofsilicons.beetle.Beetle.here.looking) readHere(key)
        scope.launch { focusNow() }
    }

    /** The phone was locked, or another app came ([on] false): what arrives in the chat left open is not read until they are back. */
    fun looking(on: Boolean) {
        val key = onScreenKey ?: return
        if (on) { readHere(key); com.teamofsilicons.beetle.Beetle.notifier.clearChat(key) }
        scope.launch { focusNow() }
    }

    val focusedKey: String? get() = onScreenKey

    /** Read from outside the chat (a notification's "Mark as read"): the list stops counting it. */
    fun readHere(key: String) = list { s -> s.copy(items = s.items.map { if (it.key == key) it.copy(unread = 0) else it }) }

    private val focusing = Mutex()

    /** Says the chat in front of them as it is when it is said: one word after the other, so the last one is what holds. */
    private suspend fun focusNow() {
        // That they are here comes first: a chat left open at an empty desk is taken as read otherwise.
        if (onScreen != null && com.teamofsilicons.beetle.Beetle.here.looking) com.teamofsilicons.beetle.Beetle.here.settled()
        focusing.withLock { runCatching { api.post("/api/feed/$tab/focus", json("cid" to onScreen.takeIf { com.teamofsilicons.beetle.Beetle.here.looking })) } }
    }

    /** Forgets everything of this account on this phone: it ended, or the carbon signed out (data/Accounts.kt). The others keep theirs. */
    fun forget() {
        stopFeed()
        store.clear()
        prefs.clearForSignOut()
        Sharing.forget()
        Shortcuts.clear(com.teamofsilicons.beetle.Beetle.app)
        DraftSync.stop()
        kept.clear()
        Outbox.cancel(com.teamofsilicons.beetle.Beetle.app)
        // However it ended, nothing of theirs stays in the shade or on the lock screen, and nothing of theirs is followed from there.
        com.teamofsilicons.beetle.live.Working.forget(com.teamofsilicons.beetle.Beetle.app)
        com.teamofsilicons.beetle.Beetle.notifier.clearAll()
        com.teamofsilicons.beetle.Beetle.always.launch(kotlinx.coroutines.Dispatchers.IO) { runCatching { Locals.sweep(com.teamofsilicons.beetle.Beetle.app, drafts.keptFiles()) } }
        _me.value = null
        onScreenKey = null
        onScreen = null
        railRead.incrementAndGet()
        list { RailState() }
        atWork.forget()
        People.clear()
        _invitations.value = emptyList()
        SiliconAsks.forget()
        _inboxRead.value = false
        com.teamofsilicons.beetle.open.Apps.forget()
        _home.value = null
        _silicons.value = emptyList()
    }

    companion object {
        fun labelOf(e: Entry): String {
            val a = e.attachments.firstOrNull() ?: return ""
            return when {
                a.voice -> "Voice note"
                a.sticker != null -> a.name.ifBlank { "Sticker" }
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
