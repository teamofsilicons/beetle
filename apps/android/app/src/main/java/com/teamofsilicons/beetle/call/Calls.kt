package com.teamofsilicons.beetle.call

import android.app.Application
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.data.CallAvailable
import com.teamofsilicons.beetle.data.CallRead
import com.teamofsilicons.beetle.data.MediaAgain
import com.teamofsilicons.beetle.data.MediaGrant
import com.teamofsilicons.beetle.data.PlacedCall
import com.teamofsilicons.beetle.data.RingAccount
import com.teamofsilicons.beetle.data.RingCall
import com.teamofsilicons.beetle.data.Ringing
import com.teamofsilicons.beetle.data.Who
import com.teamofsilicons.beetle.data.arr
import com.teamofsilicons.beetle.data.decode
import com.teamofsilicons.beetle.data.json
import com.teamofsilicons.beetle.data.obj
import com.teamofsilicons.beetle.data.str
import com.teamofsilicons.beetle.data.type
import com.teamofsilicons.beetle.net.Api
import com.teamofsilicons.beetle.net.ApiError
import com.teamofsilicons.beetle.ui.When
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonObject
import java.util.UUID

/** Where a call is, as its screen says it. */
enum class Phase { Starting, Ringing, Joining, On, Voicemail, Over }

/** Someone else on a call of several: on it, or still being rung. */
data class Face(val who: Who, val on: Boolean)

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
    val heard: String? = null,
    val people: List<Face> = emptyList(),
) {
    val over: Boolean get() = phase == Phase.Over
}

/**
 * Silicon Ring calls from Beetle (as the desktop's call screen makes them, web/tabhost.js): placing
 * one to a silicon, a person or a group, answering one, its audio, and ending it. Beetle passes each
 * request on to Ring; Ring says how the call goes, read every second and a half while it is on.
 */
class Calls(private val app: Application, private val api: Api, private val scope: CoroutineScope) {
    private val _now = MutableStateFlow<CallUi?>(null)
    val now: StateFlow<CallUi?> = _now.asStateFlow()

    /** Calls ringing this carbon now, newest last. */
    private val _ringing = MutableStateFlow<List<Ringing>>(emptyList())
    val ringing: StateFlow<List<Ringing>> = _ringing.asStateFlow()

    val busy: Boolean get() = _now.value?.over == false

    private val media = CallMedia(app, scope) { scope.launch { rejoin(gen) } }
    val speaker: StateFlow<Boolean> get() = media.speaker
    private val tones = Tones()
    private val ringer = Ringer(app)

    /** Each call placed or answered here is a generation; what an older one still does is dropped. */
    private var gen = 0
    private var call: RingCall? = null
    private var seq = 0L
    private var self: RingAccount? = null
    private var invitation: String? = null
    private var rejoining = false
    private var lost = false
    private var tries = 0
    private var joinedAt = 0L
    /** A call to a chat with people being placed (its stop route and key): hanging up before Beetle answers stops it ringing more. */
    @Volatile private var placing: Pair<String, String>? = null

    init {
        scope.launch { Beetle.repo.events.collect { onFeed(it) } }
    }

    /** Whether calls coming in ring in Beetle: not when Silicon Ring's own app is here to ring, unless the carbon says so. */
    val ringsHere: Boolean get() = Beetle.prefs.ringHere ?: !ringInstalled(app)

    // ---------- calls coming in ----------

    private fun onFeed(ev: JsonObject) {
        when (ev.type) {
            "calls" -> {
                val list = ev.arr("ringing")?.mapNotNull { runCatching { it.decode<Ringing>() }.getOrNull() }.orEmpty()
                val ids = list.map { it.ringid }.toSet()
                _ringing.value.filter { it.ringid !in ids }.forEach { gone(it.ringid) }
                list.forEach { ringIn(it) }
            }
            "call.ring" -> ev.obj("call")?.let { runCatching { it.decode<Ringing>() }.getOrNull() }?.let { ringIn(it) }
            "call.gone" -> ev.str("ringid")?.let { gone(it) }
            "call.moved" -> {
                val id = ev.str("ringid")
                if (id != null && id == _now.value?.ringid && busy) finish(ev.str("device")?.let { "Moved to $it" } ?: "Moved to another device")
            }
        }
    }

