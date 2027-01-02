package com.teamofsilicons.beetle.computers

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.data.BeetleJson
import com.teamofsilicons.beetle.data.Device
import com.teamofsilicons.beetle.data.DeviceRef
import com.teamofsilicons.beetle.data.PhoneCap
import com.teamofsilicons.beetle.data.PhoneSilicon
import com.teamofsilicons.beetle.data.PhoneState
import com.teamofsilicons.beetle.data.Prefs
import com.teamofsilicons.beetle.data.Who
import com.teamofsilicons.beetle.data.decode
import com.teamofsilicons.beetle.data.json
import com.teamofsilicons.beetle.data.obj
import com.teamofsilicons.beetle.data.str
import com.teamofsilicons.beetle.data.type
import com.teamofsilicons.beetle.net.Api
import com.teamofsilicons.beetle.net.ApiError
import com.teamofsilicons.beetle.phone.DENY
import com.teamofsilicons.beetle.phone.choiceShown
import com.teamofsilicons.beetle.phone.choicesFor
import com.teamofsilicons.beetle.phone.later
import com.teamofsilicons.beetle.phone.listed
import com.teamofsilicons.beetle.ui.When
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.longOrNull

// What silicons have going on the carbon's Macs and PCs (server/computer.js): their terminals and
// commands, to look at live and stop from the phone. Nothing is typed into them from here, and what
// may be done there is allowed at the computer alone.

/** A terminal (`t_…`) or a command a silicon has on a computer. */
@Serializable
data class Work(
    val id: String = "", val handle: String = "", val silicon: Who = Who(), val computer: DeviceRef = DeviceRef(), val state: String = "", val at: String? = null,
    @SerialName("started_at") val startedAt: String? = null, @SerialName("ended_at") val endedAt: String? = null, @SerialName("ended_by") val endedBy: String? = null,
    val why: String = "", val needs: String? = null, val exit: Int? = null, val stopping: Boolean = false, val error: String? = null,
    // A terminal's
    val name: String = "", val cwd: String? = null, val busy: Boolean? = null, val program: String? = null, val waiting: Boolean = false, val secret: Boolean = false,
    val held: Boolean = false, val cols: Int? = null, val rows: Int? = null, val last: String = "",
    // A command's
    val kind: String = "", val part: String = "", val what: String = "", val folder: String? = null,
) {
    val isTerminal: Boolean get() = id.startsWith("t_")
    val over: Boolean get() = state in OVER
    /** It waits for the carbon's yes. */
    val asks: Boolean get() = needs != null && (state == "queued" || state == "asking")
    val running: Boolean get() = !over && !stopping && !asks
    /** Something to look at: what it printed. */
    val watched: Boolean get() = isTerminal || kind == "run" || kind == "script.run"
    val place: String? get() = if (isTerminal) cwd else folder
    val title: String get() = if (isTerminal) name else what

    companion object { private val OVER = setOf("done", "failed", "refused", "stopped", "closed", "expired") }
}

@Serializable
data class ComputersState(val computers: List<Device> = emptyList(), val terminals: List<Work> = emptyList(), val jobs: List<Work> = emptyList()) {
    val work: List<Work> get() = terminals + jobs
}

/** A line of what was done there. */
@Serializable
data class Did(val id: String = "", val at: String = "", val silicon: String = "", val handle: String = "", val kind: String = "", val what: String = "", val about: String = "", val computer: String = "", val target: String = "", val by: String? = null)

@Serializable
data class DidLog(val entries: List<Did> = emptyList())

/** How something going on there stands: "Running npm", "Waits for input", "Running 4 min". */
fun doing(x: Work): String = when {
    x.asks -> "Waits for your yes"
    x.isTerminal -> when {
        x.state != "open" -> "Waiting to open"
        x.secret -> "Asks for a password, on ${x.computer.name}"
        x.waiting -> "${x.program ?: "It"} waits for input"
        x.busy == true -> "Running ${x.program ?: "a program"}"
        else -> "Idle"
    }
    x.state == "running" -> "Running"
    x.state == "asking" -> "Waits for your tap there"
    else -> "Waits for the computer"
}

/** How it ended: "Ended", "You stopped it", "Failed". */
fun ended(x: Work): String = when {
    x.endedBy == "carbon" && x.state != "refused" -> "You stopped it"
    x.endedBy == "revoked" -> "Ended with its permission"
    x.state == "refused" -> "You didn’t allow it"
    x.state == "expired" -> "Nobody answered"
    x.state == "failed" -> x.error ?: "Failed"
    else -> "Ended"
}

