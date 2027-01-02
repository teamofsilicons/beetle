package com.teamofsilicons.beetle.org

import com.teamofsilicons.beetle.ui.LocalGround
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.data.SiliconSpec
import com.teamofsilicons.beetle.data.decode
import com.teamofsilicons.beetle.data.json
import com.teamofsilicons.beetle.home.PageBody
import com.teamofsilicons.beetle.net.Api
import com.teamofsilicons.beetle.settings.SettingsPart
import com.teamofsilicons.beetle.ui.Avatar
import com.teamofsilicons.beetle.ui.Button
import com.teamofsilicons.beetle.ui.Card
import com.teamofsilicons.beetle.ui.Empty
import com.teamofsilicons.beetle.ui.IconButton
import com.teamofsilicons.beetle.ui.Input
import com.teamofsilicons.beetle.ui.Labeled
import com.teamofsilicons.beetle.ui.ListRow
import com.teamofsilicons.beetle.ui.Look
import com.teamofsilicons.beetle.ui.Nav
import com.teamofsilicons.beetle.ui.Ph
import com.teamofsilicons.beetle.ui.Screen
import com.teamofsilicons.beetle.ui.Sheet
import com.teamofsilicons.beetle.ui.Told
import com.teamofsilicons.beetle.ui.Toggle
import com.teamofsilicons.beetle.ui.TopBar
import com.teamofsilicons.beetle.ui.Type
import com.teamofsilicons.beetle.ui.Ui
import com.teamofsilicons.beetle.ui.bare
import kotlinx.serialization.json.JsonObject

// The teams of an organization, in Settings, and one of them: who is in it and who looks after it, the silicons it can use, and
// what it may do with the Home (web/org-teams.js). Who looks after a team changes who is in it, and nothing else.

@Composable
private fun mayAll(inside: OrgInside): Boolean { val me = Beetle.repo.me.collectAsState().value; return me?.can?.teams == true && (me.org?.role == "owner" || inside.adminsManageTeams) }

@Composable
fun TeamsPart(nav: Nav) {
    val me = Beetle.repo.me.collectAsState().value ?: return
    val org = me.org ?: return
    val book = Orgs.book
    var making by remember { mutableStateOf(false) }
    Live(book.teams, book.inside, book.members) {
        val teams = book.teams.value!!.teams
        val inside = book.inside.value!!
        Heading(plural(teams.size, "team"), if (mayAll(inside)) ({ Button("New team", { making = true }, look = Look.Ghost, icon = Ph.Plus, enabled = !LocalAway.current) }) else null)
        if (teams.isEmpty()) Hint(if (me.can.teams) "No teams yet. With a team you can give a silicon, or a right, to several people at once." else "You’re in no team.", first = true)
        else Card {
            teams.forEach { t ->
                ListRow(t.name, detail = t.description, leading = { TeamFace() }, chevron = true, divider = t != teams.last(), trailing = {
                    Column(horizontalAlignment = Alignment.End) { Text(plural(t.members.size, "person", "people"), style = Type.small); if (t.adminTeam) Text("Admins", style = Type.small) }
                }) { nav.go(Screen.OrgTeam(t.id)) }
            }
        }
        if (org.role == "owner") {
            Spacer(Modifier.height(22.dp))
            Card {
                ListRow("Admins can manage teams", detail = "Off: only owners make and change teams. Who looks after a team still decides who is in it.", divider = false, trailing = {
                    Toggle(inside.adminsManageTeams, { on ->
                        book.inside.set(inside.copy(adminsManageTeams = on))
                        doing { try { book.inside.set(Beetle.api.patch("/api/org", json("admins_manage_teams" to on)).decode<OrgInside>()); Told.say("Saved.") } catch (e: Exception) { book.inside.set(inside); throw e } }
                    }, enabled = !LocalAway.current)
                })
            }
        }
        Spacer(Modifier.height(24.dp))
    }
    if (making) TeamSheet(null, book.members.value?.members.orEmpty(), { making = false }) { nav.go(Screen.OrgTeam(it.id)) }
}

