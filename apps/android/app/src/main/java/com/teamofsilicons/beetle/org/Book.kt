package com.teamofsilicons.beetle.org

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.unit.dp
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.accounts.Note
import com.teamofsilicons.beetle.accounts.Seat
import com.teamofsilicons.beetle.accounts.own
import com.teamofsilicons.beetle.data.SiliconSpec
import com.teamofsilicons.beetle.data.Who
import com.teamofsilicons.beetle.net.Api
import com.teamofsilicons.beetle.net.ApiError
import com.teamofsilicons.beetle.ui.Button
import com.teamofsilicons.beetle.ui.Card
import com.teamofsilicons.beetle.ui.Empty
import com.teamofsilicons.beetle.ui.Look
import com.teamofsilicons.beetle.ui.Ph
import com.teamofsilicons.beetle.ui.Shapes
import com.teamofsilicons.beetle.ui.Told
import com.teamofsilicons.beetle.ui.Ui
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.channels.BufferOverflow
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.launch
import kotlinx.serialization.KSerializer
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

// What the pages about an organization are drawn from (docs/organizations.md, 9; web/org-data.js). What its addresses answered is
// kept while the account is open, so a page that was seen before is there at once; then it is read again, and again whenever the
// feed says that something changed.

/** Who something is for. [who]: everyone, chosen, or null for "like the rest"; teams by their id, people by their uuid. */
@Serializable
data class Chosen(val who: String? = null, val teams: List<String> = emptyList(), val people: List<String> = emptyList()) {
    val none: Boolean get() = teams.isEmpty() && people.isEmpty()
}

@Serializable
data class OrgSettings(
    /** Who new silicons are for: everyone or chosen. */
    val use: String = "everyone",
    /** Who may let guests in: everyone, managers or admins. */
    val guests: String = "managers",
    val rights: Map<String, Chosen> = emptyMap(),
) {
    fun right(name: String) = rights[name] ?: Chosen()
}

@Serializable
data class OrgIs(@SerialName("org_id") val orgId: String = "", val name: String = "", @SerialName("logo_url") val logo: String? = null, @SerialName("made_at") val madeAt: String? = null, val version: Int? = null)

/** Somebody in the organization. */
@Serializable
data class Member(
    val uuid: String = "", val id: String = "", val handle: String = "", val name: String = "", val pfp: String? = null, val role: String = "member",
    @SerialName("manage_admins") val manageAdmins: Boolean = false, val teams: List<MyTeam> = emptyList(), @SerialName("joined_at") val joinedAt: String? = null,
    /** Only for who may see it. */
    @SerialName("last_seen") val lastSeen: String? = null, val here: Boolean? = null,
) {
    val title: String get() = name.ifBlank { id.removePrefix("c:") }
    val who: Who get() = Who(id = id, name = title, pfp = pfp, uuid = uuid, kind = "carbon")
    /** Runs the organization, and so can always do what others are given. */
    val runs: Boolean get() = role == "owner" || role == "admin"
}

@Serializable
data class Members(val members: List<Member> = emptyList(), val all: Boolean = true)

/** How many there are; null where they may not know. */
@Serializable
data class Counts(val members: Int? = null, val teams: Int? = null, val silicons: Int? = null, val guests: Int? = null, val waiting: Int? = null)

@Serializable
data class OrgInside(@SerialName("apps_url") val appsUrl: String? = null, 
    val org: OrgIs = OrgIs(), val me: Member = Member(), val can: Can = Can(), val settings: OrgSettings? = null, val counts: Counts = Counts(),
    @SerialName("admins_manage_teams") val adminsManageTeams: Boolean = true, val state: String = "ok",
)

/** One of the organization that runs somewhere else. */
@Serializable
data class Elsewhere(val uuid: String = "", val id: String = "", val name: String = "", val pfp: String? = null) { val who: Who get() = Who(id = id, name = name, pfp = pfp, uuid = uuid, kind = "silicon") }

@Serializable
data class OrgSilicons(val silicons: List<SiliconSpec> = emptyList(), val elsewhere: List<Elsewhere> = emptyList())

