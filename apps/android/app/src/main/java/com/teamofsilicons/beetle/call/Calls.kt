package com.teamofsilicons.beetle.call

import android.Manifest
import android.app.Application
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.telecom.DisconnectCause
import androidx.core.content.ContextCompat
import androidx.core.net.toUri
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.accounts.Seat
import com.teamofsilicons.beetle.accounts.own
import com.teamofsilicons.beetle.data.CallAdded
import com.teamofsilicons.beetle.data.CallAvailable
import com.teamofsilicons.beetle.data.CallDevice
import com.teamofsilicons.beetle.data.CallDevices
import com.teamofsilicons.beetle.data.CallOffer
import com.teamofsilicons.beetle.data.CallRead
import com.teamofsilicons.beetle.data.GroupCall
import com.teamofsilicons.beetle.data.MediaAgain
import com.teamofsilicons.beetle.data.MediaGrant
import com.teamofsilicons.beetle.data.OnCall
import com.teamofsilicons.beetle.data.PlacedCall
import com.teamofsilicons.beetle.data.RingAccount
import com.teamofsilicons.beetle.data.RingCall
import com.teamofsilicons.beetle.data.Ringing
import com.teamofsilicons.beetle.data.Who
import com.teamofsilicons.beetle.data.arr
import com.teamofsilicons.beetle.data.bool
import com.teamofsilicons.beetle.data.decode
import com.teamofsilicons.beetle.data.json
import com.teamofsilicons.beetle.data.obj
import com.teamofsilicons.beetle.data.str
import com.teamofsilicons.beetle.data.type
import com.teamofsilicons.beetle.net.Api
import com.teamofsilicons.beetle.net.ApiError
import com.teamofsilicons.beetle.open.Apps
import com.teamofsilicons.beetle.phone.phoneName
import com.teamofsilicons.beetle.ui.SignInFlow
import com.teamofsilicons.beetle.ui.Told
import com.teamofsilicons.beetle.ui.When
import io.livekit.android.events.DisconnectReason
import io.livekit.android.renderer.TextureViewRenderer
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonObject
import java.util.UUID

/** Where a call is, as its screen says it. */
enum class Phase { Starting, Ringing, Joining, On, Voicemail, Over }

/** The call on this phone, as its screen and notification show it. */
data class CallUi(
    val key: String?,
    val title: String,
    val who: Who,
    val group: Boolean,
    val incoming: Boolean = false,
    val ringid: String? = null,
    val phase: Phase = Phase.Starting,
    val words: String = "Calling…",
    val answeredAt: Long? = null,
    val joined: Boolean = false,
    val muted: Boolean = false,
    val note: String? = null,
    /** Who else is on a call of several (Adding.kt). */
    val people: List<Face> = emptyList(),
    /** The ids of everybody on it or being rung: they can't be added. */
    val there: Set<String> = emptySet(),
    /** Another call has the phone: this one waits. */
    val held: Boolean = false,
    /** A video call, as it was placed or as Ring says. */
    val video: Boolean = false,
) {
    val over: Boolean get() = phase == Phase.Over
}

/**
 * Silicon Ring calls from Beetle (as the desktop's call screen makes them, web/tabhost.js): placing
 * one to a silicon, a person or a group, answering one, its audio, and ending it. Beetle passes each
 * request on to Ring; Ring says how the call goes, read every second and a half while it is on. The phone has one
 * call at a time, for one of the accounts on it ([seat]); what rings or goes on elsewhere is heard of for all of them.
 */
class Calls(private val app: Application) {
    /** The account of the call here: the one it was placed from, or that it rang. */
    var seat: Seat = Beetle.accounts.now.value
        private set
    private val api: Api get() = seat.api
    private val scope: CoroutineScope get() = seat.scope
    private fun String.isOf(s: Seat) = this == s.id || Beetle.accounts.of(this) === s
    private fun whose(account: String): Seat = Beetle.accounts.of(account) ?: Beetle.seat
    private val client get() = Beetle.prefs.callClient
    private val _now = MutableStateFlow<CallUi?>(null)
    val now: StateFlow<CallUi?> = _now.asStateFlow()

    /** Calls ringing this carbon now, newest last. */
    private val _ringing = MutableStateFlow<List<Ringing>>(emptyList())
    val ringing: StateFlow<List<Ringing>> = _ringing.asStateFlow()

    val busy: Boolean get() = _now.value?.over == false

    private val media = CallMedia(app, Beetle.always) { why -> scope.launch { val g = gen; if (why == DisconnectReason.PARTICIPANT_REMOVED) look(g); rejoin(g) } }
    val speaker: StateFlow<Boolean> get() = media.speaker
    val camera = CallCamera(app, Beetle.always, media, { seat }) { val g = gen; scope.launch { if (alive(g)) look(g) } }
    private val tones = Tones()
    private val ringer = Ringer(app)
    private val phone = SystemPhone(app, Beetle.always, Heard())
    /** What Android calls the call on now. */
    private var phoneId = ""