    /** A call rings this carbon (the feed while Beetle is open, push otherwise). */
    fun ringIn(r: Ringing) {
        if (r.ringid.isBlank() || r.ringid == _now.value?.ringid) return
        val known = _ringing.value.any { it.ringid == r.ringid }
        _ringing.update { list -> list.filterNot { it.ringid == r.ringid } + r }
        if (known || !ringsHere) return
        // Ring stops a ring after a minute and says so; it goes by itself too, in case that word is lost.
        val left = r.expiresInMs?.takeIf { it > 0 }?.coerceAtMost(120_000) ?: 60_000
        scope.launch { delay(left + 3_000); gone(r.ringid) }
        if (Beetle.foreground && !busy) {
            ringer.ring()
            runCatching { app.startActivity(CallActivity.incoming(app, r).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
        } else {
            Beetle.notifier.incomingCall(r)
        }
    }

    /** Keeps a call ringing here in mind without ringing again (a call opened from its notification). */
    fun remember(r: Ringing) {
        if (r.ringid.isBlank() || _ringing.value.any { it.ringid == r.ringid }) return
        _ringing.update { it + r }
    }

    /** A call stopped ringing here: answered or declined elsewhere, given up, or missed. */
    fun gone(ringid: String) {
        _ringing.update { l -> l.filterNot { it.ringid == ringid } }
        if (_ringing.value.isEmpty()) ringer.stop()
        Beetle.notifier.cancelCall(ringid)
    }

    fun decline(ringid: String, invitation: String? = null) {
        val inv = invitation ?: _ringing.value.firstOrNull { it.ringid == ringid }?.invitation
        gone(ringid)
        scope.launch { runCatching { api.post("/api/calls/${Api.enc(ringid)}/decline", json("invitation" to inv)) } }
    }

    /** Answers a call ringing here; a call on now ends, as "End and answer" does on a phone. */
    fun answer(ringid: String, invitation: String?, from: Who, group: Boolean) {
        val inv = invitation ?: _ringing.value.firstOrNull { it.ringid == ringid }?.invitation
        ringer.stop()
        Beetle.notifier.cancelCall(ringid)
        _ringing.update { l -> l.filterNot { it.ringid == ringid } }
        if (busy) end()
        this.invitation = inv
        start(CallUi(key = null, title = from.label, who = from, group = group, incoming = true, ringid = ringid, phase = Phase.Joining, words = "Joining…")) {
            api.post("/api/calls/${Api.enc(ringid)}/answer", json("invitation" to inv)).decode<PlacedCall>()
        }
    }

    // ---------- calls placed ----------

    /** Calls the chat [key]: a silicon here (`s:`), or the people of a chat (`c:`), one or several. */
    fun place(key: String, title: String, who: Who, group: Boolean) {
        if (busy) return
        val at = if (key.startsWith("s:")) "/api/silicons/${Api.enc(key.removePrefix("s:"))}" else "/api/chats/${Api.enc(key.removePrefix("c:"))}"
        val callKey = UUID.randomUUID().toString()
        invitation = null
        start(CallUi(key = key, title = title, who = who, group = group)) {
            val info = api.get("$at/call").decode<CallAvailable>()
            if (!info.available) {
                val viaInterface = Beetle.repo.me.value?.host?.viaInterface == true
                throw ApiError(409, "ring_unavailable", if (viaInterface) "Calling needs Silicon Ring. Sign out and in again, and allow Silicon Ring when Silicon Accounts asks." else "Calling from Beetle isn’t set up here.")
            }
            // A group is rung one person after another while this waits (server/routes-chat.js), as on the desktop.
            if (group && !key.startsWith("s:")) placing = "$at/call/stop" to callKey
            try {
                api.post("$at/call", json("key" to callKey)).decode<PlacedCall>()
            } finally {
                if (placing?.second == callKey) placing = null
            }
        }
    }

    private fun alive(g: Int) = g == gen && busy

    private fun start(ui: CallUi, ask: suspend () -> PlacedCall) {
        val g = ++gen
        call = null
        seq = 0
        self = null
        rejoining = false
        lost = false
        tries = 0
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
                placed.call.ringid.takeIf { it.isNotBlank() }?.let { runCatching { api.post("/api/calls/${Api.enc(it)}/leave", json()) } }
                return@launch
            }
            show(placed.call)
            val missed = placed.notRung.map { it.label }.filter { it.isNotBlank() }
            if (missed.isNotEmpty()) note("Couldn’t ring ${namesOf(missed)}.")
            scope.launch { while (alive(g)) { delay(1_500); if (alive(g)) look(g) } }
            val grant = placed.media
            if (grant != null) join(g, grant) else rejoin(g)
        }
    }

    private suspend fun join(g: Int, grant: MediaGrant) {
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
        set { it.copy(joined = false) }
        var ok = false
        while (alive(g) && !ok && tries < 3) {
            tries++
            note("The connection dropped. Joining again…")
            delay(800L * tries)
            if (!alive(g)) break
            try {
                val grant = api.post("/api/calls/${Api.enc(c.ringid)}/media", json()).decode<MediaAgain>().media ?: continue
                ok = media.connect(grant, _now.value?.muted == true)
            } catch (_: ApiError) { }
        }
        rejoining = false
        if (!alive(g)) return
        if (ok) {
            joinedAt = System.currentTimeMillis()
            set { it.copy(joined = true, note = null) }
        } else {
            lost = true
            note("The audio could not be joined. Hang up and call again.")
        }
        call?.let { show(it) }
    }

