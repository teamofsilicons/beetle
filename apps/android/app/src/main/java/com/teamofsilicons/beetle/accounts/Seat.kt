package com.teamofsilicons.beetle.accounts

import android.app.Application
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import androidx.compose.runtime.mutableStateOf
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.computers.Computers
import com.teamofsilicons.beetle.data.Drafts
import com.teamofsilicons.beetle.data.Kept
import com.teamofsilicons.beetle.data.Me
import com.teamofsilicons.beetle.data.Prefs
import com.teamofsilicons.beetle.data.Repo
import com.teamofsilicons.beetle.data.SessionStore
import com.teamofsilicons.beetle.data.Sessions
import com.teamofsilicons.beetle.data.Who
import com.teamofsilicons.beetle.data.asWho
import com.teamofsilicons.beetle.net.Api
import com.teamofsilicons.beetle.notify.Notifier
import com.teamofsilicons.beetle.org.Unread
import com.teamofsilicons.beetle.org.orgWho
import com.teamofsilicons.beetle.phone.Phone
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.asContextElement
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.job
import kotlinx.coroutines.withContext
import java.io.File
import java.util.concurrent.ConcurrentHashMap
import kotlin.coroutines.ContinuationInterceptor
import kotlin.coroutines.CoroutineContext
import kotlin.properties.ReadOnlyProperty
import kotlin.properties.ReadWriteProperty
import kotlin.reflect.KProperty

/**
 * One account on this phone, and everything that is kept apart for it: its sign-in, its chats and drafts, what it
 * allowed silicons on the phone, what it is sending. Several are signed in side by side (data/Accounts.kt), and all
 * of them work: the one on screen, and the others for their messages, calls and rules.
 *
 * Nothing says for itself which account it is for. Work that runs for one runs in its [scope] (or [inside] it), and
 * `Beetle.repo`, `Beetle.api` and the rest are then its own, whichever account is on screen meanwhile. So what was
 * begun in one account ends in it, also when they switch to another one halfway.
 *
 * [slot] is where it keeps things on the phone. The first account has the places Beetle always used (""), so who
 * updates finds everything where it was.
 */
class Seat(val app: Application, sessions: Sessions, val slot: String) {
    /** Work with this in its context is for this account. */
    val bound: CoroutineContext = working.asContextElement(this)
    private val job = SupervisorJob(Beetle.always.coroutineContext.job)
    /** Its own work, until it is signed out. */
    val scope = CoroutineScope(job + Dispatchers.Main.immediate + bound)

    private fun <T> part(make: () -> T): Lazy<T> = lazy { inside(make) }

    val store = SessionStore(sessions, slot)
    val prefs: Prefs by part { Prefs(app, slot) }
    val drafts: Drafts by part { Drafts(app, store) }
    val kept: Kept by part { Kept(app, scope, named("kept")) }
    val api: Api by part { Api(store) }
    val repo: Repo by part { repoMade = true; Repo(api, store, prefs, drafts, scope, kept, this) }
    val notifier: Notifier by part { Notifier(app, this) }
    val phone: Phone by part { Phone(app, api, prefs, scope, this) }
    val computers: Computers by part { Computers(api, prefs, scope) }
    val loudness: Loudness by part { Loudness(this) }
    @Volatile private var repoMade = false

    /** The id of its account; "" for nobody's. */
    val id: String get() = store.current?.accountId.orEmpty()
    val signedIn: Boolean get() = store.current != null

    private val _shut by lazy { MutableStateFlow(prefs.shut) }
    /** Its organization doesn't let Beetle in for now: the app it hasn't allowed ("" when that isn't known). The sign-in stays. Null when all is well. */
    val shut: StateFlow<String?> get() = _shut
    internal fun shut(app: String?) { if (app == _shut.value) return; _shut.value = app; prefs.shut = app }
    /** Something of it can show, ring and run. */
    val open: Boolean get() = signedIn && shut.value == null

    private val before: Me? by part { if (repoMade) null else kept.read("me", Me.serializer()) }
    /** Who it is, as last known: without reading everything else of an account that is not on screen. */
    val me: Me? get() = if (repoMade) repo.me.value else before
    val who: Who get() = me?.account?.asWho() ?: Who(id = id, name = id.removePrefix("c:"), kind = "carbon")
    /** Where it is: an organization's name, or null for a person's own account. */
    val place: String? get() = me?.org?.name ?: me?.space?.takeIf { it.kind == "organization" }?.name

    /** Its organization, as a face in a list. */
    val org: Who? get() = me?.org?.let { orgWho(it.orgId, it.name, it.logo) }
    /** They said they use Beetle with it. A sign-in of their own that only served to open an organization is no Beetle of its own. */
    val chosen: Boolean get() = me?.start != "choose"

