package com.teamofsilicons.beetle.org

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.layout.heightIn
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.ui.OrgFace
import com.teamofsilicons.beetle.data.SiliconAsk
import com.teamofsilicons.beetle.data.SiliconAsks
import com.teamofsilicons.beetle.data.SiliconSpec
import com.teamofsilicons.beetle.data.Who
import com.teamofsilicons.beetle.data.decode
import com.teamofsilicons.beetle.data.json
import com.teamofsilicons.beetle.feel.Feel
import com.teamofsilicons.beetle.home.HomeWords
import com.teamofsilicons.beetle.home.UsageRings
import com.teamofsilicons.beetle.home.accounts
import com.teamofsilicons.beetle.net.Api
import com.teamofsilicons.beetle.net.ApiError
import com.teamofsilicons.beetle.settings.SettingsPart
import com.teamofsilicons.beetle.ui.Avatar
import com.teamofsilicons.beetle.ui.Button
import com.teamofsilicons.beetle.ui.Card
import com.teamofsilicons.beetle.ui.ListRow
import com.teamofsilicons.beetle.ui.Look
import com.teamofsilicons.beetle.ui.Nav
import com.teamofsilicons.beetle.ui.OrgFace
import com.teamofsilicons.beetle.ui.Ph
import com.teamofsilicons.beetle.ui.PhIcon
import com.teamofsilicons.beetle.ui.Screen
import com.teamofsilicons.beetle.ui.Shapes
import com.teamofsilicons.beetle.ui.Sheet
import com.teamofsilicons.beetle.ui.Told
import com.teamofsilicons.beetle.ui.Type
import com.teamofsilicons.beetle.ui.Ui
import com.teamofsilicons.beetle.ui.When

// The pages of an organization in Settings (docs/organizations.md, 4.12; web/org-pages.js): what there is at a glance, its silicons,
// and who may see and change its Home. settings/SettingsParts.kt says which of them there are for whom.

/** A heading over a part, with what can be done to all of it. */
@Composable
fun Heading(text: String, actions: (@Composable () -> Unit)? = null) = Row(Modifier.fillMaxWidth().padding(top = if (actions == null) 22.dp else 12.dp, bottom = if (actions == null) 8.dp else 0.dp).heightIn(min = if (actions == null) 0.dp else 40.dp), verticalAlignment = Alignment.CenterVertically) {
    Text(text, style = Type.small, modifier = Modifier.weight(1f).padding(start = 4.dp).semantics { heading() })
    actions?.invoke()
}

@Composable
private fun More(text: String, run: () -> Unit) = Row(Modifier.clip(Shapes.control).clickable(role = Role.Button, onClick = run).padding(start = 10.dp, end = 4.dp, top = 11.dp, bottom = 11.dp), verticalAlignment = Alignment.CenterVertically) {
    Text(text, style = Type.small.copy(color = Ui.ink))
    PhIcon(Ph.CaretRight, size = 14.dp, tint = Ui.textMuted, modifier = Modifier.padding(start = 4.dp))
}

private val SiliconSpec.runs: Boolean get() = status?.state == "running" || status?.state == "starting"
private val SiliconSpec.ready: Boolean get() = stage == null || stage == "deployed"
private val STATE = mapOf("running" to "Running", "starting" to "Starting", "paused" to "Paused", "stopped" to "Stopped", "crashed" to "Stopped unexpectedly")
private fun SiliconSpec.stateWords() = when { !ready -> "Not finished"; runs -> "Running"; else -> STATE[status?.state] ?: "Stopped" }

// ---------- the overview ----------

