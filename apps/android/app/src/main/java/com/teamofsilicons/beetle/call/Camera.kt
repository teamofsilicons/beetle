package com.teamofsilicons.beetle.call

import android.Manifest
import android.app.Application
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import androidx.core.content.ContextCompat
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.accounts.Seat
import com.teamofsilicons.beetle.data.RingAccount
import com.teamofsilicons.beetle.data.RingCall
import com.teamofsilicons.beetle.data.Who
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlin.math.ceil
import kotlin.math.min

/** What stood in the camera's way, or the screen's, in one line. The call goes on with sound. */
enum class Trouble(val words: String) {
    Denied("Beetle can’t use your camera."),
    None("No camera was found."),
    Busy("Your camera is in use by another app."),
    Unplugged("Your camera was unplugged."),
    Stopped("Your camera stopped."),
    Failed("Your camera could not be started."),
    NotShared("Your screen could not be shared."),
}

/** Somebody else on the call, with their camera while it is on, or their screen while they show it. */
data class Seen(val key: String, val who: Who, val feed: Feed? = null, val speaking: Boolean = false)

/** What there is to see on the call, and what the camera button does. */
data class Sight(
    /** The camera button is there. */
    val can: Boolean = false,
    /** The carbon's own choice: their camera is on, or comes on as soon as it may. */
    val wanted: Boolean = false,
    val own: OwnCamera? = null,
    val people: List<Seen> = emptyList(),
    val trouble: Trouble? = null,
    /** Android has to be asked for the camera first. */
    val asks: Boolean = false,
    /** Silicons on the call, or being called, as the carbon knows them. */
    val silicons: List<String> = emptyList(),
    /** They can see this carbon while the camera here is on, as the newest grant says. */
    val sees: Boolean = false,
    /** This phone's screen is shown, in the camera's place: there is one picture of each person. */
    val sharing: Boolean = false,
    /** The button for it is there. */
    val shares: Boolean = false,
) {
    /** Somebody else's camera is on, or their screen: they fill the screen. */
    val staged: Boolean get() = people.any { it.feed != null }
    val any: Boolean get() = staged || own != null
    /** "Scout can see your video", or that it can't: from the moment a camera comes on, whoever's. */
    val watched: String?
        get() = silicons.takeIf { it.isNotEmpty() && (any || wanted) && !sharing }?.let { "${Calls.namesOf(it)} ${if (sees) "can" else "can’t"} see your video" }
    /** What is said of this phone's screen while it is shown, and of the silicons on the call. */
    val shown: String?
        get() = if (!sharing) null else "You’re sharing your screen" + if (silicons.isEmpty()) "" else ". ${Calls.namesOf(silicons)} ${if (sees) "can" else "can’t"} see it"
    /** Somebody else shows their screen. */
    val shower: Seen? get() = people.firstOrNull { it.feed?.screen == true }
}

/**
 * The camera on a call. It never comes on by itself: only the carbon's own press, a video call they
 * placed or answered with video, or a call moved here with its camera on. It waits for the voice, and
 * pauses while the call is not on the screen, on hold, or taking a message. The phone's screen goes in its
 * place ([share]), and stays while they are in other apps: that is what it is for.
 */
class CallCamera(private val app: Application, private val scope: CoroutineScope, private val media: CallMedia, private val seat: () -> Seat, private val lookAgain: () -> Unit) {
    private val _sight = MutableStateFlow(Sight())
    val sight: StateFlow<Sight> = _sight.asStateFlow()

    private var call: RingCall? = null
    private var ui: CallUi? = null
    private var lost = false
    private var began = false
    private var wanted = false
    private var trouble: Trouble? = null
    private var quiet: Job? = null
    /** The call's screen is up, or its picture in picture. */
    private var front = false
    private var asking = false
    private var sees = false
    private var running = false
    private var cameras = 0
    private var sharing = false
    private var casts = 0
    private val strangers = HashSet<String>()

    init {
        media.onCameraTrouble = { t -> scope.launch { failed(t) } }
        media.onScreenOff = { unshare() }
        scope.launch { media.cameras.collect { refresh() } }
        scope.launch { media.own.collect { refresh() } }
        scope.launch { media.speakers.collect { refresh() } }
    }

    /** A call begins, [camera]: with their camera on. */
    fun begin(camera: Boolean) {
        call = null
        ui = null
        lost = false
        began = camera
        wanted = camera
        running = false
        asking = false
        sees = false
        sharing = false
        cameras = CallMedia.cameras(app)
        strangers.clear()
        say(null)
        refresh()
    }

