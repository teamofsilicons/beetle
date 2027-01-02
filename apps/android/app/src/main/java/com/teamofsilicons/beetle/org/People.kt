package com.teamofsilicons.beetle.org

import com.teamofsilicons.beetle.ui.LocalGround
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.data.SiliconSpec
import com.teamofsilicons.beetle.data.decode
import com.teamofsilicons.beetle.data.json
import com.teamofsilicons.beetle.data.str
import com.teamofsilicons.beetle.home.PageBody
import com.teamofsilicons.beetle.net.Api
import com.teamofsilicons.beetle.net.ApiError
import com.teamofsilicons.beetle.settings.SettingsPart
import com.teamofsilicons.beetle.ui.Avatar
import com.teamofsilicons.beetle.ui.Button
import com.teamofsilicons.beetle.ui.Card
import com.teamofsilicons.beetle.ui.Choice
import com.teamofsilicons.beetle.ui.Field
import com.teamofsilicons.beetle.ui.ListRow
import com.teamofsilicons.beetle.ui.Look
import com.teamofsilicons.beetle.ui.Nav
import com.teamofsilicons.beetle.ui.Ph
import com.teamofsilicons.beetle.ui.PickSheet
import com.teamofsilicons.beetle.ui.Screen
import com.teamofsilicons.beetle.ui.Sheet
import com.teamofsilicons.beetle.ui.Told
import com.teamofsilicons.beetle.ui.Toggle
import com.teamofsilicons.beetle.ui.TopBar
import com.teamofsilicons.beetle.ui.Type
import com.teamofsilicons.beetle.ui.Ui
import com.teamofsilicons.beetle.ui.When
import com.teamofsilicons.beetle.ui.bare
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject

// The people of an organization, in Settings: everybody somebody may see, and one of them (docs/organizations.md, 4.12;
// web/org-people.js). A change is asked about first only when it can't be put back with a press, or gives much.

private const val MORE = 100

fun lastHere(here: Boolean?, seen: String?, knows: Boolean = true): String = if (here == true) "Here now" else if (seen != null) "Last here ${When.short(seen)}" else if (knows) "Not here yet" else ""

/** Whether when somebody was here is said at all: only for who may see it. */
private fun Member.hereWords() = if (here == null && lastSeen == null) "" else lastHere(here, lastSeen)

/** Something chosen from a few, in a sheet. */
@Composable
fun PickOne(what: String, choices: List<Pair<String, String>>, now: String, onPick: (String) -> Unit) {
    var open by remember { mutableStateOf(false) }
    Picked(choices.firstOrNull { it.first == now }?.second.orEmpty(), what) { open = true }
    if (open) PickSheet(what, choices.map { Choice(it.first, it.second, "") }, now, { open = false }) { if (it != now) onPick(it) }
}

// ---------- everybody ----------