@Composable
fun OverviewPart(nav: Nav) {
    val me = Beetle.repo.me.collectAsState().value ?: return
    val org = me.org ?: return
    val can = me.can
    val book = Orgs.book
    val home by Beetle.repo.home.collectAsState()
    val silicons by Beetle.repo.silicons.collectAsState()
    val wishes by SiliconAsks.now.collectAsState()
    var inviting by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { Beetle.repo.loadSilicons(); if (can.home) Beetle.repo.loadHome() }
    val invites = if (can.invite) book.invites else null
    val seen = if (can.activity == "all" || can.activity == "teams") book.activity() else null
    Live(book.inside, book.members, invites, seen) {
        val inside = book.inside.value!!
        val people = book.members.value!!
        Column(Modifier.fillMaxWidth().padding(top = 22.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            OrgFace(orgWho(org.orgId, org.name, org.logo), size = 72.dp)
            Text(org.title, style = Type.heading, textAlign = TextAlign.Center, modifier = Modifier.padding(top = 12.dp).semantics { heading() })
            Text(listOfNotNull(org.orgId, inside.counts.members?.let { plural(it, "person", "people") }, inside.counts.silicons?.let { plural(it, "silicon") }).joinToString(" · "), style = Type.small, textAlign = TextAlign.Center, modifier = Modifier.padding(top = 2.dp))
            Text("You’re ${when (org.role) { "owner" -> "an owner"; "admin" -> "an admin"; else -> "a member" }}, as ${com.teamofsilicons.beetle.ui.bare(me.account?.id.orEmpty())}.", style = Type.small, textAlign = TextAlign.Center)
            FlowRow(Modifier.padding(top = 16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                if (can.invite) Button("Invite people", { inviting = true }, look = Look.Secondary, icon = Ph.UserPlus)
                if (can.make || can.ask) Button(if (can.make) "New silicon" else "Ask for a silicon", { nav.go(Screen.NewSilicon(visit = System.nanoTime())) }, icon = Ph.Sparkle)
            }
        }

        val asked = invites?.value?.asked.orEmpty()
        val wanted = wishes.waiting
        if (asked.isNotEmpty() || wanted.isNotEmpty()) {
            Heading("Waiting for you")
            Card {
                val n = asked.size + wanted.size
                asked.forEachIndexed { i, a -> ListRow("${a.who.title} asks to join", detail = if (a.note.isNotBlank()) "“${a.note}”" else When.short(a.at), leading = { Avatar(a.who.who, size = 38.dp) }, chevron = true, divider = i < n - 1) { nav.go(SettingsPart.OrgInvites.screen) } }
                wanted.forEachIndexed { i, r -> ListRow(r.title, detail = r.says, leading = { Avatar(r.silicon, size = 38.dp) }, chevron = true, divider = asked.size + i < n - 1) { nav.go(Screen.SiliconAsk(r.id)) } }
            }
        }

        val ours = silicons.filter { it.org?.orgId == org.orgId }
        Heading("Silicons") { More("All silicons") { nav.go(SettingsPart.OrgSilicons.screen) } }
        if (ours.isEmpty()) Hint(if (can.make) "${org.title} has none yet." else "${org.title} has no silicons for you yet.", first = true)
        else Faces { ours.take(8).forEach { s -> Face(s.name, s.stateWords(), { Avatar(s.who, size = 56.dp) }) { nav.openSilicon("s:${s.handle}", unfinished = !s.ready) } } }

        if (can.home) {
            Heading("Home", if (can.settings) ({ More("Who can see it") { nav.go(SettingsPart.OrgHome.screen) } }) else null)
            Card { HomeRow(nav, if (can.usage) home?.accounts.orEmpty().size else 0) }
            Hint(oneHome(org.title))
        }

        seen?.value?.let { a ->
            Heading(if (can.activity == "teams") "Last 30 days, in the teams you look after" else "Last 30 days") { More("Activity") { nav.go(SettingsPart.OrgActivity.screen) } }
            val sent = a.byDay.sumOf { it.sent }
            val calls = a.byDay.sumOf { it.calls }
            Card {
                Row(Modifier.fillMaxWidth().padding(vertical = 14.dp)) {
                    Number(a.people.size, if (a.people.size == 1) "person was here" else "people were here", Modifier.weight(1f))
                    Number(sent, if (sent == 1) "message to silicons" else "messages to silicons", Modifier.weight(1f))
                    Number(calls, if (calls == 1) "call" else "calls", Modifier.weight(1f))
                }
            }
        }

        Heading(if (people.all) "People" else "People you see") { More("Members") { nav.go(SettingsPart.OrgMembers.screen) } }
        Faces {
            people.members.take(8).forEach { p ->
                Face(if (p.uuid == inside.me.uuid) "You" else p.title, if (p.role == "member") p.teams.joinToString(", ") { it.name } else roleName(p.role), { PersonFace(p, 56) }) { nav.go(Screen.OrgMember(p.uuid)) }
            }
        }
        Spacer(Modifier.height(24.dp))
    }
    if (inviting) InviteTo(nav) { inviting = false }
}

/** Somebody's face, with a green dot while they are in Beetle. */
@Composable
fun PersonFace(p: Member, size: Int) = Box {
    Avatar(p.who, size = size.dp)
    if (p.here == true) Box(Modifier.align(Alignment.BottomEnd).size(14.dp).clip(CircleShape).background(Ui.background).padding(2.dp).clip(CircleShape).background(Ui.green.fill).semantics { contentDescription = "Here now" })
}

@Composable
private fun Faces(content: @Composable () -> Unit) = Card { FlowRow(Modifier.fillMaxWidth().padding(8.dp), maxItemsInEachRow = if (com.teamofsilicons.beetle.settings.wide()) 8 else 4) { content() } }

@Composable
private fun Face(name: String, about: String, face: @Composable () -> Unit, run: () -> Unit) = Column(
    Modifier.width(80.dp).clip(Shapes.container).clickable(role = Role.Button, onClick = run).padding(vertical = 10.dp, horizontal = 4.dp), horizontalAlignment = Alignment.CenterHorizontally,
) {
    face()
    Text(name, style = Type.small.copy(color = Ui.ink), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 6.dp))
    Text(about.ifBlank { " " }, style = Type.tiny, maxLines = 1, overflow = TextOverflow.Ellipsis)
}

@Composable
private fun Number(n: Int, label: String, modifier: Modifier) = Column(modifier.padding(horizontal = 6.dp).semantics(mergeDescendants = true) { }, horizontalAlignment = Alignment.CenterHorizontally) {
    Text("%,d".format(n), style = Type.heading)
    Text(label, style = Type.small, textAlign = TextAlign.Center)
}

/** The Home in one line: what is wrong with it or what it has, and what is left of its accounts as rings. */
@Composable
private fun HomeRow(nav: Nav, rings: Int) {
    val home by Beetle.repo.home.collectAsState()
    ListRow(HomeWords.short(home) ?: "Looking at the Home…", detail = "The model accounts its silicons think with.", icon = Ph.HouseSimple, chevron = true, divider = false, trailing = {
        if (rings > 0) Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) { home?.providers.orEmpty().flatMap { p -> p.accounts.map { p to it } }.take(3).forEach { (p, a) -> UsageRings(a, p.id, 26.dp) } }
    }) { nav.go(SettingsPart.Home.screen) }
}

