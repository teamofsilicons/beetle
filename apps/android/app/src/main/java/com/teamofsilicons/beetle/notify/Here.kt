package com.teamofsilicons.beetle.notify

import android.app.Application
import android.app.KeyguardManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.PowerManager
import android.os.SystemClock
import androidx.core.content.ContextCompat
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.ProcessLifecycleOwner
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.accounts.own
import com.teamofsilicons.beetle.data.json
import com.teamofsilicons.beetle.net.ApiError
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.Job
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch

/** What Beetle is told of the carbon and this app (`POST /api/feed/:tab/here`). [idle]: seconds since they last touched it. */
data class Said(val here: Boolean, val idle: Long, val speaks: Boolean, val front: Boolean)

/**
 * Whether the carbon is using Beetle on this phone: the app in front, the screen on and unlocked, and when
 * they last touched it. Each change gives what Beetle has to hear now, or null when it knows. Apart from
 * Android, so it can be tried with a clock of its own ([Here] is the part that listens to the phone).
 */
class Presence(private val clock: () -> Long) {
    private var front = false
    private var awake = true
    private var speaks = false
    private var touched = 0L
    private var told: Said? = null

    /** Somebody can see what Beetle shows: a chat on screen is read, and needs no notification. */
    val looking: Boolean get() = front && awake

    /** The app came to the front, or left it. Coming to it counts as a touch. */
    fun front(on: Boolean): Said? { if (on && !front) touched = clock(); front = on; return changed() }

    /** The screen is on and unlocked, or not (any more). */
    fun awake(on: Boolean): Said? { if (on && !awake && front) touched = clock(); awake = on; return changed() }

    /** Whether Android lets the app show notifications. */
    fun speaks(on: Boolean): Said? { speaks = on; return changed() }

    /** A touch, or a letter typed: said at once after a while without one, so this phone is where they are from the first. */
    fun touch(): Said? {
        val since = clock() - touched
        touched = clock()
        return if (looking && since >= BACK) say() else null
    }

    /** Every half minute, while they are here. */
    fun beat(): Said? = if (looking) say() else null

    /** The feed opened anew: it knows nothing of this app yet. */
    fun opened(): Said = say()

    private fun now() = Said(looking, ((clock() - touched) / 1000).coerceAtLeast(0), speaks, looking)
    private fun say() = now().also { told = it }
    private fun changed(): Said? = now().let { n -> if (told?.let { it.here == n.here && it.speaks == n.speaks } == true) null else say() }

    companion object {
        /** Without a touch for this long, the next one is news. */
        const val BACK = 10_000L
        const val EVERY = 30_000L
    }
}

/**
 * Says things to Beetle one after the other, always the newest ([send]: whether it arrived). One that did not
 * is said again after [every], as it is by then ([again]): also that they are gone, for which no beat would come.
 */
@OptIn(ExperimentalCoroutinesApi::class)
internal class Teller(private val scope: CoroutineScope, private val every: Long, private val send: suspend (Said) -> Boolean, private val again: () -> Unit) {
    private val out = Channel<Said>(Channel.CONFLATED)
    private val waiting = MutableStateFlow(false)
    private var later: Job? = null

    fun say(s: Said) { waiting.value = true; out.trySend(s) }

    /** Returns once the last thing said was answered, or could not be sent. */
    suspend fun settled() { waiting.first { !it } }

    fun start() = scope.launch {
        for (s in out) {
            val went = send(s)
            later?.cancel()
            if (!went) later = scope.launch { delay(every); again() }
            if (out.isEmpty) waiting.value = false
        }
    }
}

/**
 * Where the carbon is, as far as this phone can tell, said to Beetle; and what Beetle makes of it: which of
 * their devices sounds (server/attention.js). This app does as the feed says ([how]). Said once, as the account on
 * screen, it counts for all of them.
 */
