package com.teamofsilicons.beetle.org

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.layout.FlowRow
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.accounts.Seat
import com.teamofsilicons.beetle.accounts.SignOutSheet
import com.teamofsilicons.beetle.accounts.Wanted
import com.teamofsilicons.beetle.accounts.WantedSheet
import com.teamofsilicons.beetle.accounts.rememberSigningOut
import com.teamofsilicons.beetle.feel.Feel
import com.teamofsilicons.beetle.net.ApiError
import com.teamofsilicons.beetle.ui.AccountFace
import com.teamofsilicons.beetle.ui.Button
import com.teamofsilicons.beetle.ui.Card
import com.teamofsilicons.beetle.ui.Dots
import com.teamofsilicons.beetle.ui.Look
import com.teamofsilicons.beetle.ui.Nav
import com.teamofsilicons.beetle.ui.OrgFace
import com.teamofsilicons.beetle.ui.Ph
import com.teamofsilicons.beetle.ui.PhIcon
import com.teamofsilicons.beetle.ui.Screen
import com.teamofsilicons.beetle.ui.Shapes
import com.teamofsilicons.beetle.ui.Sheet
import com.teamofsilicons.beetle.ui.SheetItem
import com.teamofsilicons.beetle.ui.SignInFlow
import com.teamofsilicons.beetle.ui.Type
import com.teamofsilicons.beetle.ui.Ui
import com.teamofsilicons.beetle.ui.bare
import kotlinx.coroutines.launch

// The first time, and whatever else is decided before there is something to see (docs/organizations.md, 4.1 to 4.4): how
// Beetle is used, and which of their organizations to open. Nothing is made for somebody new.

/** What opens once an account was signed in (SignInFlow.start): the pages by the names a sign-in carries them under. */
object Then {
    const val MAKE = "make"
    const val ORGS = "orgs"
    const val WELCOME = "welcome"
    /** They just joined: the silicons there are for them. */
    const val IN = "in"
    fun invited(id: String) = "invited/$id"
    fun join(token: String) = "join/$token"

    fun screen(then: String?): Screen? = when {
        then == null -> null
        then == MAKE -> Screen.MakeOrg
        then == ORGS -> Screen.YourOrgs
        then == WELCOME -> Screen.OrgWelcome
        then.startsWith("invited/") -> Screen.Invited(then.substringAfter('/'))
        then.startsWith("join/") -> Screen.JoinOrg(then.substringAfter('/'))
        else -> null
    }
}

/** How they use Beetle: asked once of who is new, and of who came by a link to one silicon once they want one of their own. */
@Composable
fun ChooseScreen(nav: Nav, onBack: (() -> Unit)? = null) {
    val seat = Beetle.seat
    val scope = rememberCoroutineScope()
    val said by Beetle.accounts.device.collectAsState()
    var busy by remember { mutableStateOf<String?>(null) }
    var problem by remember { mutableStateOf<ApiError?>(null) }
    LaunchedEffect(Unit) { Beetle.accounts.read() }
    fun choose(way: String, run: suspend () -> Unit) {
        if (busy != null) return
        Feel.tap()
        busy = way
        problem = null
        scope.launch { try { run() } catch (e: ApiError) { problem = e }; busy = null }
    }
    BeginPage("How will you use Beetle?", onBack, under = { YouAre(seat) }) {
        val invites = said?.invites.orEmpty()
        if (invites.isNotEmpty()) { InvitesCard(invites, nav); Spacer(Modifier.height(20.dp)) }
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Way(Ph.User, "Individual", "A Home and silicons of your own.", busy == "individual") { choose("individual") { seat.repo.start("individual") } }
            Way(Ph.Buildings, "Organization", "One Home and silicons shared with your team.", busy == "organization") {
                choose("organization") { Beetle.accounts.read().join(); nav.go(if (hasOrgs()) Screen.YourOrgs else Screen.MakeOrg) }
            }
        }
        Text("You can add the other at any time.", style = Type.small, modifier = Modifier.padding(top = 14.dp, start = 2.dp))
        problem?.let { Failed(it, Modifier.padding(top = 14.dp)) }
    }
}

@Composable
private fun Way(icon: String, title: String, text: String, busy: Boolean, run: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().clip(Shapes.overlay).border(1.dp, Ui.borderStrong, Shapes.overlay).clickable(role = Role.Button, onClick = run).padding(horizontal = 16.dp, vertical = 20.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(48.dp).clip(Shapes.container).background(Ui.muted), contentAlignment = Alignment.Center) { if (busy) Dots(dot = 5.dp) else PhIcon(icon, size = 24.dp) }
        Column(Modifier.weight(1f).padding(horizontal = 14.dp)) {
            Text(title, style = Type.title)
            Text(text, style = Type.body.copy(color = Ui.secondary))
        }
        PhIcon(Ph.CaretRight, size = 18.dp, tint = Ui.faint)
    }
}

