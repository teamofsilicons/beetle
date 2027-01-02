package com.teamofsilicons.beetle.data

import android.app.Application
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.accounts.Loud
import com.teamofsilicons.beetle.accounts.Mute
import com.teamofsilicons.beetle.accounts.Seat
import com.teamofsilicons.beetle.net.Api
import com.teamofsilicons.beetle.net.ApiError
import com.teamofsilicons.beetle.notify.Arrivals
import com.teamofsilicons.beetle.org.DeviceAccount
import com.teamofsilicons.beetle.org.DeviceAccounts
import com.teamofsilicons.beetle.org.NotifyNow
import com.teamofsilicons.beetle.org.Unread
import com.teamofsilicons.beetle.org.roleName
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.serialization.json.jsonObject
import java.security.MessageDigest
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.serialization.json.JsonObject
import kotlinx.coroutines.async
import kotlinx.coroutines.delay
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.update
import kotlinx.serialization.json.JsonNull
import kotlinx.coroutines.Job

/** One of the accounts of this phone, as a list shows it: [title] and [detail] tell it from the others. */
data class AccountHere(
    val who: Who, val title: String, val detail: String? = null,
    /** Its organization, whose mark stands at the corner of the photo: two accounts of one person look alike otherwise. */
    val org: Who? = null,
    val unread: Int = 0, val muted: Boolean = false,
    /** "ok"; "ended": it ended somewhere else, a press signs in again; "blocked": its organization doesn't let Beetle in. */
    val state: String = "ok", val why: String? = null,
) { val id: String get() = who.uuid ?: who.id }

/** What is said once about an account that went: "No longer a member". */
data class Gone(val who: Who, val place: String?, val why: String, /** With "blocked": the app that isn't allowed. */ val app: String? = null)

/**
 * The accounts on this phone: their own, and those of their organizations. Each is a sign-in of its own, with its own
 * chats, drafts, files and rules (accounts/Seat.kt), and they are never merged. One of them is on screen ([now]); all of
 * them get their messages and calls. Switching signs nothing out.
 */
class Accounts(private val app: Application, val sessions: Sessions) {
    private val _all = MutableStateFlow(sessions.now.list.map { Seat(app, sessions, it.slot) })
    /** In the order they came. */
    val all: StateFlow<List<Seat>> = _all.asStateFlow()
    private val _now = MutableStateFlow(shown() ?: Seat(app, sessions, ""))
    /** The one on screen. With nobody signed in, one with no sign-in. */
    val now: StateFlow<Seat> = _now.asStateFlow()

    private val _device = MutableStateFlow<DeviceAccounts?>(null)
    /** What Beetle last said of the accounts on this phone: what is unread in each, and the organizations they could open here. */
    val device: StateFlow<DeviceAccounts?> = _device.asStateFlow()

    private val _gone = MutableStateFlow<Gone?>(null)
    /** An account went without their doing: said once, over whatever page is open. */
    val gone: StateFlow<Gone?> = _gone.asStateFlow()
    fun goneSeen() { _gone.value = null }

    private val _events = MutableSharedFlow<Pair<Seat, JsonObject>>(extraBufferCapacity = 128)
    /** What the one stream says, and whose it is: for what hears of all accounts, as calls do. */
    val events: SharedFlow<Pair<Seat, JsonObject>> = _events.asSharedFlow()
    internal suspend fun heard(seat: Seat, ev: JsonObject) = _events.emit(seat to ev)

    init { _all.value.forEach(::follow) }

    private fun shown(): Seat? = sessions.now.at?.let { s -> _all.value.firstOrNull { it.slot == s.slot } }

    /** The account with [id] (also one it had before). */
    fun of(id: String?): Seat? = if (id.isNullOrBlank()) null else _all.value.firstOrNull { it.id == id } ?: _all.value.firstOrNull { s -> sessions.of(s.slot)?.was?.contains(id) == true }
    fun byKey(key: String): Seat? = _all.value.firstOrNull { it.who.let { w -> (w.uuid ?: w.id) == key } }