class Here(private val app: Application, private val scope: CoroutineScope) {
    private val presence = Presence { SystemClock.elapsedRealtime() }
    private val teller = Teller(scope, Presence.EVERY, ::post) { if (tab != null) tell(presence.opened()) }
    private var beating: Job? = null
    /** The feed that is open, by its name: null while none is. */
    @Volatile private var tab: String? = null

    /** What the feed said of one account since it opened. */
    private class Word { @Volatile var how: String? = null }
    private val word by own { Word() }

    /** How this phone notifies them now, in the feed's word: `aloud`, or not. Null while no feed is open. For each account, as one can be muted. */
    val how: String? get() = if (tab == null) null else word.how ?: "aloud"

    /** Whether the feed has said [how] since it opened: a Beetle that does marks what is `seen`. */
    val told: Boolean get() = tab != null && word.how != null

    @Volatile var looking = false
        private set


    /** They began to look at the app, or stopped (the screen locked, another app came): the chat on screen is told. */
    var onLooking: (Boolean) -> Unit = {}

    fun start() {
        teller.start()
        ProcessLifecycleOwner.get().lifecycle.addObserver(object : DefaultLifecycleObserver {
            override fun onResume(owner: LifecycleOwner) { tell(presence.awake(awake())); tell(presence.speaks(Notifier.allowed(app))); tell(presence.front(true)) }
            override fun onPause(owner: LifecycleOwner) { tell(presence.front(false)) }
        })
        // The lock comes before Android puts the app away, and a call's screen stays over it.
        ContextCompat.registerReceiver(app, object : BroadcastReceiver() {
            override fun onReceive(context: Context, intent: Intent) {
                tell(presence.awake(intent.action != Intent.ACTION_SCREEN_OFF && awake()))
                // They look at the phone: a message that still lacks its words gets them now, not when Android next thinks of it.
                if (intent.action != Intent.ACTION_SCREEN_OFF) scope.launch(Dispatchers.Default) { Beetle.accounts.each { Arrivals.again() } }
            }
        }, IntentFilter().apply { addAction(Intent.ACTION_SCREEN_OFF); addAction(Intent.ACTION_SCREEN_ON); addAction(Intent.ACTION_USER_PRESENT) }, ContextCompat.RECEIVER_NOT_EXPORTED)
    }

    fun touch() { presence.touch()?.let(::tell) }

    /** The feed [tab] is open (again): until it says otherwise, this phone sounds. */
    fun opened(tab: String) { this.tab = tab; Beetle.accounts.each { word.how = null } }

    /** The feed said hello: now it takes word of this app. */
    fun hello() { presence.speaks(Notifier.allowed(app)); tell(presence.opened()) }

    fun attention(how: String?) { word.how = how ?: "aloud" }

    fun closed() { tab = null }

    /** Once Beetle has answered what this phone said last, or could not be reached. */
    suspend fun settled() = teller.settled()

    /** False when it did not arrive. A Beetle that knows nothing of this (404) has heard all it ever will. */
    private suspend fun post(s: Said): Boolean {
        val t = tab ?: return true
        return try {
            Beetle.accounts.now.value.api.post("/api/feed/$t/here", json("here" to s.here, "idle" to s.idle, "speaks" to s.speaks, "front" to s.front, "items" to true, "notices" to if (Notifier.allowed(app)) "on" else "off"))
            true
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            (e as? ApiError)?.status == 404
        }
    }

    private fun awake(): Boolean =
        app.getSystemService(PowerManager::class.java).isInteractive && !app.getSystemService(KeyguardManager::class.java).isKeyguardLocked

    private fun tell(s: Said?) {
        val was = looking
        looking = presence.looking
        if (was != looking) { onLooking(looking); if (looking) beat() }
        if (s != null) teller.say(s)
    }

    private fun beat() {
        if (beating?.isActive == true) return
        beating = scope.launch { while (looking) { delay(Presence.EVERY); tell(presence.speaks(Notifier.allowed(app))); tell(presence.beat()) } }
    }
}