/** Somebody who can use a silicon, and by what. */
@Serializable
data class User(val uuid: String = "", val id: String = "", val name: String = "", val pfp: String? = null, val why: String? = null) { val who: Who get() = Who(id = id, name = name, pfp = pfp, uuid = uuid, kind = "carbon") }

@Serializable
data class Guest(val id: String = "", val name: String = "", val pfp: String? = null, val by: Named? = null, val since: String? = null, val silicon: GuestOf? = null) {
    val title: String get() = name.ifBlank { id.removePrefix("c:") }
    val who: Who get() = Who(id = id, name = title, pfp = pfp, kind = "carbon")
}

@Serializable
data class GuestOf(val handle: String = "", val name: String = "", val pfp: String? = null, val seed: String? = null) { val who: Who get() = Who(id = "si:$handle", name = name, pfp = pfp, seed = seed, kind = "silicon") }

/** Who can use one silicon. [orgUse]: what the organization decided for new ones; [lost]: who can't any more, by the change that was just made. */
@Serializable
data class WhoUses(
    val use: Chosen = Chosen(), @SerialName("org_use") val orgUse: String = "everyone", val open: Boolean = false,
    val people: List<User> = emptyList(), val all: Boolean = true, val guests: List<Guest> = emptyList(), val lost: List<String> = emptyList(),
)

/** Somebody, with what they can use, have and did: [rights], [activity] and [signIns] only for admins and oneself. */
@Serializable
data class MemberWhole(
    val uuid: String = "", val id: String = "", val handle: String = "", val name: String = "", val pfp: String? = null, val role: String = "member",
    @SerialName("manage_admins") val manageAdmins: Boolean = false, val teams: List<MyTeam> = emptyList(), @SerialName("joined_at") val joinedAt: String? = null,
    @SerialName("last_seen") val lastSeen: String? = null, val here: Boolean? = null,
    val me: Boolean = false, val silicons: List<Uses> = emptyList(), val rights: Map<String, String?>? = null,
    @SerialName("sign_ins") val signIns: List<SignedIn>? = null, @SerialName("may_sign_out") val maySignOut: Boolean = false, val activity: ActivityOf? = null,
) {
    val member: Member get() = Member(uuid, id, handle, name, pfp, role, manageAdmins, teams, joinedAt, lastSeen, here)
}

/** A silicon somebody can use, and by what. */
@Serializable
data class Uses(val handle: String = "", val name: String = "", val why: String? = null, val pfp: String? = null, val seed: String? = null) { val who: Who get() = Who(id = "si:$handle", name = name, pfp = pfp, seed = seed, kind = "silicon") }

@Serializable
data class UsesNow(val silicons: List<Uses> = emptyList())

@Serializable
data class SignedIn(val id: String = "", val device: OnDevice = OnDevice(), val since: String? = null, @SerialName("last_seen") val lastSeen: String? = null, val here: Boolean = false,
    /** The one that asks: the only one that can't be signed out from here. */
    @SerialName("this") val own: Boolean = false)

@Serializable
data class OnDevice(val kind: String = "", val app: String? = null, val name: String? = null)

@Serializable
data class Signed(val uuid: String = "", val id: String = "", val name: String = "", val pfp: String? = null, val role: String = "member", @SerialName("may_sign_out") val maySignOut: Boolean = false, val items: List<SignedIn> = emptyList()) { val who: Who get() = Who(id = id, name = name, pfp = pfp, uuid = uuid, kind = "carbon") }

@Serializable
data class SignedAll(val people: List<Signed> = emptyList())

@Serializable
data class Guests(val guests: List<Guest> = emptyList())

/** Somebody who opened a link whose admins are asked first. */
@Serializable
data class AskedIn(val id: String = "", val who: Guest = Guest(), val handle: String = "", val note: String = "", @Serializable(with = NamesOnly::class) val teams: List<String> = emptyList(), val at: String? = null)

@Serializable
data class OrgInvites(val invites: List<Invite> = emptyList(), val links: List<OrgLink> = emptyList(), val asked: List<AskedIn> = emptyList())

@Serializable
data class Offer(val id: String = "", val to: Member = Member(), val by: Member = Member(), val at: String? = null, val mine: Boolean = false)