/** Organizations that wait for an answer, with the one thing to do about it. */
@Composable
fun InvitesCard(invites: List<Invite>, nav: Nav) = Card {
    invites.forEach { i ->
        FaceRow({ OrgFace(i.who, size = 40.dp) }, "${i.title} invited you", listOfNotNull(i.by.name.ifBlank { null }?.let { "From $it" }, i.teams.takeIf { it.isNotEmpty() }?.let { "To ${listed(it)}" }).joinToString(". ").ifEmpty { "${i.handle}.${i.orgId}" }, divider = i != invites.last()) {
            Button("Join", { nav.go(Screen.Invited(i.id)) })
        }
    }
}

/** Whose page this is, at its foot, and another account in its place. */
@Composable
fun YouAre(seat: Seat) {
    val context = LocalContext.current
    val me by seat.repo.me.collectAsState()
    val out = rememberSigningOut()
    var others by remember { mutableStateOf(false) }
    val who = me?.let { seat.who } ?: seat.who
    Box(Modifier.fillMaxWidth().height(1.dp).background(Ui.borderSubtle))
    // (Where both don't fit beside each other, as with large text, the button stands under the name.)
    FlowRow(Modifier.fillMaxWidth().padding(start = 20.dp, end = 8.dp, top = 10.dp, bottom = 10.dp), horizontalArrangement = Arrangement.SpaceBetween, itemVerticalAlignment = Alignment.CenterVertically) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            AccountFace(who, seat.org, size = 34.dp)
            Column(Modifier.padding(horizontal = 10.dp)) {
                Text(who.label, style = Type.label, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(who.id, style = Type.small, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
        Button("Use another account", { others = true }, look = Look.Ghost)
    }
    if (others) Sheet({ others = false }, title = "Use another account") {
        Beetle.accounts.all.collectAsState().value.filter { it !== seat && it.chosen }.forEach { s ->
            Row(Modifier.fillMaxWidth().clickable { others = false; Beetle.front.show(s) }.padding(horizontal = 20.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                AccountFace(s.who, s.org, size = 34.dp)
                Column(Modifier.padding(start = 14.dp)) { Text(s.place ?: "Individual", style = Type.label); Text(s.id, style = Type.small) }
            }
        }
        SheetItem(Ph.UserPlus, "Another Silicon Account", "Sign in with one you have, or make a new one.") { others = false; SignInFlow.start(context) }
        SheetItem(Ph.SignOut, if (Beetle.accounts.only) "Sign out" else "Sign out of this account", danger = true) { others = false; out.ask() }
    }
    SignOutSheet(out)
}

/** There is an organization to open, or one that asked them in. */
fun hasOrgs(): Boolean = Beetle.accounts.run { all.value.any { it.place != null } || sessions.now.ended.any { it.place != null } || device.value?.let { it.orgs.isNotEmpty() || it.invites.isNotEmpty() } == true }

/** Which one to open: those signed in here, those that only need a sign-in, and those that wait for an answer. */
@Composable
fun YourOrgsScreen(nav: Nav) {
    val here = Beetle.accounts
    val all by here.all.collectAsState()
    val said by here.device.collectAsState()
    val kept by here.sessions.all.collectAsState()
    var problem by remember { mutableStateOf<ApiError?>(null) }
    var looked by remember { mutableStateOf(false) }
    var again by remember { mutableStateOf(0) }
    var want by remember { mutableStateOf<Wanted?>(null) }
    LaunchedEffect(again) {
        problem = null
        // Asked with their own account, so that what it is in by now is known.
        here.individual?.let { own -> try { own.within { own.api.get("/api/orgs") } } catch (e: ApiError) { problem = e } }
        here.read().join()
        looked = true
        if (problem == null && !hasOrgs()) { nav.drop(Screen.YourOrgs); nav.go(Screen.MakeOrg) }
    }
    BeginPage("Your organizations", { nav.back() }, foot = { Button("Make a new organization", { nav.go(Screen.MakeOrg) }, Modifier.fillMaxWidth(), look = Look.Secondary, icon = Ph.Plus, big = true) }) {
        problem?.let { Trouble(it, here.individual, Modifier.padding(bottom = 14.dp), Then.ORGS) { again++ } }
        val invites = said?.invites.orEmpty()
        val open = all.filter { it.place != null }
        val ended = kept.ended.filter { it.place != null }
        val beside = said?.orgs.orEmpty()
        if (invites.isEmpty() && open.isEmpty() && ended.isEmpty() && beside.isEmpty()) { if (!looked) Waiting("Looking for your organizations…"); return@BeginPage }
        if (invites.isNotEmpty()) { InvitesCard(invites, nav); Spacer(Modifier.height(14.dp)) }
        val last = open.size + ended.size + beside.size - 1
        if (last >= 0) Card {
            open.forEachIndexed { i, s -> OrgLine(s.org ?: s.who, s.place.orEmpty(), s.id, s.me?.org?.role, "Open", i < last) { Beetle.front.show(s); nav.begun() } }
            ended.forEachIndexed { i, e -> OrgLine(orgWho(e.who.id.substringAfterLast('.'), e.place.orEmpty(), null), e.place.orEmpty(), e.who.id, null, "Sign in", open.size + i < last) { want = Wanted(e.who.id, "Open ${e.place}") } }
            beside.forEachIndexed { i, o -> OrgLine(o.who, o.who.name, o.account.id, o.role, "Sign in", open.size + ended.size + i < last) { want = Wanted(o.account.id, "Open ${o.who.name}") } }
        }
        if (said?.away == true) Text("Silicon Organizations isn’t answering, so some of your organizations may be missing here.", style = Type.small, modifier = Modifier.padding(top = 12.dp, start = 2.dp))
    }
    want?.let { WantedSheet(it) { want = null } }
}

@Composable
private fun OrgLine(face: com.teamofsilicons.beetle.data.Who, name: String, id: String, role: String?, button: String, divider: Boolean, run: () -> Unit) =
    FaceRow({ OrgFace(face, size = 40.dp) }, name, listOf(bare(id), roleName(role)).filter { it.isNotBlank() }.joinToString(" · "), divider) { Button(button, run, look = Look.Secondary) }

// ---------- while there is no silicon yet ----------

const val WHAT_IS_IT = "A silicon is an AI agent with a name, a memory and work of its own."

/** What there is to do while there is no silicon yet, in the place of the chats. Something may be there already ([small]): then it stands under it, and is said shorter. */
@Composable
fun FirstThing(nav: Nav, dm: Boolean, modifier: Modifier = Modifier, day: com.teamofsilicons.beetle.today.DayThing? = null) {
    val me = Beetle.repo.me.collectAsState().value ?: return
    val org = me.org
    fun silicon() { Feel.tap(); nav.go(Screen.NewSilicon(visit = System.nanoTime())) }
    var inviting by remember { mutableStateOf(false) }
    Column(modifier.fillMaxWidth().padding(horizontal = 32.dp, vertical = 24.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        if (day != null) com.teamofsilicons.beetle.today.DayPage(day, 250.dp, Type.label)
        else if (org != null) OrgFace(orgWho(org.orgId, org.name, org.logo), size = 72.dp)
        else androidx.compose.foundation.Image(androidx.compose.ui.res.painterResource(com.teamofsilicons.beetle.R.drawable.beetle_mark), null, Modifier.size(84.dp))
        Spacer(Modifier.height(18.dp))
        val title = when {
            !me.member -> "No chats yet"
            org == null -> "Make your first silicon"
            me.can.make -> "Make ${org.title}’s first silicon"
            else -> "${org.title} has no silicons for you yet"
        }
        Text(title, style = Type.heading, textAlign = TextAlign.Center)
        Text(if (!me.member) "A silicon someone shares with you shows up here." else WHAT_IS_IT, style = Type.body.copy(color = Ui.secondary), textAlign = TextAlign.Center, modifier = Modifier.padding(top = 6.dp))
        Spacer(Modifier.height(20.dp))
        if (me.member && me.can.make) Button("Make a silicon", ::silicon, Modifier.fillMaxWidth(), icon = Ph.Sparkle, big = true)
        else if (me.member && me.can.ask) Button("Ask for a silicon", ::silicon, Modifier.fillMaxWidth(), big = true)
        if (org != null && me.can.make && me.can.invite) { Spacer(Modifier.height(8.dp)); Button("Invite people", { inviting = true }, Modifier.fillMaxWidth(), look = Look.Secondary, big = true) }
        if (dm) Row(Modifier.padding(top = 10.dp).clip(Shapes.control).clickable(role = Role.Button) { nav.go(Screen.NewChat) }.padding(horizontal = 10.dp, vertical = 12.dp)) {
            Text(if (me.member) "or " else "", style = Type.body.copy(color = Ui.textMuted))
            Text(if (!me.member) "Start a chat" else if (org != null) "start a chat with someone in ${org.title}" else "start a chat with someone you know", style = Type.body.copy(color = Ui.accent), textAlign = TextAlign.Center)
        }
    }
    if (inviting) InviteTo(nav) { inviting = false }
}

// ---------- links that let somebody in ----------

/** Opens what an invitation's address says ([linkIn]), as if it had been pressed: to an organization, a group, or one silicon. */
fun openLink(link: Pair<String, String>, nav: Nav, context: android.content.Context) {
    val (kind, what) = link
    when (kind) {
        "org/join" -> nav.go(Screen.JoinOrg(what))
        "org/invite" -> nav.go(Screen.Invited(what))
        "invite" -> nav.go(Screen.GuestIn(what))
        "join" -> com.teamofsilicons.beetle.ui.Joining.token = what
        else -> com.teamofsilicons.beetle.ui.chat.Links.open(context, "${Beetle.api.base}/#/$kind/$what")
    }
}