// ---------- its silicons ----------

@Composable
fun OrgSiliconsPart(nav: Nav) {
    val me = Beetle.repo.me.collectAsState().value ?: return
    val org = me.org ?: return
    val can = me.can
    val book = Orgs.book
    val live by Beetle.repo.silicons.collectAsState()
    val wishes by SiliconAsks.now.collectAsState()
    var bringing by remember { mutableStateOf<Elsewhere?>(null) }
    LaunchedEffect(Unit) { Beetle.repo.loadSilicons(); SiliconAsks.load() }
    Live(book.silicons, book.inside, if (can.settings) book.teams else null) {
        val inside = book.inside.value!!
        // How each one runs comes live with the list of chats; who it is for only from here.
        val all = book.silicons.value!!.silicons.map { s -> live.firstOrNull { it.handle == s.handle }?.let { now -> s.copy(displayName = now.displayName, description = now.description, pfp = now.pfp, seed = now.seed ?: s.seed, status = now.status, stage = now.stage) } ?: s }
        val mine = all.filter { it.can?.manage == true && it.ready }
        val asked = wishes.items.filter { it.org != null && (it.waits || it.mine) }
        if (can.settings) inside.settings?.let { set ->
            fun save(use: String) {
                if (use == set.use) return
                book.inside.set(inside.copy(settings = set.copy(use = use)))
                doing { try { Beetle.api.patch("/api/org/settings", json("use" to use)); Told.say("Saved.") } catch (e: ApiError) { book.inside.set(inside); throw e } }
            }
            Heading("New silicons are for")
            Ways {
                Way("Everyone in ${org.title}", on = set.use != "chosen") { save("everyone") }
                Way("Only who I choose", on = set.use == "chosen", divider = false) { save("chosen") }
            }
            Hint("Each one can be changed by itself. Owners and admins can always use all of them.")
        }
        if (asked.isNotEmpty()) {
            Heading(if (can.settings) "Waiting for an answer" else "You asked for")
            Card { asked.forEach { AskedFor(it, nav, it != asked.last()) } }
        }
        Heading("Silicons") {
            val off = mine.filter { !it.runs }
            val on = mine.filter { it.runs }
            if (off.size > 1) Act("Start all", look = Look.Ghost) { toAll(off, "resume") }
            if (on.size > 1) Act("Pause all", look = Look.Ghost) { toAll(on, "pause") }
        }
        if (all.isNotEmpty()) Card { all.forEach { s -> OurSilicon(s, inside.settings?.use, s != all.last()) { if (s.can?.manage == true && s.ready) nav.go(Screen.Info("s:${s.handle}")) else nav.openSilicon("s:${s.handle}", unfinished = !s.ready) } } }
        else Hint(if (can.make) "${org.title} has none yet. What you make here belongs to ${org.title}." else "${org.title} has no silicons for you yet.", first = true)
        if (can.make || can.ask) Button(if (can.make) "New silicon" else "Ask for one", { nav.go(Screen.NewSilicon(visit = System.nanoTime())) }, Modifier.padding(top = 12.dp), look = Look.Secondary, icon = Ph.Plus)
        Hint(oneHome(org.title))
        val elsewhere = book.silicons.value!!.elsewhere
        if (elsewhere.isNotEmpty()) {
            Heading("Bring one to Beetle")
            Card { elsewhere.forEach { s -> FaceRow({ Avatar(s.who, size = 38.dp) }, s.name, s.id, s != elsewhere.last()) { Button("Bring", { bringing = s }, look = Look.Secondary, enabled = !LocalAway.current) } } }
            Hint("${org.title}’s silicons that run somewhere else.")
        }
        Spacer(Modifier.height(24.dp))
    }
    bringing?.let { s ->
        var busy by remember { mutableStateOf(false) }
        Confirm("Bring ${s.name} to Beetle?", "It stops where it runs now, because it gets a new key. Then it lives in ${org.title}’s Home.", "Bring ${s.name}", { bringing = null }, busy = busy) {
            busy = true
            doing({ busy = false }) {
                val got = Beetle.api.request("POST", "/api/org/silicons/bring", json("uuid" to s.uuid), slow = true).decode<SiliconSpec>()
                bringing = null
                Beetle.repo.loadSilicons(); Beetle.repo.loadRail(); book.silicons.read()
                nav.openSilicon("s:${got.handle}", unfinished = !got.ready)
            }
        }
    }
}