/** A vote about taking somebody's ownership. */
@Serializable
data class Vote(
    val id: String = "", val about: Member = Member(), val by: Member = Member(), val yes: List<String> = emptyList(), val no: List<String> = emptyList(), val needed: Int = 0, val of: Int = 0,
    @SerialName("also_remove") val alsoRemove: Boolean = false, @SerialName("ends_at") val endsAt: String? = null, val mine: Boolean = false,
)

@Serializable
data class Owners(val owners: List<Member> = emptyList(), val offers: List<Offer> = emptyList(), val votes: List<Vote> = emptyList())

// ---------- when people were here, and how much ----------

@Serializable
data class ActivityOf(val from: String = "", val to: String = "", val people: List<Active> = emptyList(), @SerialName("by_day") val byDay: List<DayOf> = emptyList())

@Serializable
data class Active(
    val uuid: String = "", val id: String = "", val name: String = "", val pfp: String? = null, @SerialName("last_seen") val lastSeen: String? = null, val days: Int = 0,
    val sent: Int = 0, val got: Int = 0, val calls: Int = 0, val seconds: Long = 0, val devices: List<String> = emptyList(), val silicons: List<ActiveWith> = emptyList(),
) {
    /** Who has left may have no name here any more, only their id. */
    val title: String get() = name.takeIf { it.isNotBlank() && it != id } ?: id.removePrefix("c:")
    val who: Who get() = Who(id = id, name = title, pfp = pfp, uuid = uuid, kind = "carbon")
}

@Serializable
data class ActiveWith(val handle: String = "", val name: String = "", val sent: Int = 0, val got: Int = 0, val calls: Int = 0, val seconds: Long = 0)

@Serializable
data class DayOf(val day: String = "", val sent: Int = 0, val calls: Int = 0, val seconds: Long = 0, val people: Int = 0)

/** What changed in the organization, and who did it. [missing]: whose part of it isn't there right now. */
@Serializable
data class OrgLog(val items: List<Happened> = emptyList(), val before: String? = null, val missing: String? = null)

@Serializable
data class Happened(val id: String = "", val at: String? = null, val text: String = "")

/** What one address answered last, and why it couldn't be read now. [or]: in place of it, for who may not read it. */
class Read<T>(private val seat: Seat, val path: String, private val of: KSerializer<T>, private val or: T? = null) {
    var value by mutableStateOf<T?>(null)
        private set
    var problem by mutableStateOf<ApiError?>(null)
        private set

    suspend fun read() { try { value = seat.within { seat.api.get(path, of) }; problem = null } catch (e: ApiError) { if (or != null && e.status == 403) { value = or; problem = null } else problem = e } }
    /** What a change answered, or what it will once it is through. */
    fun set(v: T) { value = v }
}

/** Everything that was read about the organization of one account. */
class OrgBook(private val seat: Seat) {
    private val kept = HashMap<String, Read<*>>()
    @Suppress("UNCHECKED_CAST")
    fun <T> at(path: String, of: KSerializer<T>, or: T? = null): Read<T> = kept.getOrPut(path) { Read(seat, path, of, or) } as Read<T>

    val inside get() = at("/api/org", OrgInside.serializer())
    val members get() = at("/api/org/members", Members.serializer())
    val teams get() = at("/api/org/teams", Teams.serializer())
    val silicons get() = at("/api/org/silicons", OrgSilicons.serializer())
    val invites get() = at("/api/org/invites", OrgInvites.serializer())
    val guests get() = at("/api/org/guests", Guests.serializer())
    val signIns get() = at("/api/org/sign-ins", SignedAll.serializer())
    /** For who isn't an owner there is at most one that was offered to them. */
    val owners get() = at("/api/org/owners", Owners.serializer(), Owners())
    fun member(uuid: String) = at("/api/org/members/${Api.enc(uuid)}", MemberWhole.serializer())
    fun activity(query: String = "") = at("/api/org/activity$query", ActivityOf.serializer())
    fun log(query: String = "") = at("/api/org/log?limit=30$query", OrgLog.serializer())
    fun who(handle: String) = at("/api/silicons/${Api.enc(handle)}/who", WhoUses.serializer())