    /** More than one Beetle is here: what an account is called is then said where it matters. */
    val several: Boolean get() = _all.value.count { it.chosen } > 1
    /** No other account has anything on this phone. */
    val only: Boolean get() = _all.value.size < 2
    /** As many as fit on one device. */
    val full: Boolean get() = _all.value.size >= (_device.value?.max ?: MOST)

    /** Their own account on this phone, not an organization's: organizations are made and joined with it, whichever is on screen. */
    val individual: Seat? get() = _all.value.filter { s -> s.signedIn && s.me.let { if (it == null) '.' !in s.id else it.org == null && it.space?.kind != "organization" } }.let { l -> l.firstOrNull { it === _now.value } ?: l.firstOrNull() }

    /** Does [work] for each of them, as that account. */
    fun each(work: (Seat) -> Unit) = _all.value.forEach { s -> s.inside { work(s) } }

    // ---------- the list ----------

    /**
     * As a list shows them: the one on screen first, then the others in the order they came, as a place in a list is learned,
     * then what ended elsewhere. Somebody with one account and no organization has nothing to tell apart.
     */
    fun rows(all: List<Seat> = _all.value, now: Seat = _now.value, said: DeviceAccounts? = _device.value, ended: List<Ended> = sessions.now.ended): List<AccountHere> {
        val shown = all.filter { it === now || it.chosen }
        val more = shown.size + ended.size > 1
        return shown.sortedByDescending { it === now }.map { s ->
            val its = said?.accounts?.firstOrNull { it.account.id == s.id }
            val place = s.place ?: "Individual"
            val state = if (s.shut.value != null || its?.state == "blocked") "blocked" else "ok"
            val why = s.shut.value?.ifEmpty { null } ?: its?.why
            if (s === now) AccountHere(
                s.who, title = s.who.label, detail = if (more || s.place != null) listOfNotNull(s.id, listOfNotNull(place, roleName(s.me?.org?.role).ifBlank { null }).joinToString(" · ")).joinToString("\n") else s.id.ifBlank { null },
                org = s.org, muted = its?.notify?.muted == true, state = state, why = why,
            )
            else AccountHere(
                s.who, title = place, detail = if (state == "blocked") "Not allowed by its organization" else s.id,
                org = s.org, unread = s.unread.value.all, muted = its?.notify?.muted == true, state = state, why = why,
            )
        } + ended.map { AccountHere(it.who, title = it.place ?: "Individual", detail = "Sign in again", state = "ended", why = it.why) }
    }

    // ---------- switching ----------

    /**
     * Shows [seat]: its chats as last known at once, and the news behind them. The one before goes on getting its messages
     * and calls. [passing]: only while a window of its own is in front; Beetle opens on the one they chose.
     */
    fun use(seat: Seat, passing: Boolean = false) {
        val was = _now.value
        if (!passing && seat.signedIn) sessions.change { it.copy(used = (listOf(seat.slot) + it.used).distinct().filter { s -> it.list.any { one -> one.slot == s } }) }
        if (was === seat) return
        was.inside { was.repo.stopFeed(); was.repo.focus(null, null) }
        _now.value = seat
        if (seat.signedIn && Beetle.foreground) seat.inside { seat.repo.startFeed(); DraftSync.resume() }
    }

    // ---------- coming ----------

    /**
     * Takes the one-time code Beetle handed back after Silicon Accounts, with this phone's secret half. An account
     * that is here already is signed in once more: what is written and waiting stays. Another one joins it.
     */
    suspend fun redeem(code: String, verifier: String): Seat? {
        val api = _now.value.api
        // With the sign-ins there are: Beetle renews one it knows, and doesn't make a second of it.
        val r = api.request("POST", "/api/auth/app/redeem", json("code" to code, "verifier" to verifier), beside = true).jsonObject
        val sid = r.str("sid") ?: return null
        val who = r.obj("account")?.let { runCatching { it.decode<Account>() }.getOrNull() }
        return add(SignIn(base = api.base, sid = sid, accountId = who?.id.orEmpty()), who)
    }