    /** How the call goes now. */
    fun show(call: RingCall?, ui: CallUi?, lost: Boolean) {
        this.call = call
        this.ui = ui
        this.lost = lost
        // A message is sound only, and a call with no sound has no picture either.
        if (call?.state == "voicemail" || lost || ui?.over == true) { wanted = false; unshare() }
        refresh()
    }

    fun want(on: Boolean) {
        if (on) unshare()
        wanted = on
        asking = false
        say(null)
        refresh()
    }

    /** Whether silicons can see this carbon, as each new grant says ("silicon_video"). */
    fun sees(on: Boolean) {
        sees = on
        refresh()
    }

    fun flip() = media.flip()

    /** Shows this phone's screen, or one app of it, as Android let them choose: [allowed] is its yes, good for once. The camera makes way. */
    fun share(allowed: Intent) {
        if (sharing || !_sight.value.shares) return
        wanted = false
        sharing = true
        say(null)
        refresh()
        // Android lets an app see the screen only once its service says that it does.
        CallService.uses()
        val mine = ++casts
        scope.launch {
            if (media.showScreen(allowed) || !sharing || mine != casts) return@launch
            unshare()
            say(Trouble.NotShared)
            refresh()
        }
    }

    fun unshare() {
        if (!sharing) return
        sharing = false
        media.hideScreen()
        refresh()
        if (front) CallService.uses()
    }

    /** The room is gone, and the screen with it: Android's yes was for that one. Says whether it was shown. */
    fun dropped(): Boolean = sharing.also { unshare() }

    val casting: Boolean get() = sharing

    fun front(on: Boolean) {
        if (front == on) return
        front = on
        refresh()
    }

    /** Android is being asked. */
    fun asked() { asking = true; refresh() }

    fun answered(ok: Boolean) {
        asking = false
        if (!ok && !granted(app)) { wanted = false; say(Trouble.Denied) }
        refresh()
    }

    private fun failed(t: Trouble) {
        running = false
        // Android took it while the call was not in front: it comes back with the call.
        if (front) { wanted = false; say(t) }
        refresh()
    }

    private fun say(t: Trouble?) {
        trouble = t
        quiet?.cancel()
        if (t != null) quiet = scope.launch { delay(if (t == Trouble.Denied) 12_000 else 8_000); trouble = null; refresh() }
    }

    private fun refresh() {
        val ui = ui
        val c = call
        val joined = ui?.joined == true && !ui.over
        val me = media.identity?.split(':')?.getOrNull(1) ?: seat().me?.account?.uuid
        val on = if (joined) media.cameras.value else emptyMap()
        val talking = media.speakers.value
        val others = if (c == null || ui?.over == true) emptyList() else othersOn(c, me)
        val people = others.map { o -> Seen(o.key, asContact(o.who), feedOf(o, on), o.identity != null && o.identity in talking) }
        // Somebody's camera came before Ring's word of who they are: Ring is asked at once.
        if (on.keys.filter { id -> others.none { it.identity == id || it.key == uuidIn(id) } }.count { strangers.add(it) } > 0) lookAgain()
        // Told only once in the room: what this phone's grant says of silicons is known by then.
        val company = if (c == null || !joined) emptyList() else companyOn(c, me)
        val alone = company.isNotEmpty() && company.all { it.isSilicon }
        // Alone with silicons that can't see, it would be on for nobody. It goes off for good: whoever comes next doesn't turn it on.
        if (alone && !sees) wanted = false
        val seen = cameraCan(c?.state, c?.video, began, joined, lost, others.any { sees || !it.who.isSilicon }, alone, sees, wanted, hasCamera = true)
        val may = seen && cameras > 0
        val ok = granted(app)
        val run = may && cameraRuns(wanted, joined, ok, held = ui?.held == true, front)
        if (run != running) {
            running = run
            media.setCamera(run)
            // The call's service says it uses the camera; Android takes that only from an app in front.
            if (front) CallService.uses()
        }
        _sight.value = Sight(may, wanted, media.own.value, people, trouble, asks = may && wanted && front && !ok && !asking, silicons = company.filter { it.isSilicon }.map { asContact(it).label }, sees = sees,
            sharing = sharing, shares = sharing || (seen && ui?.phase == Phase.On && seat().repo.features.value.shareScreen))
    }

    val filming: Boolean get() = running

    companion object {
        fun granted(context: Context): Boolean = ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED
    }
}