    /** The feed said that something is another: "members", "teams", "silicons" …, or "me" when it is about this person. */
    val news = MutableSharedFlow<String>(extraBufferCapacity = 16, onBufferOverflow = BufferOverflow.DROP_OLDEST)
}

object Orgs {
    val book: OrgBook by own { OrgBook(Beetle.seat) }
    fun changed(what: String) { book.news.tryEmit(what) }
    /** Somebody offers this person ownership. */
    val offered: Boolean get() = book.owners.value?.offers?.any { it.mine } == true
}

/** Silicon Organizations isn't answering: what would change something has to wait. */
val LocalAway = staticCompositionLocalOf { false }

/**
 * A page drawn from [reads]: what is known of them at once, grey lines while nothing is, a line on top when it couldn't be
 * read, and no buttons that change something while Silicon Organizations isn't answering. [gone]: what is said when it is
 * about something that isn't there any more.
 */
@Composable
fun Live(vararg reads: Read<*>?, gone: String? = null, body: @Composable () -> Unit) {
    val all = reads.filterNotNull()
    val scope = rememberCoroutineScope()
    var busy by remember { mutableStateOf(false) }
    suspend fun again() = coroutineScope { all.map { async { it.read() } }.awaitAll(); Unit }
    LaunchedEffect(all.joinToString { it.path }) {
        launch { again() }
        // Several that come at once are read once.
        Orgs.book.news.collectLatest { delay(150); again() }
    }
    val problem = all.firstNotNullOfOrNull { it.problem }
    val org = Beetle.repo.me.collectAsState().value?.org
    val name = org?.title.orEmpty()
    when {
        gone != null && problem?.status == 404 -> Empty(Ph.Info, gone)
        problem != null && problem.code in listOf("no_right", "organization_only") -> Empty(Ph.LockSimple, problem.message ?: "Only owners and admins can see this.")
        all.any { it.value == null } -> if (problem != null) Failed(problem, Modifier.padding(top = 14.dp)) { scope.launch { again() } } else Lines()
        else -> {
            if (problem != null) Column(Modifier.padding(top = 14.dp)) {
                Note("This is from before. ${problem.saying}")
                Button("Try again", { busy = true; scope.launch { again(); busy = false } }, Modifier.padding(top = 8.dp), look = Look.Secondary, busy = busy)
            }
            val away = org?.state == "old" || all.any { (it.value as? OrgInside)?.state == "old" }
            if (away) Note("You can chat as always. Changes to $name have to wait: Silicon Organizations isn’t answering right now.", Modifier.padding(top = 14.dp))
            CompositionLocalProvider(LocalAway provides away) { body() }
        }
    }
}

/** What will be there, while nothing is known. */
@Composable
fun Lines(n: Int = 4) = Card(Modifier.padding(top = 14.dp).clearAndSetSemantics { contentDescription = "Loading" }) {
    repeat(n) { i ->
        Row(Modifier.padding(horizontal = 14.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(34.dp).clip(Shapes.avatar).background(Ui.muted))
            Spacer(Modifier.width(12.dp))
            Box(Modifier.fillMaxWidth(if (i % 2 == 0) 0.5f else 0.35f).height(12.dp).clip(Shapes.control).background(Ui.muted))
        }
    }
}

/** Does something for this account, whatever page is open by the end of it, and says what went wrong. */
fun doing(after: () -> Unit = {}, run: suspend () -> Unit) {
    Beetle.scope.launch { try { run() } catch (e: ApiError) { Told.say(e.saying) } finally { after() } }
}

/** A button that changes something: it waits for its own end. Off while Silicon Organizations is away. */
@Composable
fun Act(text: String, modifier: Modifier = Modifier, look: Look = Look.Secondary, icon: String? = null, enabled: Boolean = true, big: Boolean = false, run: suspend () -> Unit) {
    var busy by remember { mutableStateOf(false) }
    Button(text, { busy = true; doing({ busy = false }, run) }, modifier, look, icon, enabled && !LocalAway.current, busy, big)
}