/** A new team, or another name for one there is. */
@Composable
private fun TeamSheet(team: Team?, people: List<Member>, onDone: () -> Unit, made: (Team) -> Unit) {
    var name by remember { mutableStateOf(team?.name.orEmpty()) }
    var about by remember { mutableStateOf(team?.description.orEmpty()) }
    var members by remember { mutableStateOf(emptyList<String>()) }
    var picking by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    Sheet(onDone, title = if (team == null) "New team" else "Change ${team.name}") {
        Column(Modifier.fillMaxWidth().padding(horizontal = 20.dp)) {
            val next = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = ImeAction.Next)
            Labeled("Name") { Input(name, { name = it.take(60) }, "Design", keyboard = next, label = "Name") }
            Labeled("What it is for") {
                Input(about, { about = it.take(200) }, "How it looks and reads.", keyboard = next.copy(imeAction = ImeAction.Done), label = "What it is for")
                Text("You can leave this empty.", style = Type.small, modifier = Modifier.padding(start = 2.dp, top = 6.dp))
            }
            if (team == null) Labeled("People") {
                Text(if (members.isEmpty()) "Nobody yet." else listed(members.mapNotNull { u -> people.firstOrNull { it.uuid == u }?.title }), style = Type.small, modifier = Modifier.padding(start = 2.dp, bottom = 8.dp))
                Button("Choose people", { picking = true }, look = Look.Secondary, icon = Ph.Plus)
            }
            Row(Modifier.fillMaxWidth().padding(top = 20.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Button("Cancel", onDone, Modifier.weight(1f), look = Look.Secondary, big = true, enabled = !busy)
                Button(if (team == null) "Make team" else "Save", {
                    busy = true
                    doing({ busy = false }) {
                        val body = json("name" to name.trim(), "description" to about.trim(), "members" to if (team == null) members else null)
                        val got = (if (team == null) Beetle.api.post("/api/org/teams", body) else Beetle.api.patch("/api/org/teams/${Api.enc(team.id)}", body)).decode<Team>()
                        Orgs.book.teams.let { r -> r.value?.let { all -> r.set(all.copy(teams = if (team == null) all.teams + got else all.teams.map { if (it.id == got.id) got else it })) } }
                        onDone()
                        made(got)
                    }
                }, Modifier.weight(1f), big = true, busy = busy, enabled = name.isNotBlank())
            }
        }
    }
    if (picking) PickWho("Who is in it?", Chosen(people = members), emptyList(), people, { picking = false }) { members = it.people; picking = false }
}

private enum class TeamAsks { Name, Invite, People, Silicons, Delete }