    fun add(signIn: SignIn, who: Account? = null): Seat {
        sessions.change { s -> s.copy(ended = s.ended.filterNot { it.who.id == signIn.accountId || (who?.uuid != null && it.who.uuid == who.uuid) }) }
        val same = of(signIn.accountId) ?: who?.uuid?.let { u -> _all.value.firstOrNull { it.me?.account?.uuid == u } }
        if (same != null) {
            same.inside { known(same, signIn.accountId); same.store.save(signIn) }
            _now.value.let { it.inside { it.repo.feedAnew() } }
            return same
        }
        val slot = if (_all.value.none { it.slot.isEmpty() }) "" else slotOf(signIn)
        // Whoever was here before left nothing; should a sign-out have been cut off halfway, the rest of it goes now.
        Seat.clean(app, slot)
        sessions.change { s -> s.copy(list = s.list + SignedIn(slot, signIn)) }
        val seat = Seat(app, sessions, slot)
        _all.value += seat
        follow(seat)
        named()
        return seat
    }

    /** Beetle says this account goes by [id] now: a handle in an organization can change. What it keeps on the phone stays its own. */
    internal fun known(seat: Seat, id: String) {
        val from = seat.store.current ?: return
        if (id.isBlank() || from.accountId == id) return
        val to = from.copy(accountId = id)
        if (from.accountId.isNotBlank()) seat.drafts.renamed(from, to)
        seat.store.save(to)
    }

    /** One came or went, or its organization has another name: Android's settings call each by its own. */
    fun named() = each { it.notifier.channels() }

    /** What an account keeps on the phone is under this, and under nothing that says whose it is. */
    private fun slotOf(s: SignIn) = MessageDigest.getInstance("SHA-256").digest("${s.base}|${s.accountId}".toByteArray()).take(5).joinToString("") { "%02x".format(it) }

    private fun follow(seat: Seat) {
        // Said once: with the step on screen nothing else asks.
        seat.scope.launch { seat.api.stops.collect { if (seat.repo.me.value?.trust?.must != true) seat.repo.readMe() } }
        seat.scope.launch { seat.api.shut.collect { shut(seat, it) } }
        seat.scope.launch {
            seat.api.signedOut.collect { over ->
                // Any 401 may be one thing's own. Who this is says whether the sign-in is over.
                if (over.sid != seat.store.current?.sid) return@collect
                val why = try { seat.api.get("/api/me"); return@collect } catch (e: ApiError) { if (e.status != 401) return@collect else whyOver(seat) }
                ended(seat, why)
            }
        }
    }

    /** Beetle says for a while why a sign-in ended. */
    private suspend fun whyOver(seat: Seat): String =
        runCatching { seat.api.request("GET", "/api/device/accounts", beside = true).decode<DeviceAccounts>() }.getOrNull()
            ?.accounts?.firstOrNull { it.account.id == seat.id && it.state == "ended" }?.why ?: "ended"

    // ---------- going ----------

    /** It ended without their doing: signed out elsewhere, taken out of the organization. The others stay. */
    fun ended(seat: Seat, why: String) {
        // (Signed out here, Beetle says so to every window, this one too.)
        if (seat !in _all.value || seat in leaving) return
        if (why == "blocked") return shut(seat, null)
        val who = seat.who
        val place = seat.place
        val left = why == "removed" || why == "left"
        // Somebody with one account comes to the page to sign in, as ever.
        if (_all.value.size > 1 || left) {
            _gone.value = Gone(who, place, why)
            if (!left) sessions.change { s -> s.copy(ended = s.ended.filterNot { it.who.id == who.id } + Ended(who, place, why)) }
        }
        close(seat, keepDrafts = !left)
    }

    /**
     * Its organization doesn't let Beetle in any more: it hasn't allowed [app], where that is known. That is no end: the sign-in, its
     * push token and all that is kept here stay. Until it is allowed, nothing of it shows, rings or runs, and the others go on.
     */
    fun shut(seat: Seat, app: String?) {
        if (seat !in _all.value || seat in leaving) return
        val new = seat.shut.value == null
        seat.shut(app?.ifBlank { null } ?: seat.shut.value.orEmpty())
        _gone.value?.let { if (it.why == "blocked" && it.who.id == seat.id && it.app != seat.shut.value) _gone.value = it.copy(app = seat.shut.value) }
        if (!new) return
        // Not every word of it says which app it is: the list of accounts does.
        if (seat.shut.value.isNullOrEmpty()) read()
        Beetle.calls.forget(seat)
        seat.unread(Unread())
        seat.inside { seat.notifier.clearAll(); seat.phone.rest() }
        if (_now.value !== seat) return
        val next = ready(_all.value - seat)
        if (next == null) { seat.inside { seat.repo.stopFeed() }; return }
        _gone.value = Gone(seat.who, seat.place, "blocked", seat.shut.value)
        use(next)
    }