    /** What tells it from the others where something of it shows outside of it: nothing while it is the only one. */
    val label: String? get() = if (Beetle.accounts.several) place ?: "Individual" else null

    private val _unread by lazy { MutableStateFlow(Unread(prefs.unreadChats, prefs.unreadCalls)) }
    /** What is unread in it, as last heard: shown while another account is on screen. */
    val unread: StateFlow<Unread> get() = _unread
    fun unread(now: Unread) { if (now == _unread.value) return; _unread.value = now; prefs.unreadChats = now.chats; prefs.unreadCalls = now.calls }

    // ---------- its places on the phone ----------

    /** [name], for this account alone. */
    fun named(name: String): String = if (slot.isEmpty()) name else "$name-$slot"
    fun shared(name: String): SharedPreferences = app.getSharedPreferences(named(name), Context.MODE_PRIVATE)

    // ---------- working for it ----------

    /** Runs [work] for this account. */
    fun <T> inside(work: () -> T): T {
        val was = working.get()
        working.set(this)
        try { return work() } finally { working.set(was) }
    }

    /**
     * The same, for work that waits. Where what drives the caller isn't a dispatcher (a clock of its own, as in tests), coroutines
     * would leave this account set behind them on that thread; then the work goes through the main one's.
     */
    suspend fun <T> within(work: suspend () -> T): T =
        withContext(if (currentCoroutineContext()[ContinuationInterceptor] is CoroutineDispatcher) bound else bound + Dispatchers.Main.immediate) { work() }

    private val own = ConcurrentHashMap<Any, Any>()
    @Suppress("UNCHECKED_CAST")
    internal fun <T : Any> own(whose: Any, make: () -> T): T = own[whose] as T? ?: synchronized(own) { own[whose] as T? ?: inside(make).also { own[whose] = it } }

    /** Signed out: whatever still ran for it stops. */
    internal fun end() { job.cancel(); own.clear() }

    override fun toString() = "Seat(${slot.ifEmpty { "first" }})"

    companion object {
        private val working = ThreadLocal<Seat?>()
        /** Whose work runs here now; null for none in particular. */
        val running: Seat? get() = working.get()
        /** For work of no account in particular: what it asks for is the account's on screen. */
        val nobody: CoroutineContext = working.asContextElement(null)

        /** Takes what an account kept at [slot] off the phone. Its drafts are under its own name and not in this. */
        fun clean(app: Application, slot: String) {
            fun at(name: String) = if (slot.isEmpty()) name else "$name-$slot"
            runCatching { File(app.filesDir, at("kept")).deleteRecursively() }
            runCatching { File(app.filesDir, at("actions")).deleteRecursively() }
            app.getSharedPreferences(at("beetle-phone"), Context.MODE_PRIVATE).edit().clear().apply()
            app.getSharedPreferences(at(com.teamofsilicons.beetle.today.Today.KEPT), Context.MODE_PRIVATE).edit().clear().apply()
            Prefs(app, slot).clearForSignOut()
        }

        const val ACCOUNT = "account"
        private const val MARK = "com.teamofsilicons.beetle.account."

        /** The account an intent of Beetle's own is for. One from before there were several is for the first. Null when that account isn't here any more. */
        fun of(intent: Intent?): Seat? {
            val id = intent?.getStringExtra(ACCOUNT)
            return if (id == null) Beetle.accounts.all.value.firstOrNull { it.slot.isEmpty() } ?: Beetle.accounts.now.value else Beetle.accounts.of(id)
        }

        /** Says [seat]'s account in an intent, in a way Android tells apart (it does not look at extras). */
        fun Intent.forSeat(seat: Seat = Beetle.seat): Intent = apply {
            if (seat.id.isNotEmpty()) putExtra(ACCOUNT, seat.id)
            if (seat.slot.isNotEmpty()) addCategory(MARK + seat.slot)
        }
    }
}

/** Something every account has one of its own of. Whoever asks gets that of the account it works for. */
class Own<T : Any>(private val make: () -> T) : ReadOnlyProperty<Any?, T> {
    override fun getValue(thisRef: Any?, property: KProperty<*>): T = Beetle.seat.own(this, make)
}
fun <T : Any> own(make: () -> T) = Own(make)

/** The same for what changes: a page that shows it follows. */
class OwnState<T>(private val first: () -> T) : ReadWriteProperty<Any?, T> {
    private fun state() = Beetle.seat.own(this) { mutableStateOf(first()) }
    override fun getValue(thisRef: Any?, property: KProperty<*>): T = state().value
    override fun setValue(thisRef: Any?, property: KProperty<*>, value: T) { state().value = value }
}
fun <T> ownState(first: () -> T) = OwnState(first)