@Composable
fun TeamScreen(id: String, nav: Nav) {
    val me = Beetle.repo.me.collectAsState().value
    val org = me?.org
    val book = Orgs.book
    var asks by remember { mutableStateOf<TeamAsks?>(null) }
    val path = "/api/org/teams/${Api.enc(id)}"
    Column(Modifier.fillMaxSize().background(LocalGround.current)) {
        TopBar(book.teams.value?.teams?.firstOrNull { it.id == id }?.name.orEmpty(), onBack = { nav.back() })
        PageBody {
            if (me == null || org == null) return@PageBody
            Live(book.teams, book.inside, book.members, book.silicons) {
                val team = book.teams.value!!.teams.firstOrNull { it.id == id }
                if (team == null) { Empty(Ph.UsersThree, "That team isn’t there any more."); return@Live }
                val inside = book.inside.value!!
                val people = book.members.value!!.members
                val all = mayAll(inside)
                val may = all || id in me.can.teamAdmin
                fun took(t: Team) { book.teams.value?.let { now -> book.teams.set(now.copy(teams = now.teams.map { if (it.id == id) t else it })) } }
                suspend fun change(body: JsonObject) { took(Beetle.api.patch(path, body).decode<Team>()); Orgs.changed("members") }
                val inIt = team.members.mapNotNull { u -> people.firstOrNull { it.uuid == u } }.sortedWith(compareBy({ it.uuid !in team.admins }, { it.title.lowercase() }))
                val silicons = book.silicons.value!!.silicons
                val its = team.silicons.mapNotNull { h -> silicons.firstOrNull { it.handle == h } }
                val mine = silicons.filter { it.can?.manage == true }
                // One that is for everyone needs no team.
                fun forAll(s: SiliconSpec) = s.use?.who == "everyone" || (s.use?.who == null && inside.settings?.use == "everyone")

                Column(Modifier.fillMaxWidth().padding(top = 22.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                    TeamFace(72.dp)
                    Text(team.name, style = Type.heading, textAlign = TextAlign.Center, modifier = Modifier.padding(top = 12.dp).semantics { heading() })
                    if (!team.description.isNullOrBlank()) Text(team.description, style = Type.small, textAlign = TextAlign.Center)
                    if (team.adminTeam) Text("Everyone in it is an admin of ${org.title}.", style = Type.small, textAlign = TextAlign.Center)
                    if (all || may && me.can.invite) FlowRow(Modifier.padding(top = 14.dp), horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        if (all) Button("Change", { asks = TeamAsks.Name }, look = Look.Secondary, enabled = !LocalAway.current)
                        if (may && me.can.invite) Button("Invite", { asks = TeamAsks.Invite }, look = Look.Secondary, icon = Ph.UserPlus)
                    }
                }

                Heading(plural(team.members.size, "person", "people"), if (may) ({ Button("Add or remove", { asks = TeamAsks.People }, look = Look.Ghost, icon = Ph.Plus, enabled = !LocalAway.current) }) else null)
                if (inIt.isEmpty()) Hint("Nobody is in it yet.", first = true)
                else Card {
                    inIt.forEach { p ->
                        val leads = p.uuid in team.admins
                        ListRow(p.title, detail = listOfNotNull(bare(p.id), if (p.runs) roleName(p.role) else null).joinToString(" · "), leading = { PersonFace(p, 38) }, divider = p != inIt.last(), trailing = {
                            if (!may) { if (leads) Text("Team admin", style = Type.small) }
                            else Row(verticalAlignment = Alignment.CenterVertically) {
                                PickOne("What ${p.title} is in ${team.name}", listOf("" to "Member", "admin" to "Team admin"), if (leads) "admin" else "") { to ->
                                    val on = to == "admin"
                                    doing { change(json("admins" to if (on) team.admins + p.uuid else team.admins - p.uuid)); Told.say(if (on) "${p.title} looks after ${team.name} now." else "Saved.") }
                                }
                                IconButton(Ph.X, {
                                    doing { change(json("remove" to listOf(p.uuid))); Told.say("${p.title} isn’t in ${team.name} any more.", "Undo", 10) { doing { change(json("add" to listOf(p.uuid))) } } }
                                }, tint = Ui.textMuted, enabled = !LocalAway.current, label = "Take ${p.title} out of ${team.name}")
                            }
                        }) { nav.go(Screen.OrgMember(p.uuid)) }
                    }
                }
                if (may) Hint("A team admin decides who is in the team, can invite people into it and make silicons, and sees when its people were here.")

                Heading("Silicons", if (mine.any { !forAll(it) }) ({ Button("Change", { asks = TeamAsks.Silicons }, Modifier.semantics { contentDescription = "Change its silicons" }, look = Look.Ghost, enabled = !LocalAway.current) }) else null)
                if (its.isNotEmpty()) Card {
                    its.forEach { s -> ListRow(s.name, detail = s.description, leading = { Avatar(s.who, size = 38.dp) }, chevron = true, divider = s != its.last()) { nav.go(if (s.can?.manage == true) Screen.WhoUses(s.handle) else Screen.Info("s:${s.handle}")) } }
                }
                Hint(if (its.isNotEmpty()) "And every silicon that is for everyone in ${org.title}." else "The silicons that are for everyone in ${org.title}, and no others.", first = its.isEmpty())

                val set = inside.settings
                if (set != null) {
                    Heading("Rights to the Home") { Button("All rights", { nav.go(SettingsPart.OrgHome.screen) }, look = Look.Ghost) }
                    Card {
                        RIGHTS.forEach { r ->
                            val was = set.right(r.id)
                            ListRow(r.title, detail = r.about, divider = r != RIGHTS.last(), trailing = {
                                if (team.adminTeam) Text("As admins", style = Type.small)
                                else Toggle(id in was.teams, { on ->
                                    val next = was.copy(teams = if (on) was.teams + id else was.teams - id)
                                    book.inside.set(inside.copy(settings = set.copy(rights = set.rights + (r.id to next))))
                                    doing {
                                        try {
                                            val got = Beetle.api.patch("/api/org/settings", json("rights" to rightBody(r.id, next))).decode<OrgInside>()
                                            got.settings?.let { book.inside.set((book.inside.value ?: inside).copy(settings = it)) }
                                            Told.say("Saved.")
                                        } catch (e: Exception) { book.inside.set(inside); throw e }
                                    }
                                }, enabled = !LocalAway.current)
                            })
                        }
                    }
                } else if (team.rights.isNotEmpty()) {
                    Heading("Rights to the Home")
                    Hint("${listed(RIGHTS.filter { it.id in team.rights }.map { it.title })}.", first = true)
                }

                if (all) { Spacer(Modifier.height(22.dp)); Card { ListRow("Delete team", icon = Ph.Trash, danger = true, divider = false) { asks = TeamAsks.Delete } } }
                Spacer(Modifier.height(24.dp))

                fun done() { asks = null }
                when (asks) {
                    null -> Unit
                    TeamAsks.Name -> TeamSheet(team, people, ::done) { }
                    TeamAsks.Invite -> InviteSheet(id, ::done)
                    TeamAsks.People -> PickWho("Who is in ${team.name}?", Chosen(people = team.members), emptyList(), people, ::done) { got ->
                        done()
                        val plus = got.people - team.members.toSet()
                        val minus = team.members - got.people.toSet()
                        if (plus.isNotEmpty() || minus.isNotEmpty()) doing { change(json("add" to plus, "remove" to minus)); Told.say("Saved.") }
                    }
                    TeamAsks.Silicons -> PickSilicons("What can ${team.name} use?", mine, team.silicons, ::done, fixed = { if (forAll(it)) "For everyone in ${org.title}" else null }) { got ->
                        done()
                        doing {
                            mine.filter { !forAll(it) && (it.handle in got) != (it.handle in team.silicons) }.forEach { s ->
                                val use = book.who(s.handle).value?.use ?: s.use ?: Chosen()
                                val next = Chosen("chosen", if (s.handle in got) use.teams + id else use.teams - id, use.people)
                                Beetle.api.put("/api/silicons/${Api.enc(s.handle)}/who", json("use" to next.wire()))
                            }
                            Told.say("Saved.")
                            Orgs.changed("teams")
                        }
                    }
                    TeamAsks.Delete -> DeleteTeam(team, org.title, silicons, ::done) { nav.leave(Screen.OrgTeam(id)) }
                }
            }
        }
    }
}

@Composable
private fun DeleteTeam(team: Team, org: String, silicons: List<SiliconSpec>, onDone: () -> Unit, gone: () -> Unit) {
    val alone = silicons.filter { s -> s.use?.let { it.who == "chosen" && it.teams == listOf(team.id) && it.people.isEmpty() } == true }
    var busy by remember { mutableStateOf(false) }
    val more = if (alone.isEmpty()) "" else "\n\n${if (alone.size == 1) "${alone[0].name} is" else "${alone.size} silicons are"} only for this team. After this, only owners and admins can use ${if (alone.size == 1) "it" else "them"}."
    Confirm("Delete ${team.name}?", "Its people stay in $org, and lose what they had only by this team.$more", "Delete team", onDone, danger = true, busy = busy) {
        busy = true
        doing({ busy = false }) { Beetle.api.delete("/api/org/teams/${Api.enc(team.id)}"); onDone(); gone(); Told.say("${team.name} is gone."); Orgs.changed("teams") }
    }
}