    /** It is allowed again: everything goes on where it was, and nobody signs in again. */
    fun opened(seat: Seat) {
        if (seat.shut.value == null) return
        seat.shut(null)
        if (_gone.value?.let { it.why == "blocked" && it.who.id == seat.id } == true) _gone.value = null
        seat.scope.launch { seat.repo.load() }
        seat.inside {
            if (_now.value === seat && Beetle.foreground) seat.repo.startFeed()
            seat.phone.restore()
            seat.phone.checkIn(force = true)
        }
        read()
    }

    /** The one to show when another can't be: the one used last of those that work. */
    private fun ready(of: List<Seat>): Seat? = of.filter { it.open && it.chosen }.let { l -> sessions.now.used.firstNotNullOfOrNull { slot -> l.firstOrNull { it.slot == slot } } ?: l.firstOrNull() }

    /** Takes a row that ended off the list. */
    fun putAway(id: String) { sessions.change { s -> s.copy(ended = s.ended.filterNot { (it.who.uuid ?: it.who.id) == id }) } }

    /** What would be lost with [seat]: messages that haven't gone out, and drafts its account doesn't have yet. */
    fun waiting(seat: Seat): Pair<Int, Int> = seat.inside { seat.drafts.run { outboxKeys().sumOf { outbox(it).size } to draftKeys().count { state(it).change != null } } }

    /** Signs them out of this phone, with everything of theirs here. The others stay as they are. */
    suspend fun signOut(vararg gone: Seat) {
        leaving += gone
        coroutineScope {
            gone.map { seat ->
                async(seat.bound) {
                    // While the sign-in still counts, so the others on the call hear it too.
                    if (Beetle.calls.busy && Beetle.calls.seat === seat) Beetle.calls.end()
                    runCatching { seat.api.delete("/api/phone/devices/${Api.enc(seat.prefs.deviceId)}") }
                    runCatching { seat.api.post("/api/auth/logout") }
                }
            }.awaitAll()
        }
        // (The one on screen last: nobody sees the others come and go.)
        gone.sortedBy { it === _now.value }.forEach { close(it, keepDrafts = false) }
        leaving -= gone.toSet()
    }
    private val leaving = HashSet<Seat>()

    private fun close(seat: Seat, keepDrafts: Boolean) {
        if (seat !in _all.value) return
        val left = _all.value - seat
        // Another one is on screen first: nobody sees this one come apart.
        if (_now.value === seat) {
            val next = ready(left) ?: sessions.now.used.firstNotNullOfOrNull { slot -> left.firstOrNull { it.slot == slot } } ?: left.firstOrNull()
            if (next != null) use(next)
        }
        Beetle.calls.forget(seat)
        seat.inside {
            seat.phone.forget()
            if (!keepDrafts) seat.drafts.clearAll()
            seat.repo.forget()
            seat.notifier.gone()
        }
        _all.value = left
        if (_now.value === seat) _now.value = Seat(app, sessions, "")
        seat.end()
        named()
        _device.value = _device.value?.let { d -> d.copy(accounts = d.accounts.filterNot { it.account.id == seat.id }) }
    }

    // ---------- what Beetle says of them ----------

    private var reading: Job? = null
    private var again = false