    /** Calls this carbon is on, on whichever of their devices, as Beetle says. */
    private val _on = MutableStateFlow<List<OnCall>>(emptyList())
    /** Calls let go of on this phone since Beetle started: what Beetle still says of them is a moment old. */
    private val over = HashSet<String>()
    /** The one that can be moved here, or gone back to. */
    val away: Flow<OnCall?> = combine(_on, _now, Beetle.accounts.now) { on, now, seat -> elsewhere(on.sortedByDescending { it.account.isOf(seat) }, client, now != null && !now.over, over) }.distinctUntilChanged()

    /** Calls of theirs, on another device, that ask to come to this phone; newest last. */
    private val _offers = MutableStateFlow<List<CallOffer>>(emptyList())
    val offers: StateFlow<List<CallOffer>> = _offers.asStateFlow()

    /** Calls that go on in a group without them, which they can come onto. */
    private val _open by own { MutableStateFlow<List<GroupCall>>(emptyList()) }
    val open: StateFlow<List<GroupCall>> get() = _open.asStateFlow()

    /** Where the call here can be sent. */
    private val _places = MutableStateFlow(Places())
    val places: StateFlow<Places> = _places.asStateFlow()

    /** The device asked to take the call here, until it does. */
    data class Sent(val to: String)
    private val _sent = MutableStateFlow<Sent?>(null)
    val sent: StateFlow<Sent?> = _sent.asStateFlow()

    /** What the carbon agreed to before calls, on this phone. */
    val notice: CallNotice get() = noticeOf(Beetle.seat)
    /** Agreed to for one account, it isn't agreed to for another. */
    fun noticeOf(s: Seat) = CallNotice(s.prefs) { s.id.ifBlank { null } ?: s.me?.account?.id }

    /** Chats a video call can be placed to, as Beetle last said, by key. */
    private val _video by own { MutableStateFlow<Map<String, Boolean>>(emptyMap()) }
    val video: StateFlow<Map<String, Boolean>> get() = _video.asStateFlow()
    private val videoAsked by own { HashMap<String, Long>() }

    /** Each call placed or answered here is a generation; what an older one still does is dropped. */
    private var gen = 0
    private var call: RingCall? = null
    private var self: RingAccount? = null
    /** What the call went by as it began, unless it is a chat's own. */
    private var began: CallTitle? = null
    /** Those being added: Beetle has not answered yet. And those it rang, by invitation, until it is known whether they came. */
    private var coming: List<Who> = emptyList()
    private val added = HashMap<String, Who>()
    /** Counts what was done to the call from here: a reading of it asked for before that is older. */
    private var answers = 0
    private var invitation: String? = null
    private var rejoining = false
    private var lost = false
    private var tries = 0
    private var joinedAt = 0L
    /** The carbon chose where the sound goes: video doesn't change it. */
    private var routed = false
    private var loudIn: Phase? = null
    private var passing: Job? = null
    /** A call to a chat with people being placed (its stop route and key): hanging up before Beetle answers stops it ringing more. */
    @Volatile private var placing: Pair<String, String>? = null

    init {
        Beetle.always.launch { Beetle.accounts.events.collect { (s, ev) -> s.inside { onFeed(s, ev) } } }
        // With a picture to look at, nobody holds the phone to their ear.
        Beetle.always.launch { camera.sight.collect { if (it.any || it.sharing) loud() } }
    }

    /** [s] was signed out of this phone: none of its calls are theirs any more. */
    fun forget(s: Seat) = s.inside {
        if (busy && seat === s) end()             // the microphone doesn't stay in a call on a phone that is signed out
        _on.update { l -> l.filterNot { it.account.isOf(s) } }
        _ringing.value.filter { it.account.isOf(s) }.forEach { gone(it.ringid) }
        _offers.value.filter { it.account.isOf(s) }.forEach { offerGone(it.ringid) }
    }

    /** Whether calls coming in ring in Beetle on this phone: they do, unless the carbon turned that off here. */
    val ringsHere: Boolean get() = ringsHere(Beetle.prefs.ringHere)

    private fun asks(s: Seat) = CallAsks(client, phoneName, noticeOf(s))