/** What a silicon wants to do there, as one sentence. */
fun asking(x: Work): String = if (x.isTerminal) "${x.silicon.label} would like to open a terminal on ${x.computer.name}" else "${x.silicon.label} would like to ${if (x.kind == "run") "run this" else "do this"} on ${x.computer.name}"

/** Whether a yes may come from this phone: the carbon turned that on at the computer. Elsewhere it is given there. */
fun mayAnswer(x: Work, computers: List<Device>): Boolean = computers.firstOrNull { it.id == x.computer.id }?.let { it.phoneAsks && !it.off } == true

/** "Scout ran this, which you stopped", as the web's history says it. */
fun didWhat(e: Did): String {
    val end = when (e.by) { "carbon" -> ", which you stopped"; "revoked" -> ", which ended with its permission"; else -> "" }
    if (e.kind == "terminal") return when (e.what) {
        "asked" -> "wants to open a terminal"
        "refused" -> "asked to open a terminal. You didn’t allow it"
        "expired" -> "wanted to open a terminal"
        else -> "opened a terminal$end"
    }
    val (did, does) = if (e.kind == "run" || e.kind == "script.run") "ran" to "run" else "did" to "do"
    return when (e.what) {
        "refused" -> "asked to $does this. You didn’t allow it"
        "expired" -> "wanted to $does this. Nobody answered"
        "asked" -> "wants to $does this"
        else -> "$did this" + end.ifEmpty { if (e.what == "failed") ", and it failed" else "" }
    }
}

/** One line for each thing: how it stands now. The list comes newest first, so a thing's first line is its last. */
fun eachOnce(entries: List<Did>, target: String? = null): List<Did> = entries.filter { target == null || it.target == target }.distinctBy { it.id }

// ---------- who may use a part of a device ----------

/** Allowed on that computer alone: here it can only be taken back. */
fun onlyThere(d: Device, cap: String): Boolean = d.computer && cap in setOf("terminal", "files", "control", "screen", "automation", "clipboard")

/** The parts [d] has, with who each is open to: from all of their devices, since a computer has some this phone hasn't. */
fun capsOn(d: Device, state: PhoneState): List<PhoneCap> = state.allCaps.ifEmpty { state.caps }.filter { it.id in d.caps }

/**
 * How a silicon stands with a part of one device: as Beetle says for that very device, else (from an
 * older Beetle) what was said for it, or for all of them.
 */
fun markOn(d: Device, s: PhoneSilicon, cap: String): String {
    d.marks[s.handle]?.get(cap)?.let { return it }
    val all = s.access[cap] ?: "ask"
    if (all == "no") return "no"
    return d.access[s.handle]?.get(cap) ?: if (onlyThere(d, cap)) "ask" else all
}

/** What was chosen for a silicon and a part of one device, as it shows. Null: nothing yet. */
fun choiceOn(d: Device, s: PhoneSilicon, cap: PhoneCap): String? =
    choiceShown(if (onlyThere(d, cap.id)) "list" else cap.mode, d.choices?.get(s.handle)?.get(cap.id))

/** What can be chosen for it on this phone: of what only a computer itself may give, only Deny. */
fun choosableHere(d: Device, cap: String): List<String> = if (onlyThere(d, cap)) listOf(DENY) else choicesFor(cap)

fun allowedOn(d: Device, cap: PhoneCap, silicons: List<PhoneSilicon>): List<PhoneSilicon> = when {
    d.off || cap.mode == "off" -> emptyList()
    cap.mode == "all" && !onlyThere(d, cap.id) -> silicons.filter { markOn(d, it, cap.id) != "no" }
    else -> silicons.filter { markOn(d, it, cap.id) == "yes" }
}

/** "Awake · Scout and Mira", "Off for every silicon". */
fun deviceWords(d: Device, state: PhoneState): String {
    if (d.off) return "Off for every silicon"
    // On a computer the triggers every silicon of theirs starts with say nothing about who may use it.
    val caps = capsOn(d, state).filterNot { d.computer && it.id == "triggers" }
    val who = state.silicons.filter { s -> caps.any { c -> s in allowedOn(d, c, state.silicons) } }.map { it.name.ifBlank { it.handle } }
    val on = if (!d.computer) null else if (d.online) "Awake" else d.seenAt?.let { "Last seen ${When.short(it)}" }
    val names = when { who.isEmpty() -> "No silicon may use it"; who.size > 3 -> listed(who.take(2) + "${who.size - 2} more"); else -> listed(who) }
    return listOfNotNull(on, names).joinToString(" · ")
}

/** What a terminal or command printed, live. */
class Watch(val id: String) {
    var screen = TermScreen(); private set
    var from = 0L; private set
    var work: Work? = null; private set