private suspend fun toAll(some: List<SiliconSpec>, action: String) {
    some.forEach { Beetle.api.post("/api/silicons/${Api.enc(it.handle)}/action", json("action" to action)) }
    Beetle.repo.loadSilicons()
    Orgs.book.silicons.read()
}

@Composable
private fun OurSilicon(s: SiliconSpec, rest: String?, divider: Boolean, open: () -> Unit) {
    val manage = s.can?.manage == true
    val who = when { s.use?.who == "everyone" || (s.use?.who == null && rest != "chosen") -> "Everyone"; else -> s.forWhom?.ifBlank { null } ?: "Only owners and admins" }
    val detail = listOfNotNull(
        s.stateWords().takeIf { !s.ready || !s.runs },
        if (manage) listOfNotNull(who, s.guestsCount?.takeIf { it > 0 }?.let { plural(it, "guest") }, s.maker?.name?.takeIf { it.isNotBlank() }?.let { "by $it" }).joinToString(" · ") else s.description?.ifBlank { null } ?: s.id,
    ).joinToString(" · ")
    ListRow(s.name, detail = detail, leading = { Avatar(s.who, size = 38.dp) }, chevron = true, divider = divider, onClick = open)
}

/** What was asked for, and what came of it. */
@Composable
private fun AskedFor(r: SiliconAsk, nav: Nav, divider: Boolean) {
    val face = @Composable { Avatar(r.who, size = 38.dp) }
    val by = r.answeredBy?.name?.ifBlank { null } ?: "An owner or admin"
    if (!r.mine) { ListRow(r.title, detail = r.says, leading = face, chevron = true, divider = divider) { nav.go(Screen.SiliconAsk(r.id)) }; return }
    val text = when (r.state) { "waiting" -> "Owners and admins were asked."; "making" -> if (r.stopped) r.says else "It’s being made."; "made" -> "$by said yes."; else -> "$by said no.${r.reason?.takeIf { it.isNotBlank() }?.let { " “$it”" }.orEmpty()}" }
    val made = r.made?.handle?.ifBlank { null }
    ListRow(r.who.label, detail = text, leading = face, chevron = made != null, divider = divider, trailing = if (made == null) ({ Text(When.short(r.at), style = Type.tiny) }) else null, onClick = made?.let { h -> { nav.openSilicon("s:$h", unfinished = r.state != "made") } })
}

// ---------- who may see and change the Home ----------

internal class Right(val id: String, val title: String, val about: String, val icon: String)
internal val RIGHTS = listOf(
    Right("home", "See the Home", "Its model accounts by name, its silicons and its models. Not how much is used.", Ph.HouseSimple),
    Right("usage", "See usage", "Limits, and how much is used.", Ph.ChartBar),
    Right("configure", "Change the Home", "Connect and remove model accounts, and choose models. Includes the two above.", Ph.SlidersHorizontal),
    Right("make", "Make silicons", "And look after the ones they made.", Ph.Sparkle),
)
const val MADE_IN = "At Silicon Organizations it’ll say that you made them. Beetle notes who asked."