    /** A headset's button, a car, a watch, or another call, by way of Android. */
    private inner class Heard : SystemPhone.Told {
        override fun answered(id: String) {
            val r = _ringing.value.firstOrNull { it.ringid == id } ?: return
            // Nothing can be asked there: a yes to the older notice is enough for the sound, and silicons don't see then.
            val may = noticeOf(whose(r.account)).let { it.agreed || it.before } && ContextCompat.checkSelfPermission(app, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
            // With sound only: a button that can't be seen never opens the camera.
            if (may) answer(r)
            // What a call needs first is asked on its screen.
            runCatching { app.startActivity((if (may) CallActivity.show(app) else CallActivity.answer(app, r)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
        }
        override fun ended(id: String) { if (id == phoneId && busy) end() else if (_ringing.value.any { it.ringid == id }) decline(id) }
        override fun held(id: String, held: Boolean) { if (id == phoneId) hold(held) }
        override fun muted(id: String, muted: Boolean) { if (id == phoneId && _now.value?.muted != muted) setMuted(muted) }
        override fun speaker(id: String, on: Boolean) { if (id == phoneId) media.speakerIs(on) }
    }

    // ---------- calls coming in ----------

    private fun onFeed(s: Seat, ev: JsonObject) {
        when (ev.type) {
            "calls" -> {
                val list = ev.arr("ringing")?.mapNotNull { runCatching { it.decode<Ringing>() }.getOrNull() }.orEmpty()
                val ids = list.map { it.ringid }.toSet()
                _ringing.value.filter { it.account.isOf(s) && it.ringid !in ids }.forEach { gone(it.ringid) }
                list.forEach { ringIn(it) }
                on(s, ev)
                open(s, ev)
                // The whole set, on every new connection: what is over meanwhile goes.
                val asked = ev.arr("offers")?.mapNotNull { runCatching { it.decode<CallOffer>() }.getOrNull() }.orEmpty()
                _offers.value.filter { o -> o.account.isOf(s) && asked.none { it.ringid == o.ringid } }.forEach { offerGone(it.ringid) }
                asked.forEach { offerIn(it) }
            }
            "call.on" -> on(s, ev)
            "call.open" -> open(s, ev)
            "call.ring" -> ev.obj("call")?.let { runCatching { it.decode<Ringing>() }.getOrNull() }?.let { ringIn(it) }
            "call.gone" -> ev.str("ringid")?.let { id -> if (_ringing.value.none { it.ringid == id && !it.account.isOf(s) }) gone(id) }
            // Another of their devices has it now. The call goes on there, so it is let go of here, never left.
            "call.moved" -> {
                val id = ev.str("ringid")
                if (id != null && id == _now.value?.ringid && busy && ev.str("client") != client) finish(movedTo(ev.obj("to")?.str("name") ?: ev.str("device")))
            }
            "call.offer" -> ev.obj("offer")?.let { runCatching { it.decode<CallOffer>() }.getOrNull() }?.let { o ->
                // The call here, sent from here or from another of their devices: it waits for that one.
                if (o.ringid == _now.value?.ringid && busy) _sent.value = Sent(nameOf(o.to?.name, o.to?.app))
                else if (ev.bool("here")) offerIn(o)
            }
            "call.offer.gone" -> ev.str("ringid")?.let { offerGone(it, ev.str("reason")) }
        }
    }

    private fun on(s: Seat, ev: JsonObject) {
        val its = ev.arr("on")?.mapNotNull { runCatching { it.decode<OnCall>() }.getOrNull()?.copy(account = s.id) }.orEmpty()
        _on.update { l -> l.filterNot { it.account.isOf(s) } + its }
    }

    private fun open(s: Seat, ev: JsonObject) {
        _open.value = ev.arr("open")?.mapNotNull { runCatching { it.decode<GroupCall>() }.getOrNull()?.copy(account = s.id) }?.filter { it.ringid.isNotBlank() && it.cid.isNotBlank() }.orEmpty()
    }

    /** The one that goes on in the chat [key] of this account without them. */
    fun going(key: String): GroupCall? = _open.value.firstOrNull { it.key == key }

    /** A call rings this carbon (the feed while Beetle is open, push otherwise), in the account that is worked for. */
    fun ringIn(said: Ringing) {
        val s = Beetle.seat
        val r = said.copy(account = s.id)
        if (r.ringid.isBlank() || r.ringid == _now.value?.ringid) return
        val known = _ringing.value.firstOrNull { it.ringid == r.ringid }
        // It rings two of their accounts: once is enough, in the first.
        if (known != null && known.account != r.account) return
        _ringing.update { list -> list.filterNot { it.ringid == r.ringid } + r }
        if (known != null) {
            // It became a video call while it rang (or rings someone more): the screen follows by itself, a notification is told.
            if (ringsHere && known.copy(expiresInMs = null) != r.copy(expiresInMs = null)) s.notifier.incomingCallChanged(r)
            return
        }
        // Ring stops a ring after a minute and says so; it goes by itself too, in case that word is lost.
        val left = r.expiresInMs?.takeIf { it > 0 }?.coerceAtMost(120_000) ?: 60_000
        s.scope.launch { delay(left + 3_000); gone(r.ringid) }
        if (ringsHere) ring(r)
    }

    private fun ring(r: Ringing) {
        phone.begin(r.ringid, r.from.label, incoming = true, video = r.video == true)
        if (Beetle.foreground && !busy) {
            ringer.ring()
            runCatching { app.startActivity(CallActivity.incoming(app, r).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
        } else {
            whose(r.account).notifier.incomingCall(r)
        }
    }

    /** The ringing screen was left: what still rings goes on in notifications, where it can be answered or declined. */
    fun leftRinging() {
        if (busy) return
        ringer.stop()
        _ringing.value.forEach { r -> whose(r.account).let { s -> if (ringsHere(s.prefs.ringHere)) s.notifier.incomingCallLeft(r) } }
    }

    /** Keeps a call ringing here in mind without ringing again (a call opened from its notification). */
    fun remember(r: Ringing) {
        if (r.ringid.isBlank() || _ringing.value.any { it.ringid == r.ringid }) return
        _ringing.update { it + r }
    }

    /** A call stopped ringing here: answered or declined elsewhere, given up, or missed. */
    fun gone(ringid: String) {
        val s = _ringing.value.firstOrNull { it.ringid == ringid }?.let { whose(it.account) } ?: Beetle.seat
        _ringing.update { l -> l.filterNot { it.ringid == ringid } }
        if (_ringing.value.isEmpty()) ringer.stop()
        s.notifier.cancelCall(ringid)
        if (ringid != phoneId || !busy) phone.end(ringid, DisconnectCause.REMOTE)
    }

    fun decline(ringid: String, invitation: String? = null) {
        com.teamofsilicons.beetle.count.Count.control("call.decline")
        val r = _ringing.value.firstOrNull { it.ringid == ringid }
        val inv = invitation ?: r?.invitation
        val s = r?.let { whose(it.account) } ?: Beetle.seat
        phone.end(ringid, DisconnectCause.REJECTED)
        s.inside { gone(ringid) }
        s.scope.launch { runCatching { s.api.post("/api/calls/${Api.enc(ringid)}/decline", json("invitation" to inv)) } }
    }

    /** Answers a call ringing here, [video]: with their own camera on. A call on now ends, as "End and answer" does on a phone. */
    fun answer(r: Ringing, video: Boolean = false) {
        com.teamofsilicons.beetle.count.Count.control(if (video) "call.answer_video" else "call.answer")
        val ringid = r.ringid
        val inv = r.invitation ?: _ringing.value.firstOrNull { it.ringid == ringid }?.invitation
        val s = whose(r.account)
        ringer.stop()
        s.notifier.cancelCall(ringid)
        _ringing.update { l -> l.filterNot { it.ringid == ringid } }
        if (busy) end()
        seat = s
        this.invitation = inv
        phoneId = ringid
        phone.begin(ringid, r.from.label, incoming = true, video = r.video == true)
        phone.answer(ringid, video)
        start(CallUi(key = null, title = r.from.label, who = r.from, group = r.group, incoming = true, ringid = ringid, phase = Phase.Joining, words = "Joining…", video = r.video == true), camera = video) {
            s.api.post("/api/calls/${Api.enc(ringid)}/answer", asks(s).answer(inv)).decode<PlacedCall>()
        }
    }

    /**
     * Takes a call they are on elsewhere to this phone: the device that had it lets go of it, and the
     * call goes on, muted and with the camera on as it was there. A call on now ends first.
     */
    fun move(c: OnCall) {
        if (busy && _now.value?.ringid == c.ringid) return
        if (busy) end()
        val s = whose(c.account)
        seat = s
        over.remove(c.ringid)
        invitation = null
        phoneId = c.ringid
        phone.begin(c.ringid, c.with.label, incoming = false, video = c.video == true)
        start(CallUi(key = null, title = c.with.label, who = c.with, group = c.group, ringid = c.ringid, phase = Phase.Joining, words = "Moving the call here…", video = c.video == true)) {
            s.api.post("/api/calls/${Api.enc(c.ringid)}/media", asks(s).media(take = true)).decode<PlacedCall>()
        }
    }

    /** Comes onto a group's call that goes on without them, as they are: nobody is rung. */
    fun join(c: GroupCall, title: String, who: Who, video: Boolean = false) {
        if (busy) return
        val s = whose(c.account)
        seat = s
        over.remove(c.ringid)
        invitation = null
        phoneId = c.ringid
        phone.begin(c.ringid, title.ifBlank { who.label }, incoming = false, video = video)
        start(CallUi(key = c.key, title = title, who = who, group = true, ringid = c.ringid, phase = Phase.Joining, words = "Joining…", video = video || c.video == true), camera = video) {
            s.api.post("/api/calls/${Api.enc(c.ringid)}/join", asks(s).media()).decode<PlacedCall>()
        }
    }

    // ---------- between their devices ----------

    /** A call of theirs on another device asks to come here (the feed while Beetle is open, push otherwise). It never rings: it is they who asked. */
    fun offerIn(said: CallOffer) {
        val s = Beetle.seat
        val o = said.copy(account = s.id)
        if (o.ringid.isBlank() || (busy && o.ringid == _now.value?.ringid)) return
        val asked = o.copy(with = s.repo.known(o.with))
        _offers.update { l -> l.filterNot { it.ringid == o.ringid } + asked }
        s.scope.launch { delay(offerLasts(o.expiresInMs)); if (_offers.value.any { it === asked }) offerGone(o.ringid) }
        if (!asking) s.notifier.callOffer(asked)
    }

    /** Taken, turned down, taken back, over, or after a minute. The device that sent the call hears what became of it. */
    fun offerGone(ringid: String, reason: String? = null) {
        taking(ringid)
        val was = _sent.value
        if (was == null || ringid != _now.value?.ringid) return
        _sent.value = null
        notTaken(reason, was.to)?.let { pass(it) }
    }

    /** They take it: nothing asks any more, while the call comes. */
    fun taking(ringid: String) {
        val s = offeredTo(ringid)
        _offers.update { l -> l.filterNot { it.ringid == ringid } }
        s.notifier.cancelCallOffer(ringid)
    }

    private fun offeredTo(ringid: String): Seat = _offers.value.firstOrNull { it.ringid == ringid }?.let { whose(it.account) } ?: Beetle.seat

    /** "Not here". */
    fun refuse(ringid: String) {
        val s = offeredTo(ringid)
        offerGone(ringid)
        s.scope.launch { runCatching { s.api.delete("/api/calls/${Api.enc(ringid)}/send") } }
    }

    private var asking = false
    /** The page of Beetle's that asks about offers is the one they use, or not any more: what still asks then goes on asking in a notification. */
    fun asksHere(on: Boolean) {
        if (asking == on) return
        asking = on
        _offers.value.forEach { o -> whose(o.account).notifier.let { if (on) it.cancelCallOffer(o.ringid) else it.callOffer(o) } }
    }

    /** Asks which of their devices the call here can go to. */
    fun lookForPlaces() {
        val g = gen
        scope.launch {
            val got = try { api.get("/api/calls/devices").decode<CallDevices>().devices } catch (_: ApiError) { return@launch }   // as it was: asked again in a while
            if (alive(g)) _places.value = placesOf(got, ringAppHere(app))
        }
    }

    /** Asks [d] to take the call. It stays here until that one does. */
    fun send(d: CallDevice) {
        val ringid = call?.ringid ?: return
        val mine = Sent(nameOf(d.name, d.app))
        _sent.value = mine
        scope.launch {
            try {
                api.post("/api/calls/${Api.enc(ringid)}/send", json("device" to d.id))
            } catch (e: ApiError) {
                if (_sent.value === mine) { _sent.value = null; pass(listOfNotNull(e.message, e.hint).joinToString(" ")) }
                lookForPlaces()
            }
        }
    }

    fun takeBack() {
        val ringid = call?.ringid ?: return
        _sent.value = null
        scope.launch { runCatching { api.delete("/api/calls/${Api.enc(ringid)}/send") } }
    }

    /** Goes on with the call in Silicon Ring's own app on this phone, which asks for it there. */
    fun openInRing(context: Context) {
        val ringid = call?.ringid ?: return
        val open = { runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, "$RING_PACKAGE:/call/${android.net.Uri.encode(ringid)}".toUri()).setPackage(RING_PACKAGE).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }.isSuccess }
        val ring = _places.value.ring
        if (ring != null) send(ring)
        if (!open()) pass("Silicon Ring could not be opened.")
    }

    private fun pathOf(key: String) = if (key.startsWith("s:")) "/api/silicons/${Api.enc(key.removePrefix("s:"))}" else "/api/chats/${Api.enc(key.removePrefix("c:"))}"

    /** Whether calls can be placed to [key], and with video. "silicon_video": this app can show what silicons see, whether or not the carbon agreed to it yet. */
    private suspend fun available(key: String, api: Api) = api.get("${pathOf(key)}/call?silicon_video=1").decode<CallAvailable>()

    /** Whether a video call can be placed to [key]: Beetle is asked once in a while. */
    fun askVideo(key: String) {
        if (!(key.startsWith("s:") || key.startsWith("c:")) || System.currentTimeMillis() - (videoAsked[key] ?: 0) < 600_000) return
        videoAsked[key] = System.currentTimeMillis()
        Beetle.scope.launch {
            val got = try { available(key, Beetle.api) } catch (_: ApiError) { videoAsked.remove(key); return@launch }
            _video.update { it + (key to got.films) }
        }
    }

    // ---------- calls placed ----------

    /** Calls the chat [key]: a silicon here (`s:`), or the people of a chat (`c:`), one or several. [video]: with the carbon's camera on. */
    fun place(key: String, title: String, who: Who, group: Boolean, video: Boolean = false) {
        if (busy) return
        val s = Beetle.seat
        seat = s
        val at = pathOf(key)
        val callKey = UUID.randomUUID().toString()
        invitation = null
        phoneId = callKey
        phone.begin(callKey, title.ifBlank { who.label }, incoming = false, video = video)
        start(CallUi(key = key, title = title, who = who, group = group, video = video), camera = video) {
            val info = available(key, s.api)
            if (!info.available) {
                val viaInterface = s.repo.me.value?.host?.viaInterface == true
                throw ApiError(409, "ring_unavailable", if (viaInterface) "Calling needs Silicon Ring. Sign out and in again, and allow Silicon Ring when Silicon Accounts asks." else "Calling from Beetle isn’t set up here.")
            }
            // A group is rung one person after another while this waits (server/routes-chat.js), as on the desktop.
            if (group && !key.startsWith("s:")) placing = "$at/call/stop" to callKey
            try {
                s.api.post("$at/call", asks(s).place(callKey, video)).decode<PlacedCall>()
            } finally {
                if (placing?.second == callKey) placing = null
            }
        }
    }

    private fun alive(g: Int) = g == gen && busy

    private fun start(ui: CallUi, camera: Boolean = false, ask: suspend () -> PlacedCall) {
        val g = ++gen
        val s = seat
        call = null
        self = null
        began = if (ui.group && ui.key != null) null else CallTitle(ui.who, ui.title, ui.group)
        coming = emptyList()
        added.clear()
        rejoining = false
        lost = false
        tries = 0
        routed = false
        loudIn = null
        _sent.value = null
        _places.value = Places()
        this.camera.begin(camera)
        _now.value = ui
        CallService.start(app)
        scope.launch {
            val placed = try {
                ask()
            } catch (e: ApiError) {
                if (g == gen) finish(
                    when {
                        e.code == "invitation_not_ringing" || e.code == "call_ended" -> "The call ended"
                        e.code == "invitation_expired" || e.status == 410 -> "Missed call"
                        else -> listOfNotNull(e.message, e.hint).joinToString(" ")
                    },
                )
                return@launch
            }
            // Hung up while Ring was asked: the call it made is left at once.
            if (!alive(g)) {
                placed.call.ringid.takeIf { it.isNotBlank() }?.let { runCatching { s.api.post("/api/calls/${Api.enc(it)}/leave", json()) } }
                return@launch
            }
            // Moved here, it goes on as it was there.
            placed.handoff?.let { h ->
                if (h.muted) set { it.copy(muted = true) }
                if (h.camera) this@Calls.camera.begin(true)
            }
            show(placed.call)
            notRungWords(placed.notRung)?.let(::note)
            scope.launch { while (alive(g)) { delay(1_500); if (alive(g)) look(g) } }
            scope.launch { while (alive(g)) { lookForPlaces(); delay(20_000) } }
            val grant = placed.media
            if (grant != null) join(g, grant) else rejoin(g)
        }
    }

    private suspend fun join(g: Int, grant: MediaGrant) {
        // Android has the sound when it has the call.
        media.byPhone = phone.has(phoneId)
        if (!alive(g)) return
        camera.sees(grant.siliconVideo)
        val ok = media.connect(grant, _now.value?.muted == true)
        if (!alive(g)) { media.disconnect(); return }
        if (ok) {
            joinedAt = System.currentTimeMillis()
            set { it.copy(joined = true) }
            call?.let { show(it) }
        } else rejoin(g)
    }

    /** A dropped connection is joined again with a new grant from Ring: three tries, then it says so. */
    private suspend fun rejoin(g: Int) {
        val c = call ?: return
        if (!alive(g) || rejoining) return
        if (System.currentTimeMillis() - joinedAt > 20_000) tries = 0
        rejoining = true
        val shown = camera.dropped()
        set { it.copy(joined = false) }
        seen()
        var ok = false
        while (alive(g) && !ok && tries < 3) {
            tries++
            note("The connection dropped. Joining again…")
            delay(800L * tries)
            if (!alive(g)) break
            try {
                val grant = api.post("/api/calls/${Api.enc(c.ringid)}/media", asks(seat).media()).decode<MediaAgain>().media ?: continue
                if (!alive(g)) break
                camera.sees(grant.siliconVideo)
                ok = media.connect(grant, _now.value?.muted == true)
            } catch (e: ApiError) {
                // It did not drop: another of their devices has it. It is theirs to keep there.
                if (e.code == "call_moved" && alive(g)) { rejoining = false; finish(movedTo(e.details?.str("device"))); return }
            }
        }
        rejoining = false
        if (!alive(g)) return
        if (ok) {
            joinedAt = System.currentTimeMillis()
            set { it.copy(joined = true, note = null) }
            if (shown) pass("The connection dropped. Share your screen again to go on.")
        } else {
            lost = true
            note("The audio could not be joined. Hang up and call again.")
        }
        call?.let { show(it) }
    }

    private suspend fun look(g: Int) {
        val c = call ?: return
        val n = answers
        try {
            val got = api.get("/api/calls/${Api.enc(c.ringid)}").decode<CallRead>()
            if (!alive(g) || n != answers) return
            show(got.call)
        } catch (e: ApiError) {
            if (e.status == 404 || e.status == 403) finish("Call ended")
        }
    }

    private fun show(c: RingCall) {
        call = c
        if (c.video == true) set { it.copy(video = true) }
        if (_now.value?.over != false) return
        if (self == null) self = c.meAmong(seat.id.ifBlank { null } ?: seat.me?.account?.id, _now.value?.incoming == true, invitation)
        val me = self?.key.orEmpty()
        // Not a hanging up of theirs, so it is said.
        if (c.wasRemoved(me)) { finish("You were removed from the call"); return }
        val (people, name) = c.seated(me, coming, began, ::asContact)
        set { (if (name == null) it else it.copy(who = name.who, title = name.title, group = name.group)).copy(people = people, there = c.there + coming.map { w -> w.id }) }
        val ui = _now.value ?: return
        when (c.state) {
            "ringing" -> {
                tones.ringback(true)
                set { it.copy(ringid = c.ringid, phase = Phase.Ringing, words = "Ringing…") }
            }
            "active" -> {
                tones.ringback(false)
                phone.active(phoneId)
                val at = When.parse(c.answeredAt)?.toEpochMilli() ?: ui.answeredAt ?: System.currentTimeMillis()
                // Nobody is told they are on the call before they can be heard on it.
                val (phase, words) = when {
                    lost -> Phase.On to "No audio"
                    ui.joined -> Phase.On to "On the call"
                    else -> Phase.Joining to "Joining…"
                }
                set { it.copy(ringid = c.ringid, phase = phase, words = words, answeredAt = at) }
            }
            "voicemail" -> {
                tones.ringback(false)
                phone.active(phoneId)
                // Ring offers voicemail only on a call to one: from a group of two, that is the one it rang.
                val one = if (ui.group) c.invitations.firstOrNull()?.to?.name else null
                set { it.copy(ringid = c.ringid, phase = Phase.Voicemail, words = "${one ?: ui.title} didn’t pick up. Leave a message after the tone, then hang up.") }
            }
            else -> finish(endOf(c))
        }
        heardBack(c)
        seen()
    }

    /** The camera hears how the call goes. */
    private fun seen() {
        camera.show(call, _now.value, lost)
        if (camera.sight.value.any) loud()
    }

    /** The loudspeaker, by itself, for a call with a picture: not with a headset, nor once they chose. One try in each phase, as Android may refuse one that is not up yet. */
    private fun loud() {
        // (A screen that is shown is looked at too.)
        val ui = _now.value ?: return
        if (ui.over || !ui.joined || routed || loudIn == ui.phase || speaker.value) return
        loudIn = ui.phase
        if (media.byPhone) phone.loud(phoneId) else if (!media.headset) media.setSpeaker(true)
    }

    // ---------- who comes to it, and who leaves (Adding.kt) ----------

    /** Rings [who] into the call. They show as being rung at once, and go again if they can't be. */
    fun add(who: List<Who>) {
        val ui = _now.value ?: return
        val ringid = ui.ringid ?: return
        if (who.isEmpty() || !canAdd(ui, seat.repo.features.value)) return
        val g = gen
        val ids = who.map { it.id }.toSet()
        coming = coming + who
        again()
        scope.launch {
            val got = try { ring(who, ringid, g) } catch (e: ApiError) {
                if (!alive(g)) return@launch
                coming = coming.filter { it.id !in ids }
                again()
                pass(e.saying)
                return@launch
            }
            if (!alive(g)) return@launch
            coming = coming.filter { it.id !in ids }
            answers++
            added += got.rung(who)
            if (got.call.ringid.isBlank()) again() else show(got.call)
            notRungWords(got.missed)?.let(::pass)
        }
    }

    private suspend fun ring(who: List<Who>, ringid: String, g: Int): CallAdded {
        val ask = json("to" to who.map { it.id }, "key" to UUID.randomUUID().toString())
        var tries = 0
        while (true) {
            try { return api.post("/api/calls/${Api.enc(ringid)}/invite", ask).decode<CallAdded>() } catch (e: ApiError) {
                // Lost on the way: asked again with the same key, so nobody is rung twice.
                if (!e.offline || tries++ >= 2) throw e
                delay(1_000L * tries)
                if (!alive(g)) throw e
            }
        }
    }

    /** Takes them off the call, or stops ringing them. They can be added again. */
    fun remove(f: Face) {
        val ui = _now.value ?: return
        val ringid = ui.ringid ?: return
        if (!f.may || !stands(ui)) return
        val g = gen
        scope.launch {
            try {
                val got = api.post("/api/calls/${Api.enc(ringid)}/remove", json("to" to f.who.id)).decode<CallRead>()
                if (!alive(g)) return@launch
                answers++
                if (got.call.ringid.isNotBlank()) show(got.call)
                pass(if (f.on) "${f.who.label} was removed from the call." else "Stopped ringing ${f.who.label}.")
            } catch (e: ApiError) {
                if (!alive(g)) return@launch
                pass(e.saying)
                look(g)            // they may have picked up, or left, meanwhile
            }
        }
    }

    private fun again() { call?.let(::show) }

    /** Says who of those added from here did not come. */
    private fun heardBack(c: RingCall) {
        if (added.isEmpty()) return
        val over = c.settled(added)
        over.forEach { added.remove(it.invitation) }
        didNotCome(over)?.let(::pass)
    }

    // ---------- on the call ----------

    fun setMuted(on: Boolean) {
        set { it.copy(muted = on) }
        scope.launch { media.setMuted(on) }
    }

    fun setSpeaker(on: Boolean) {
        routed = true
        if (media.byPhone) phone.speaker(phoneId, on) else media.setSpeaker(on)
    }

    /** Makes [view] ready to draw the call's pictures; false when it is over. */
    fun prepare(view: TextureViewRenderer): Boolean = media.prepare(view)

    private fun hold(on: Boolean) {
        if (_now.value?.held == on) return
        set { it.copy(held = on) }
        seen()
        scope.launch { media.setHeld(on) }
    }

    /** Goes on with a call that waited while another had the phone. */
    fun resume() = phone.active(phoneId, again = true)

    /** Hangs up while it is on; once it is over, puts it away. */
    fun end() {
        val ui = _now.value ?: return
        if (ui.over) { _now.value = null; return }
        val ringid = call?.ringid ?: ui.ringid
        finish("Call ended")
        val s = seat
        if (ringid != null) s.scope.launch { runCatching { s.api.post("/api/calls/${Api.enc(ringid)}/leave", json()) } }
        // Still being placed: nobody more is rung (the call it makes is then left, see start()).
        else placing?.let { (stop, k) -> placing = null; s.scope.launch { runCatching { s.api.post(stop, json("key" to k)) } } }
    }

    private fun finish(text: String) {
        val ui = _now.value ?: return
        if (ui.over) return
        tones.ringback(false)
        val wasOn = ui.joined
        (call?.ringid ?: ui.ringid)?.let { over += it }
        passing?.cancel()
        _sent.value = null
        media.disconnect()
        if (wasOn) tones.ended()
        val done = ui.copy(phase = Phase.Over, words = text, note = null, joined = false, held = false)
        _now.value = done
        seen()
        phone.end(phoneId)
        CallService.stop(app)
        Beetle.always.launch {
            delay(3_000)
            if (_now.value === done) _now.value = null
        }
    }

    private fun note(text: String?) = set { it.copy(note = text) }

    /** A line that goes by itself. */
    private fun pass(text: String) {
        passing?.cancel()
        note(text)
        passing = scope.launch { delay(6_000); if (_now.value?.note == text) note(null) }
    }

    private fun set(change: (CallUi) -> CallUi) {
        val ui = _now.value ?: return
        if (ui.over) return
        val next = change(ui)
        _now.value = next
        if (next != ui) CallService.update(app)
    }

    companion object {
        private val ENDED = mapOf(
            "completed" to "Call ended", "cancelled" to "Call cancelled", "declined" to "Declined", "missed" to "No answer",
            "busy" to "Busy", "failed" to "The call didn’t go through", "server_restart" to "The call was cut off on our side",
        )

        /** Nobody picking up a call of several ends it as its last ring did: for several people, no one picked up. */
        fun endOf(c: RingCall): String =
            if (c.invitations.size > 1 && c.answeredAt == null && c.endReason in setOf("declined", "missed", "busy")) "No one picked up"
            else ENDED[c.endReason] ?: "Call ended"

        /** Names as a sentence lists them: "Bo", "Bo and Cy", "Bo, Cy and Dee", "Bo, Cy and 3 others". */
        fun namesOf(names: List<String>): String = when {
            names.size <= 1 -> names.joinToString("")
            names.size <= 3 -> names.dropLast(1).joinToString(", ") + " and " + names.last()
            else -> names.take(2).joinToString(", ") + " and ${names.size - 2} others"
        }

        const val RING_PACKAGE = "com.teamofsilicons.ring"

        /** Opens the call screen to call the chat [key] (it asks for the call notice and the microphone first). */
        fun open(context: Context, key: String, title: String, who: Who, group: Boolean, video: Boolean = false) {
            // This sign-in never asked for Ring: one press mends that, a call that can only fail doesn't.
            if (Apps.of("ring") == Apps.NOT_ASKED) Told.say("To call, Beetle needs your sign-in for Silicon Ring.", "Sign in again") { SignInFlow.again(context) }
            else context.startActivity(CallActivity.place(context, key, title, who, group, video))
        }

        /** The same, for the call [c] they are on elsewhere. */
        fun move(context: Context, c: OnCall) = context.startActivity(CallActivity.move(context, c))
    }
}