    private suspend fun look(g: Int) {
        val c = call ?: return
        try {
            val got = api.get("/api/calls/${Api.enc(c.ringid)}?after=$seq").decode<CallRead>()
            if (!alive(g)) return
            var heard: String? = null
            got.transcript?.items?.forEach { e ->
                seq = maxOf(seq, e.seq)
                if (e.kind == "speech" && e.text.isNotBlank()) heard = listOfNotNull(e.actor?.name?.takeIf { it.isNotBlank() }, e.text).joinToString(": ")
            }
            got.transcript?.nextAfterSeq?.let { seq = maxOf(seq, it) }
            heard?.let { h -> set { it.copy(heard = h) } }
            show(got.call)
        } catch (e: ApiError) {
            if (e.status == 404 || e.status == 403) finish("Call ended")
        }
    }

    private fun show(c: RingCall) {
        call = c
        val ui = _now.value ?: return
        if (ui.over) return
        val people = seat(c, ui)
        when (c.state) {
            "ringing" -> {
                tones.ringback(true)
                set { it.copy(ringid = c.ringid, phase = Phase.Ringing, words = "Ringing…", people = people) }
            }
            "active" -> {
                tones.ringback(false)
                val at = When.parse(c.answeredAt)?.toEpochMilli() ?: ui.answeredAt ?: System.currentTimeMillis()
                // Nobody is told they are on the call before they can be heard on it.
                val (phase, words) = when {
                    lost -> Phase.On to "No audio"
                    ui.joined -> Phase.On to "On the call"
                    else -> Phase.Joining to "Joining…"
                }
                set { it.copy(ringid = c.ringid, phase = phase, words = words, answeredAt = at, people = people) }
            }
            "voicemail" -> {
                tones.ringback(false)
                // Ring offers voicemail only on a call to one: from a group of two, that is the one it rang.
                val one = if (ui.group) c.invitations.firstOrNull()?.to?.name else null
                set { it.copy(ringid = c.ringid, phase = Phase.Voicemail, words = "${one ?: ui.title} didn’t pick up. Leave a message after the tone, then hang up.", people = people) }
            }
            else -> finish(endOf(c))
        }
    }

    /** Who else is on a call of several: joined, or still rung, in the order they were rung. */
    private fun seat(c: RingCall, ui: CallUi): List<Face> {
        if (c.invitations.size < 2) return emptyList()
        fun keyOf(a: RingAccount?) = a?.uuid ?: a?.id ?: ""
        if (self == null) self = if (ui.incoming) c.invitations.firstOrNull { it.invitationId == invitation }?.to else c.createdBy
        val out = LinkedHashMap<String, Face>()
        for (a in listOf(c.createdBy) + c.invitations.map { it.to }) {
            val k = keyOf(a)
            if (a == null || k.isEmpty() || k == keyOf(self) || out.containsKey(k)) continue
            val on = c.participants.any { it.state == "joined" && keyOf(it.account) == k }
            val rung = c.invitations.any { it.state == "ringing" && keyOf(it.to) == k }
            if (on || rung) out[k] = Face(Who(id = a.id, name = a.name, pfp = a.pfpUrl, uuid = a.uuid, kind = a.kind), on)
        }
        return out.values.toList()
    }

    // ---------- on the call ----------

    fun setMuted(on: Boolean) {
        set { it.copy(muted = on) }
        scope.launch { media.setMuted(on) }
    }

    fun setSpeaker(on: Boolean) = media.setSpeaker(on)

    /** Hangs up while it is on; once it is over, puts it away. */
    fun end() {
        val ui = _now.value ?: return
        if (ui.over) { _now.value = null; return }
        val ringid = call?.ringid ?: ui.ringid
        finish("Call ended")
        if (ringid != null) scope.launch { runCatching { api.post("/api/calls/${Api.enc(ringid)}/leave", json()) } }
        // Still being placed: nobody more is rung (the call it makes is then left, see start()).
        else placing?.let { (stop, k) -> placing = null; scope.launch { runCatching { api.post(stop, json("key" to k)) } } }
    }

    private fun finish(text: String) {
        val ui = _now.value ?: return
        if (ui.over) return
        tones.ringback(false)
        val wasOn = ui.joined
        media.disconnect()
        if (wasOn) tones.ended()
        val done = ui.copy(phase = Phase.Over, words = text, note = null, joined = false)
        _now.value = done
        CallService.stop(app)
        scope.launch {
            delay(3_000)
            if (_now.value === done) _now.value = null
        }
    }

    private fun note(text: String?) = set { it.copy(note = text) }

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
            "busy" to "Busy", "failed" to "The call failed", "server_restart" to "The call was cut off",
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

        fun ringInstalled(context: Context): Boolean = try {
            context.packageManager.getPackageInfo(RING_PACKAGE, 0)
            true
        } catch (_: PackageManager.NameNotFoundException) {
            false
        }

        /** Opens the call screen to call the chat [key] (it asks for the recording notice and the microphone first). */
        fun open(context: Context, key: String, title: String, who: Who, group: Boolean) {
            context.startActivity(CallActivity.place(context, key, title, who, group))
        }
    }
}