/** Somebody else on a call, as Ring says: their account, and who they are in its room. */
data class Other(val key: String, val who: Who, val identity: String?)

/** As the carbon's own list of chats names and draws them; Ring's word for somebody who isn't there. */
fun asContact(who: Who): Who = Beetle.calls.seat.repo.known(who.copy(name = "")).let { if (it.name.isBlank()) who else it }

fun uuidIn(identity: String): String? = identity.split(':').getOrNull(1)?.takeIf { it.isNotBlank() }

/** Who else is on [call]; [me] is this carbon's own account, on whichever device. */
fun othersOn(call: RingCall, me: String?): List<Other> = call.participants.filter { it.state == "joined" }.mapNotNull { p ->
    val a = p.account
    val key = a.uuid?.ifBlank { null } ?: a.id.ifBlank { null } ?: return@mapNotNull null
    if (me != null && a.uuid == me) null else Other(key, Who(id = a.id, name = a.name, pfp = a.pfpUrl, uuid = a.uuid, kind = a.kind), p.mediaIdentity)
}.distinctBy { it.key }

/** Everybody else [call] is with: on it, still called, or picked up a moment ago and not in the room yet. */
fun companyOn(call: RingCall, me: String?): List<Who> {
    fun keyOf(a: RingAccount) = a.uuid?.ifBlank { null } ?: a.id
    val left = call.participants.filter { it.state != "joined" }.map { keyOf(it.account) }
    val called = call.invitations.mapNotNull { i -> i.to?.takeIf { a -> keyOf(a).isNotBlank() && (me == null || a.uuid != me) && (i.state == "ringing" || (i.state == "accepted" && keyOf(a) !in left)) } }
    return (othersOn(call, me).map { it.key to it.who } + called.map { keyOf(it) to Who(id = it.id, name = it.name, pfp = it.pfpUrl, uuid = it.uuid, kind = it.kind) }).distinctBy { it.first }.map { it.second }
}

/** [o]'s camera among those that are [on]: by who Ring says they are in the room, else by their account (they moved to another device a moment ago). */
fun feedOf(o: Other, on: Map<String, Feed>): Feed? = o.identity?.let { on[it] } ?: on.entries.firstOrNull { uuidIn(it.key) == o.key }?.value

/**
 * Whether the camera button is there: Ring has video ([video] is said at all), and there is somebody on the call
 * to see it ([eyes]: a person, or a silicon that can), or it is a video call from the start. With silicons
 * [alone], only while they can see it ([sees]). Never while a message is left.
 */
fun cameraCan(state: String?, video: Boolean?, began: Boolean, joined: Boolean, lost: Boolean, eyes: Boolean, alone: Boolean, sees: Boolean, wanted: Boolean, hasCamera: Boolean): Boolean =
    hasCamera && joined && !lost && video != null && state != "voicemail" && (if (alone) sees else wanted || began || (state == "active" && eyes))

/** Whether the camera runs: wanted, allowed by Android, the voice out, and the call where they can see it. */
fun cameraRuns(wanted: Boolean, joined: Boolean, granted: Boolean, held: Boolean, front: Boolean): Boolean = wanted && joined && granted && !held && front

/** What is wrong when no pictures come ([last]: when the last one did, 0 for never; [began]: when it was opened). A slow phone gets its time. */
fun stalled(began: Long, last: Long, now: Long): Trouble? = when {
    last == 0L && now - began > 12_000 -> Trouble.Busy
    last > 0L && now - last > 10_000 -> Trouble.Stopped
    else -> null
}

/** Even tiles for [n] people in [w] by [h], [gap] apart, with as much room for a face as they can have: the largest square in one wins. */
data class Grid(val cols: Int, val rows: Int)

fun gridOf(n: Int, w: Float, h: Float, gap: Float): Grid {
    var best = Grid(1, maxOf(1, n))
    var most = -1f
    for (cols in 1..maxOf(1, n)) {
        val rows = ceil(n / cols.toFloat()).toInt().coerceAtLeast(1)
        val size = min((w - gap * (cols - 1)) / cols, (h - gap * (rows - 1)) / rows)
        if (size > most + 0.5f) { most = size; best = Grid(cols, rows) }
    }
    return best
}

/** Whom a small picture shows: who shows their screen, else who was heard last, of those with a camera on; else the first of them. */
fun smallOne(people: List<Seen>, heard: String?): Seen? = people.filter { it.feed != null }.let { on -> on.firstOrNull { it.feed?.screen == true } ?: on.firstOrNull { it.key == heard } ?: on.firstOrNull() }