@Composable
fun MembersPart(nav: Nav) {
    val me = Beetle.repo.me.collectAsState().value ?: return
    val org = me.org ?: return
    val book = Orgs.book
    var q by rememberSaveable { mutableStateOf("") }
    var role by rememberSaveable { mutableStateOf("") }
    var team by rememberSaveable { mutableStateOf("") }
    var shown by rememberSaveable { mutableIntStateOf(MORE) }
    var inviting by remember { mutableStateOf(false) }
    Live(book.members, book.teams) {
        val people = book.members.value!!
        val teams = book.teams.value!!.teams
        Spacer(Modifier.height(14.dp))
        Field(q, { q = it; shown = MORE }, "Find somebody", icon = Ph.MagnifyingGlass)
        FlowRow(Modifier.fillMaxWidth().padding(top = 10.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            PickOne("Role", listOf("" to "All roles", "owner" to "Owners", "admin" to "Admins", "member" to "Members"), role) { role = it; shown = MORE }
            if (teams.isNotEmpty()) PickOne("Team", listOf("" to "All teams") + teams.map { it.id to it.name }, team.takeIf { t -> teams.any { it.id == t } }.orEmpty()) { team = it; shown = MORE }
            if (me.can.invite) Button("Invite", { inviting = true }, icon = Ph.UserPlus)
        }
        val found = people.members.filter { m -> found(q, m.title, m.id) && (role.isEmpty() || m.role == role) && (team.isEmpty() || m.teams.any { it.id == team }) }
        val sieved = q.isNotBlank() || role.isNotEmpty() || team.isNotEmpty()
        Heading(if (sieved) "${found.size} of ${plural(people.members.size, "person", "people")}" else if (people.all) plural(people.members.size, "person", "people") else "People you see")
        if (found.isEmpty()) Hint("Nobody like that.", first = true)
        else Card {
            found.take(shown).forEach { m ->
                ListRow(
                    if (m.uuid == me.account?.uuid) "${m.title} (you)" else m.title, detail = listOf(bare(m.id), m.teams.joinToString(", ") { it.name }, m.hereWords()).filter { it.isNotBlank() }.joinToString(" · "),
                    leading = { PersonFace(m, 38) }, chevron = true, divider = m != found.last(), trailing = { if (m.role != "member") Text(roleName(m.role), style = Type.small) },
                ) { nav.go(Screen.OrgMember(m.uuid)) }
            }
            if (found.size > shown) ListRow("${found.size - shown} more", icon = Ph.CaretDown, divider = false) { shown += MORE }
        }
        if (!people.all) Hint("You see the people in your teams, and who runs ${org.title}.")
        Spacer(Modifier.height(24.dp))
    }
    if (inviting) if (team.isEmpty()) InviteTo(nav) { inviting = false } else InviteSheet(team) { inviting = false }
}

// ---------- where somebody is signed in ----------

private val KIND = mapOf("mac" to ("Mac" to Ph.Laptop), "windows" to ("Windows computer" to Ph.Desktop), "iphone" to ("iPhone" to Ph.DeviceMobile), "ipad" to ("iPad" to Ph.DeviceTablet), "android" to ("Android phone" to Ph.DeviceMobile), "web" to ("Browser" to Ph.Globe))
fun kindName(kind: String): String = KIND[kind]?.first ?: "Device"

/** One of somebody's sign-ins. The one that is in use now by themself may be this very one: that is ended from the account menu. */
@Composable
fun SignInRow(i: SignedIn, uuid: String, name: String, may: Boolean, divider: Boolean, done: suspend () -> Unit) {
    ListRow(
        i.device.name?.ifBlank { null } ?: kindName(i.device.kind), icon = KIND[i.device.kind]?.second ?: Ph.Globe, divider = divider,
        detail = listOfNotNull(i.device.app?.let { "Beetle $it" }, lastHere(i.here, i.lastSeen), instant(i.since)?.let { "signed in ${day(it)}" }).joinToString(" · "),
        trailing = if (may && !i.own) ({
            Act("Sign out") { Beetle.api.delete("/api/org/members/${Api.enc(uuid)}/sign-ins/${Api.enc(i.id)}"); Told.say("$name is signed out there."); done() }
        }) else null,
    )
}

@Composable
fun SignOutEverywhere(uuid: String, name: String, onDone: () -> Unit, done: suspend () -> Unit) {
    val org = Beetle.repo.me.collectAsState().value?.org ?: return
    var busy by remember { mutableStateOf(false) }
    Confirm("Sign $name out everywhere?", "$name stays a member and can sign in again right away. To keep $name out, remove $name from ${org.title}.", "Sign $name out", onDone, danger = true, busy = busy) {
        busy = true
        doing({ busy = false }) { Beetle.api.delete("/api/org/members/${Api.enc(uuid)}/sign-ins"); onDone(); Told.say("$name is signed out everywhere."); done() }
    }
}

// ---------- one of them ----------

object Because {
    private val BY = mapOf("owner" to "as an owner", "admin" to "as an admin", "maker" to "made it", "everyone" to "for everyone", "person" to "let in")
    fun uses(why: String?, teams: List<Team>): String = BY[why] ?: if (why?.startsWith("team:") == true) "by the team ${teams.firstOrNull { it.id == why.removePrefix("team:") }?.name.orEmpty()}".trim() else ""
    fun has(why: String?, teams: List<Team>): String = when {
        why == null -> "No"; why == "person" -> "Given to them"; why == "admin" || why == "owner" -> "As an $why"
        why.startsWith("team:") -> "By ${teams.firstOrNull { it.id == why.removePrefix("team:") }?.name ?: "a team"}"
        else -> "Yes"
    }
}

private enum class Asks { Role, Teams, Silicons, Everywhere, Handle, Remove }

@Composable
fun MemberScreen(uuid: String, nav: Nav) {
    val me = Beetle.repo.me.collectAsState().value
    val org = me?.org
    val book = Orgs.book
    val page = book.member(uuid)
    var asks by remember { mutableStateOf<Asks?>(null) }
    val path = "/api/org/members/${Api.enc(uuid)}"
    Column(Modifier.fillMaxSize().background(LocalGround.current)) {
        TopBar(page.value?.member?.title ?: book.members.value?.members?.firstOrNull { it.uuid == uuid }?.title.orEmpty(), onBack = { nav.back() })
        PageBody {
            if (me == null || org == null) return@PageBody
            Live(page, book.inside, book.teams, book.silicons, gone = "This person isn’t in ${org.title} any more.") {
                val who = page.value!!
                val m = who.member
                val name = m.title
                val teams = book.teams.value!!.teams
                val owner = org.role == "owner"
                // An admin can look after members; other admins only with "manages admins". Nobody changes an owner here.
                val mayRole = !who.me && who.role != "owner" && (owner || org.manageAdmins)
                val may = !who.me && me.can.settings && who.role != "owner" && (who.role == "member" || mayRole)
                val mayTeams = me.can.teams && (owner || book.inside.value!!.adminsManageTeams)
                val byTeam = if (who.role == "admin") who.teams.firstNotNullOfOrNull { t -> teams.firstOrNull { it.id == t.id && it.adminTeam } } else null
                val mine = book.silicons.value!!.silicons.filter { it.can?.manage == true }
                val free = mine.filter { s -> who.silicons.none { it.handle == s.handle } }
                suspend fun change(body: JsonObject, said: String = "Saved.") { page.set(Beetle.api.patch(path, body).decode<MemberWhole>()); Orgs.changed("members"); Told.say(said) }

                Column(Modifier.fillMaxWidth().padding(top = 22.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                    PersonFace(m, 72)
                    Text(name, style = Type.heading, textAlign = TextAlign.Center, modifier = Modifier.padding(top = 12.dp).semantics { heading() })
                    Text(listOfNotNull(bare(who.id), instant(who.joinedAt)?.let { "joined ${day(it)}" }).joinToString(" · "), style = Type.small, textAlign = TextAlign.Center)
                    if (who.here != null || who.lastSeen != null) Text(lastHere(who.here, who.lastSeen), style = Type.small)
                    if (!who.me) Act("Message", Modifier.padding(top = 14.dp), icon = Ph.ChatCircle) { Beetle.api.post("/api/chats", json("members" to listOf(who.id))).jsonObject.str("id")?.let { Beetle.repo.loadRail(); nav.openChat("c:$it") } }
                }

                Heading("Role and teams")
                Card {
                    ListRow("Role", detail = if (byTeam != null) "By the team ${byTeam.name}, where everyone is an admin." else if (who.role == "owner" && owner) "Changed under Ownership." else null, trailing = {
                        if (mayRole && byTeam == null) Picked(roleName(who.role), "Role") { asks = Asks.Role } else Text(roleName(who.role), style = Type.small)
                    })
                    if (owner && who.role == "admin" && byTeam == null) ListRow("Manages admins", detail = "Can make others admins, and take it back.", trailing = { Toggle(who.manageAdmins, { on -> doing { change(json("manage_admins" to on)) } }, enabled = !LocalAway.current) })
                    ListRow("Teams", detail = if (who.teams.isEmpty()) "In no team." else who.teams.joinToString(", ") { it.name + if (it.admin) " (team admin)" else "" }, divider = false, trailing = if (mayTeams && teams.any { !it.adminTeam }) ({ Button("Change", { asks = Asks.Teams }, look = Look.Secondary, enabled = !LocalAway.current) }) else null)
                }

                Heading("Silicons", if (free.isNotEmpty()) ({ Button("Let them use another…", { asks = Asks.Silicons }, look = Look.Ghost, enabled = !LocalAway.current) }) else null)
                if (who.silicons.isEmpty()) Hint("${if (who.me) "You" else name} can’t use any yet.", first = true)
                else Card {
                    who.silicons.forEach { s ->
                        val own = mine.any { it.handle == s.handle }
                        ListRow(s.name, detail = Because.uses(s.why, teams), leading = { Avatar(faceOf(s), size = 34.dp) }, divider = s != who.silicons.last(), trailing = when {
                            own && s.why == "person" -> ({ Act("Take back") { page.set(who.copy(silicons = Beetle.api.delete("$path/silicons/${Api.enc(s.handle)}").decode<UsesNow>().silicons)); Told.say("$name can’t use ${s.name} any more.") } })
                            own && (s.why == "everyone" || s.why?.startsWith("team:") == true) -> ({ Button("Change", { nav.go(Screen.WhoUses(s.handle)) }, Modifier.semantics { contentDescription = "Change who can use ${s.name}" }, look = Look.Ghost) })
                            else -> null
                        })
                    }
                }

                who.rights?.let { rights ->
                    Heading("Rights to the Home", if (me.can.settings) ({ Button("Change", { nav.go(SettingsPart.OrgHome.screen) }, look = Look.Ghost) }) else null)
                    Card { RIGHTS.forEach { r -> ListRow(r.title, divider = r != RIGHTS.last(), trailing = { Text(Because.has(rights[r.id], teams), style = Type.small.copy(color = if (rights[r.id] == null) Ui.faint else Ui.textMuted)) }) } }
                }

                who.activity?.people?.firstOrNull()?.let { a ->
                    Heading("Last 30 days") { Button("All", { nav.go(if (who.me) SettingsPart.Privacy.screen else Screen.OrgSeen(uuid)) }, look = Look.Ghost) }
                    Numbers(a.days to (if (a.days == 1) "day here" else "days here"), a.sent to (if (a.sent == 1) "message to silicons" else "messages to silicons"), a.calls to (if (a.calls == 1) "call" else "calls"))
                }

                who.signIns?.let { all ->
                    Heading("Signed in on", if (who.maySignOut && all.size > 1 && !who.me) ({ Button("Sign out everywhere", { asks = Asks.Everywhere }, look = Look.Ghost) }) else null)
                    if (all.isEmpty()) Hint("Nowhere now.", first = true) else Card { all.forEach { SignInRow(it, uuid, name, who.maySignOut, it != all.last()) { page.read() } } }
                }

                Spacer(Modifier.height(22.dp))
                if (may) Card {
                    ListRow("Change handle", detail = "Now ${bare(who.id)}", icon = Ph.IdentificationCard, chevron = true) { asks = Asks.Handle }
                    ListRow("Remove from ${org.title}", icon = Ph.UserMinus, danger = true, divider = false) { asks = Asks.Remove }
                }
                if (who.me) Card { ListRow("Leave ${org.title}", icon = Ph.SignOut, chevron = true, divider = false) { nav.go(SettingsPart.OrgLeave.screen) } }
                Spacer(Modifier.height(24.dp))

                fun done() { asks = null }
                when (asks) {
                    null -> Unit
                    Asks.Role -> RoleSheet(name, org.title, who.role == "admin", ::done) { admin -> change(json("admin" to admin), "$name is ${if (admin) "an admin" else "a member"} now.") }
                    Asks.Teams -> PickWho("$name’s teams", Chosen(teams = who.teams.map { it.id }), teams, emptyList(), ::done) { got -> done(); doing { change(json("teams" to got.teams)) } }
                    Asks.Silicons -> PickSilicons("What else can $name use?", free, emptyList(), ::done, min = 1) { got ->
                        done()
                        doing {
                            got.forEach { h -> page.set((page.value ?: who).copy(silicons = Beetle.api.put("$path/silicons/${Api.enc(h)}", json()).decode<UsesNow>().silicons)) }
                            Told.say("$name can use ${listed(got.map { h -> free.first { it.handle == h }.name })} now.")
                        }
                    }
                    Asks.Everywhere -> SignOutEverywhere(uuid, name, ::done) { page.read() }
                    Asks.Handle -> HandleSheet(who, org.orgId, ::done) { change(json("handle" to it), "$name is $it.${org.orgId} now.") }
                    Asks.Remove -> {
                        var busy by remember { mutableStateOf(false) }
                        Confirm("Remove $name from ${org.title}?", "$name is signed out everywhere and loses ${org.title}’s chats and silicons. What $name made stays. Beetle tells $name that they’re no longer in ${org.title}, but not why, so a word from you helps.", "Remove $name", ::done, danger = true, busy = busy) {
                            busy = true
                            doing({ busy = false }) { Beetle.api.delete(path); done(); Told.say("$name isn’t in ${org.title} any more."); nav.leave(Screen.OrgMember(uuid)); Orgs.changed("members") }
                        }
                    }
                }
            }
        }
    }
}

/** A silicon's face as the list of chats knows it. */
@Composable
internal fun faceOf(s: Uses) = Beetle.repo.silicons.collectAsState().value.firstOrNull { it.handle == s.handle }?.who ?: s.who

@Composable
private fun RoleSheet(name: String, org: String, admin: Boolean, onDone: () -> Unit, change: suspend (Boolean) -> Unit) {
    var busy by remember { mutableStateOf(false) }
    fun yes() { busy = true; doing({ busy = false }) { change(!admin); onDone() } }
    if (admin) Confirm("Make $name a member again?", "$name keeps their teams, and the silicons and rights that are given to them or to everyone.", "Make member", onDone, busy = busy) { yes() }
    else Confirm("Make $name an admin?", "Admins change $org’s settings, invite and remove members, see everybody’s activity, and can use every silicon.", "Make admin", onDone, busy = busy) { yes() }
}

@Composable
private fun HandleSheet(who: MemberWhole, orgId: String, onDone: () -> Unit, change: suspend (String) -> Unit) {
    val was = bare(who.id).substringBefore('.')
    val name = who.member.title
    val scope = rememberCoroutineScope()
    val box = remember { IdBox(scope, was) }
    var busy by remember { mutableStateOf(false) }
    Sheet(onDone, title = "Change $name’s handle") {
        Column(Modifier.fillMaxWidth().padding(horizontal = 20.dp)) {
            IdField("Handle", box, was, after = ".$orgId", last = true)
            Text("$name’s id becomes c:${box.value.ifEmpty { "…" }}.$orgId. People who know the old one have to be told.", style = Type.body.copy(color = Ui.secondary), modifier = Modifier.padding(top = 12.dp))
            Row(Modifier.fillMaxWidth().padding(top = 20.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Button("Cancel", onDone, Modifier.weight(1f), look = Look.Secondary, big = true, enabled = !busy)
                Button("Change", {
                    busy = true
                    doing({ busy = false }) { try { change(box.value); onDone() } catch (e: ApiError) { if (e.code == "handle_taken") box.problem(e.saying) else throw e } }
                }, Modifier.weight(1f), big = true, busy = busy, enabled = box.ok && box.value != was)
            }
        }
    }
}

/** A few numbers side by side, each with what it counts. */
@Composable
fun Numbers(vararg all: Pair<Int, String>) = Card {
    Row(Modifier.fillMaxWidth().padding(vertical = 14.dp)) { all.forEach { (n, label) -> Number("%,d".format(n), label, Modifier.weight(1f)) } }
}

@Composable
fun Number(n: String, label: String, modifier: Modifier) = Column(modifier.padding(horizontal = 6.dp).semantics(mergeDescendants = true) { }, horizontalAlignment = Alignment.CenterHorizontally) {
    Text(n, style = Type.heading, textAlign = TextAlign.Center)
    Text(label, style = Type.small, textAlign = TextAlign.Center)
}