    /** Reads what is unread in each and which others there could be. */
    fun read(): Job {
        reading?.takeIf { it.isActive }?.let { again = true; return it }
        return Beetle.always.launch {
            do {
                again = false
                val seat = _now.value.takeIf { it.signedIn } ?: return@launch
                val got = try { seat.api.request("GET", "/api/device/accounts", beside = true).decode<DeviceAccounts>() } catch (e: ApiError) { return@launch }
                _device.value = got
                got.accounts.forEach { a ->
                    // By who it is: its id can be another by now.
                    val s = a.account.uuid?.let { u -> _all.value.firstOrNull { it.me?.account?.uuid == u } } ?: of(a.account.id) ?: return@forEach
                    if (a.state == "ended") { ended(s, a.why ?: "ended"); return@forEach }
                    s.inside { known(s, a.account.id) }
                    if (a.state == "blocked") { shut(s, a.why); return@forEach }
                    opened(s)
                    s.unread(a.unread)
                    // Changed on another device while nobody listened here: what this phone keeps of it is read again.
                    if (s.loudness.now.value.let { it == null || it.muted != a.notify.muted || it.quietNow != a.notify.quiet }) s.scope.launch { s.loudness.read() }
                    // The one on screen hears of a change by itself.
                    if (s !== _now.value && a.says(s.me)) s.scope.launch { s.repo.readMe() }
                }
            } while (again)
        }.also { reading = it }
    }

    /**
     * Whose [id] is, for something that came from Beetle. Somebody this phone doesn't know by it can have another id since, or
     * have signed in a moment ago: Beetle is asked first, and what came waits for the answer. Null: really nobody here.
     */
    suspend fun whose(id: String?): Seat? {
        of(id)?.let { return it }
        if (id.isNullOrBlank()) return null
        val asked = strangers[id]
        return if (asked != null && System.nanoTime() - asked < 60_000_000_000) null else ask(id)
    }

    /** Who was asked for and isn't here, and when: what still comes for them asks Beetle once a minute at most. */
    private val strangers = java.util.concurrent.ConcurrentHashMap<String, Long>()

    private suspend fun ask(id: String): Seat? {
        withTimeoutOrNull(6_000) {
            repeat(3) { n ->
                if (n > 0) delay(400L * n)
                read().join()
                if (of(id) != null) return@withTimeoutOrNull
            }
        }
        return of(id).also { if (it == null) strangers[id] = System.nanoTime() else strangers.remove(id) }
    }

    private fun DeviceAccount.says(me: Me?): Boolean = me == null || ((me.org?.role ?: role) != role || (me.org != null && space.name.isNotBlank() && me.org.name != space.name))

    /** The one stream says something of [seat], which is not on screen. */
    internal suspend fun beside(seat: Seat, ev: JsonObject) {
        when (ev.type) {
            "rail.unread" -> seat.unread(Unread(ev.long("chats")?.toInt() ?: 0, ev.long("calls")?.toInt() ?: 0))
            "notify" -> loud(seat, ev)
            "attention" -> seat.inside { Beetle.here.attention(ev.str("how")) }
            "message" -> seat.scope.launch(Dispatchers.Default) { Arrivals.beside(ev) }
            else -> heard(seat, ev)
        }
    }

    /** Mutes [seat], [until] then ("" for until they turn it on), or not any more (null). It holds on every device of theirs: shown at once, and put back when Beetle couldn't keep it. */
    suspend fun mute(seat: Seat, until: String?) = seat.loudness.mute(until?.let { Mute(it.ifBlank { null }, calls = seat.loudness.now.value?.mute?.calls != false) })

    /** How loud [seat] is now, in the lists too. */
    internal fun louder(seat: Seat, l: Loud) = _device.update { d -> d?.copy(accounts = d.accounts.map { if (it.account.id == seat.id) it.copy(notify = NotifyNow(l.muted, l.mute?.until?.takeIf { _ -> l.muted }, l.quietNow)) else it }) }

    /** Beetle says it was changed on another device. */
    internal fun loud(seat: Seat, ev: JsonObject) { runCatching { ev.decode<Loud>() }.onSuccess { seat.loudness.heard(it) }.onFailure { read() } }

    /** What is unread in the accounts that are not on screen and not muted. */
    fun elsewhere(): Int = _all.value.filter { it !== _now.value && !muted(it) }.sumOf { it.unread.value.all }
    fun muted(seat: Seat): Boolean = seat.loudness.now.value?.muted ?: (_device.value?.accounts?.firstOrNull { it.account.id == seat.id }?.notify?.muted == true)
}

private const val MOST = 10

fun Account.asWho() = Who(id = id, name = name, pfp = pfpUrl, uuid = uuid, kind = "carbon")