@Composable
fun OrgRightsPart(nav: Nav) {
    val org = Beetle.repo.me.collectAsState().value?.org ?: return
    val book = Orgs.book
    val home by Beetle.repo.home.collectAsState()
    var giving by remember { mutableStateOf<Right?>(null) }
    LaunchedEffect(Unit) { Beetle.repo.loadHome() }

    fun save(right: String, next: Chosen, undo: Boolean = true) {
        val was = book.inside.value ?: return
        val set = was.settings ?: return
        val before = set.right(right)
        fun with(v: Chosen) = was.copy(settings = set.copy(rights = set.rights + (right to v)))
        book.inside.set(with(next))
        doing {
            try {
                val got = Beetle.api.patch("/api/org/settings", json("rights" to rightBody(right, next))).decode<OrgInside>()
                got.settings?.let { book.inside.set((book.inside.value ?: was).copy(settings = it)) }
                Told.say("Saved.", if (undo) "Undo" else null, secs = if (undo) 10 else 4) { save(right, before, undo = false) }
            } catch (e: ApiError) { book.inside.set(was); throw e }
        }
    }

    Live(book.inside, book.teams, book.members) {
        val set = book.inside.value!!.settings ?: OrgSettings()
        val teams = book.teams.value!!.teams
        val people = book.members.value!!.members
        Spacer(Modifier.height(14.dp))
        Card {
            val names = home?.accounts.orEmpty().map { it.name }
            ListRow("Open ${org.title}’s Home", detail = if (names.isEmpty()) "The model accounts its silicons think with, and what is left of them." else if (names.size > 3) "${names.take(3).joinToString(", ")} and ${names.size - 3} more" else listed(names), icon = Ph.HouseSimple, chevron = true, divider = false) { nav.go(SettingsPart.Home.screen) }
        }
        Hint(oneHome(org.title))
        Heading("Who can also")
        Hint("Owners and admins always can. Give a right to teams or to single people.", first = true)
        Spacer(Modifier.height(10.dp))
        RIGHTS.forEach { r ->
            val value = set.right(r.id)
            Card(Modifier.padding(bottom = 10.dp)) {
                Row(Modifier.fillMaxWidth().padding(14.dp)) {
                    PhIcon(r.icon, tint = Ui.secondary)
                    Column(Modifier.padding(start = 12.dp)) {
                        Text(r.title, style = Type.body, modifier = Modifier.semantics { heading() })
                        Text(r.about, style = Type.small)
                        ChosenChips(value, teams, people, Modifier.padding(top = 10.dp), onAdd = { giving = r }) { save(r.id, it) }
                        if (r.id == "make" && !value.none) Text(MADE_IN, style = Type.small, modifier = Modifier.padding(top = 8.dp))
                    }
                }
            }
        }
        Spacer(Modifier.height(14.dp))
        giving?.let { r ->
            PickWho("Who can ${r.title.replaceFirstChar { it.lowercase() }}?", set.right(r.id), teams, people, { giving = null }, text = if (r.id == "make") MADE_IN else null, always = alwaysCan(null)) { giving = null; save(r.id, it) }
        }
    }
}

/** One right, as it is sent: who has it takes the place of who had it. */
internal fun rightBody(right: String, v: Chosen) = kotlinx.serialization.json.JsonObject(mapOf(right to kotlinx.serialization.json.JsonObject(v.wire() - "who")))

/** A question before something that can't be taken back, or that somebody else feels: what happens, then the two ways on. */
@Composable
fun Confirm(title: String, text: String, yes: String, onNo: () -> Unit, no: String = "Cancel", danger: Boolean = false, busy: Boolean = false, enabled: Boolean = true, more: (@Composable () -> Unit)? = null, onYes: () -> Unit) = Sheet(onNo, title = title) {
    Column(Modifier.fillMaxWidth().padding(horizontal = 20.dp)) {
        Text(text, style = Type.body.copy(color = Ui.secondary))
        more?.invoke()
        Row(Modifier.fillMaxWidth().padding(top = 20.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Button(no, onNo, Modifier.weight(1f), look = Look.Secondary, big = true, enabled = !busy)
            Button(yes, { Feel.tap(); onYes() }, Modifier.weight(1f), look = if (danger) Look.Danger else Look.Primary, big = true, busy = busy, enabled = enabled)
        }
    }
}