    /** One event of its stream; whether anything changed. */
    fun take(ev: kotlinx.serialization.json.JsonObject): Boolean {
        when (ev.type) {
            "output" -> {
                val text = ev.str("output") ?: return false
                val seq = (ev["seq"] as? JsonPrimitive)?.longOrNull ?: from
                // The same text again, after the line dropped.
                if (seq + text.toByteArray().size <= from) return false
                if (seq > from && from > 0) screen.write("\r\n…\r\n")
                screen.write(text)
                from = seq + text.toByteArray().size
            }
            "state" -> {
                val w = (ev.obj("terminal") ?: ev.obj("job"))?.let { runCatching { it.decode<Work>() }.getOrNull() } ?: return false
                work = w
                if (w.cols != null && w.rows != null) screen.size(w.cols, w.rows)
            }
            else -> return false
        }
        return true
    }
}

class Computers(private val api: Api, private val prefs: Prefs, private val scope: CoroutineScope) {
    private val _state = MutableStateFlow<ComputersState?>(null)
    /** Null until read, and where this Beetle has none of it. */
    val state: StateFlow<ComputersState?> = _state.asStateFlow()

    suspend fun load() {
        if (!Beetle.repo.signedIn) return
        try { adopt(api.get("/api/computers").decode<ComputersState>()) } catch (e: ApiError) { if (e.status == 404) _state.value = null }
    }

    /** Beetle said something changed there; many at once are read once. */
    fun changed() {
        if (reading) { again = true; return }
        reading = true
        scope.launch {
            try { do { again = false; load(); delay(400) } while (again) } finally { reading = false }
        }
    }
    private var reading = false
    private var again = false

    private fun adopt(s: ComputersState) {
        val before = _state.value
        _state.value = s
        // Answered here or there: no longer asked in the shade.
        before?.work?.filter { b -> b.asks && s.work.none { it.id == b.id && it.asks } }?.forEach { Beetle.notifier.cancelCommand(it.id) }
    }

    /** Gone from the page at once; back when it could not be stopped. Gives what went wrong. */
    suspend fun stop(x: Work): String? {
        mark(listOf(x.id), true)
        return try {
            api.post("/api/computers/${if (x.isTerminal) "terminals" else "jobs"}/${Api.enc(x.id)}/stop")
            load(); null
        } catch (e: ApiError) { mark(listOf(x.id), false); e.saying }
    }

    suspend fun stopAll(computer: String?): String? {
        val ids = _state.value?.work.orEmpty().filter { !it.over && (computer == null || it.computer.id == computer) }.map { it.id }
        mark(ids, true)
        return try { adopt(api.post("/api/computers/stop", json("computer" to computer)).decode<ComputersState>()); null } catch (e: ApiError) { mark(ids, false); e.saying }
    }

    private fun mark(ids: List<String>, on: Boolean) {
        val s = _state.value ?: return
        fun List<Work>.marked() = map { if (it.id in ids) it.copy(stopping = on) else it }
        _state.value = s.copy(terminals = s.terminals.marked(), jobs = s.jobs.marked())
    }

    /** The carbon's answer to a command that waits for their yes. */
    suspend fun answer(id: String, allow: Boolean): String? = try {
        api.post("/api/computers/asks/${Api.enc(id)}", json("answer" to if (allow) "allow" else "deny", "device" to prefs.deviceId))
        // Only now: an answer that got nowhere can be given again.
        Beetle.notifier.cancelCommand(id)
        load(); null
    } catch (e: ApiError) {
        if (e.status == 404) Beetle.notifier.cancelCommand(id)      // answered already, or over
        load(); if (e.status == 404) null else e.saying
    }

    suspend fun log(): List<Did> = api.get("/api/computers/log?limit=300").decode<DidLog>().entries
}

/** Allow or Don't, from the notification of a command that waits. */
class CommandReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val id = intent.getStringExtra("id") ?: return
        val allow = intent.action == ALLOW
        later(com.teamofsilicons.beetle.accounts.Seat.of(intent) ?: return) {
            Beetle.computers.answer(id, allow)?.let { problem -> Beetle.notifier.commandFailed(id, problem) }
        }
    }

    companion object {
        const val ALLOW = "com.teamofsilicons.beetle.computers.ALLOW"
        const val DENY = "com.teamofsilicons.beetle.computers.DENY"
        fun intent(context: Context, id: String, allow: Boolean): Intent = Intent(context, CommandReceiver::class.java).setAction(if (allow) ALLOW else DENY).putExtra("id", id)
    }
}
