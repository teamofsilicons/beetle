package com.teamofsilicons.beetle.org

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.runtime.saveable.rememberSaveable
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.accounts.Seat
import com.teamofsilicons.beetle.accounts.SaySheet
import com.teamofsilicons.beetle.data.SiliconSpec
import com.teamofsilicons.beetle.data.decode
import com.teamofsilicons.beetle.data.json
import com.teamofsilicons.beetle.data.obj
import com.teamofsilicons.beetle.data.str
import com.teamofsilicons.beetle.feel.Feel
import com.teamofsilicons.beetle.net.Api
import com.teamofsilicons.beetle.net.ApiError
import com.teamofsilicons.beetle.ui.Avatar
import com.teamofsilicons.beetle.ui.Button
import com.teamofsilicons.beetle.ui.Input
import com.teamofsilicons.beetle.ui.Labeled
import com.teamofsilicons.beetle.ui.Look
import com.teamofsilicons.beetle.ui.Nav
import com.teamofsilicons.beetle.ui.Ph
import com.teamofsilicons.beetle.ui.Screen
import com.teamofsilicons.beetle.ui.Shapes
import com.teamofsilicons.beetle.ui.Sheet
import com.teamofsilicons.beetle.ui.SignInFlow
import com.teamofsilicons.beetle.ui.Told
import kotlinx.coroutines.flow.drop
import com.teamofsilicons.beetle.ui.Type
import com.teamofsilicons.beetle.ui.Ui
import com.teamofsilicons.beetle.ui.bare
import kotlinx.coroutines.launch
import kotlinx.serialization.json.jsonObject
import java.time.Duration
import java.time.Instant

// Coming into an organization: by a link and by an invitation. Both are for a person's individual account, whichever account
// is on screen, and both say what the organization can see before anything is agreed to. Joining makes a work account, and
// one tap at Silicon Accounts opens it (docs/organizations.md, 4.7).

/** One of the two: [id] is the invitation's, or the link's own last part. [own]: whom it is for. */
class Coming(private val id: String, val link: Boolean, val own: Seat?) : ViewModel() {
    enum class At { Opening, NeedsOwn, Asking, Asked, No, Member, In, Over, Other, Failed }

    private val scope = viewModelScope
    private val api = (own ?: Beetle.seat).api
    private val path = if (link) "/api/org-links/${Api.enc(id)}" else "/api/org-invites/${Api.enc(id)}"
    val then get() = if (link) Then.join(id) else Then.invited(id)

    var at by mutableStateOf(At.Opening)
        private set
    var org by mutableStateOf(OrgShort())
        private set
    var by by mutableStateOf("")
        private set
    var teams by mutableStateOf<List<String>>(emptyList())
        private set
    /** Its admins let people in one by one. */
    var asks by mutableStateOf(false)
        private set
    /** This sign-in can't say yet what it is in: Silicon Accounts asks once more first. */
    var again by mutableStateOf(false)
        private set
    var account by mutableStateOf("")
        private set
    var problem by mutableStateOf<ApiError?>(null)
        private set
    var busy by mutableStateOf(false)
        private set
    var note by mutableStateOf("")
    val handle = IdBox(scope, free = if (link) ({ v -> ask { api.get("$path/handle?handle=${Api.enc(v)}") }.decode<Available>() }) else null)


    private suspend fun <T> ask(run: suspend () -> T): T = own?.within(run) ?: run()

    fun open() {
        at = At.Opening
        problem = null
        scope.launch {
            try {
                if (link) {
                    val d = ask { api.get(path) }.decode<LinkSeen>()
                    org = d.org; by = d.by.name; teams = d.teams; asks = d.ask
                    val me = d.me
                    at = when {
                        me?.state == "member" -> { account = "c:${me.handle}.${d.org.orgId}"; At.Member }
                        me == null || own == null || me.state == "individual_only" -> At.NeedsOwn
                        me.state == "asked" -> At.Asked
                        me.state == "no" -> At.No
                        else -> { again = me.signIn != null; handle.set(me.handle); At.Asking }
                    }
                } else if (own == null) at = At.NeedsOwn
                else {
                    val i = ask { api.get(path) }.decode<Invite>()
                    org = OrgShort(i.orgId, i.name, i.logo); by = i.by.name; teams = i.teams
                    handle.set(i.handle)
                    at = At.Asking
                }
            } catch (e: ApiError) { went(e) }
        }
    }

    private fun went(e: ApiError) {
        problem = e
        at = when { e.code == "link_over" || e.status == 404 || e.status == 410 -> At.Over; e.code == "other_account" -> At.Other; else -> At.Failed }
    }

    fun join() = send {
        val got = (if (link) api.post("$path/join", json("handle" to handle.value, "note" to note.trim().ifEmpty { null })) else api.post("$path/accept", json())).decode<OrgCome>()
        if (got.state == "asked") { at = At.Asked; return@send }
        if (got.org.orgId.isNotEmpty()) org = got.org
        account = got.account?.id ?: "c:${handle.value}.${org.orgId}"
        at = At.In
        Feel.receive()
        Beetle.accounts.read()
    }

    fun decline(then: () -> Unit) = send { api.post("$path/decline", json()); Beetle.accounts.read(); Told.say("You declined ${org.title}’s invitation."); then() }
    /** While they wait for an answer: Beetle said that something about their accounts changed. */
    suspend fun look() {
        if (at != At.Asked) return
        val now = try { ask { api.get(path) }.decode<LinkSeen>().me?.state } catch (e: ApiError) { return }
        if (now != "asked" && at == At.Asked) open()
    }

    /** They read that it was a no: Beetle shows it until then. */
    fun close(then: () -> Unit) { if (!busy) { busy = true; scope.launch { try { ask { api.delete("$path/join") } } catch (_: ApiError) { }; busy = false; then() } } }
    fun takeBack(then: () -> Unit) = send { api.delete("$path/join"); Told.say("Taken back."); then() }

    private fun send(run: suspend () -> Unit) {
        if (busy) return
        busy = true
        problem = null
        scope.launch {
            try { ask(run) } catch (e: ApiError) {
                when (e.code) {
                    "handle_taken" -> handle.problem(e.saying)
                    "link_over" -> at = At.Over
                    "already_member" -> open()
                    else -> if (at == At.Asking) problem = e else Told.say(e.saying)
                }
            }
            busy = false
        }
    }
}

/** To somebody who asked to come in and wasn’t let in. */
internal const val NOT_IN = "If you think that’s a mistake, talk to whoever sent you the link."

@Composable
fun InvitedScreen(id: String, nav: Nav) = ComingScreen(id, false, nav)
@Composable
fun JoinOrgScreen(token: String, nav: Nav) = ComingScreen(token, true, nav)

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ComingScreen(id: String, link: Boolean, nav: Nav) {
    Beetle.accounts.all.collectAsState().value
    Beetle.repo.me.collectAsState().value
    val own = Beetle.accounts.individual
    val context = LocalContext.current
    val m = viewModel(key = "coming:$id:${own?.slot}") { Coming(id, link, own) }
    // Opened once more later, it is asked again how it stands; turning the phone isn’t that.
    var come by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(m) { if (!come || m.at == Coming.At.Opening) m.open(); come = true }
    fun leave() { nav.back() }
    var declining by remember { mutableStateOf(false) }
    val wide = Modifier.fillMaxWidth()
    val name = m.org.title
    when (m.at) {
        Coming.At.Opening -> BeginPage(if (link) "Opening the link…" else "Opening the invitation…", ::leave) { Waiting("One moment") }
        Coming.At.Over -> BeginPage("This link doesn’t work any more", ::leave, foot = { Button("OK", ::leave, wide, big = true) }) { Lead("Ask whoever sent it for a new one.") }
        Coming.At.Other -> BeginPage("This invitation is for another account", ::leave, foot = {
            Button("Use another account", { SignInFlow.start(context, then = m.then) }, wide, big = true)
            Button("Not now", ::leave, wide, look = Look.Ghost)
        }) { Lead("Sign in with the account it was sent to.") }
        Coming.At.NeedsOwn -> BeginPage("Join ${name.ifEmpty { "an organization" }} on Beetle", ::leave, face = m.org.who.takeIf { name.isNotEmpty() }, foot = {
            Button("Continue", { SignInFlow.start(context, then = m.then) }, wide, big = true)
            Button("Not now", ::leave, wide, look = Look.Ghost)
        }) { Lead("${if (link) "Links are" else "Invitations are"} for your individual account. Choose it on the next page: it has no organization after its name.") }
        Coming.At.Failed -> BeginPage(if (link) "The link didn’t open" else "The invitation didn’t open", ::leave, foot = { Button("Not now", ::leave, wide, look = Look.Secondary, big = true) }) { m.problem?.let { Trouble(it, own, then = m.then) { m.open() } } }
        Coming.At.Member -> {
            // Open here already, or a sign-in away.
            val seat = Beetle.accounts.all.collectAsState().value.firstOrNull { it.me?.org?.orgId == m.org.orgId }
            BeginPage("You’re in $name already", ::leave, face = m.org.who, foot = { Button("Open $name", { if (seat != null) { nav.begun(); Beetle.front.show(seat) } else SignInFlow.start(context, m.account, Then.IN) }, wide, big = true) }) {
                if (seat == null) Lead("Choose ", bare(m.account), " on the next page.")
            }
        }
        // Not who said no, nor why.
        Coming.At.No -> BeginPage("$name didn’t let you in", ::leave, face = m.org.who, foot = { Button("OK", { m.close(::leave) }, wide, big = true, busy = m.busy) }) { Lead(NOT_IN) }
        Coming.At.Asked -> BeginPage("You asked to join", ::leave, face = m.org.who, foot = {
            Button("OK", ::leave, wide, big = true)
            Button("Take it back", { m.takeBack(::leave) }, wide, look = Look.Ghost, busy = m.busy)
        }) { Lead("We’ve asked $name’s admins. You’ll hear here when there’s an answer.")
            LaunchedEffect(m) { Beetle.accounts.device.drop(1).collect { m.look() } }
        }
        Coming.At.In -> BeginPage("You’re in $name", face = m.org.who, foot = { Button("Continue", { SignInFlow.start(context, m.account, Then.IN) }, wide, big = true) }) { Lead("Choose ", bare(m.account), " on the next page to open it.") }
        Coming.At.Asking -> BeginPage("Join $name on Beetle", ::leave, face = m.org.who, foot = {
            if (m.again) Button("Continue", { SignInFlow.start(context, own?.id, m.then) }, wide, big = true)
            else Button(if (m.asks) "Ask to join" else "Join $name", { Feel.tap(); m.join() }, wide, big = true, enabled = m.handle.ok, busy = m.busy)
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button("Not now", ::leave, Modifier.weight(1f), look = Look.Ghost, enabled = !m.busy)
                if (!link) Button("Decline", { declining = true }, Modifier.weight(1f), look = Look.Ghost, enabled = !m.busy)
            }
        }) {
            invitedBy(m.by, m.teams).ifEmpty { null }?.let { Lead(it, Modifier.padding(bottom = 14.dp)) }
            when {
                m.again -> Lead("To show your organizations, Silicon Accounts asks once more.", Modifier.padding(bottom = 18.dp))
                link -> {
                    IdField("Your handle", m.handle, "alex", after = ".${m.org.orgId}", last = !m.asks)
                    if (m.asks) Labeled("A word to its admins") { Input(m.note, { m.note = it.take(200) }, "Who you are, or why you’d like to join", lines = 2, label = "A word to its admins", keyboard = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences)) }
                }
            }
            if (!m.again && m.handle.ok) Lead("You’ll be ", "${m.handle.value}.${m.org.orgId}", ".", Modifier.padding(top = if (link) 14.dp else 0.dp, bottom = 18.dp)) else Spacer(Modifier.height(18.dp))
            TheySee(name)
            m.problem?.let { Trouble(it, own, Modifier.padding(top = 14.dp), m.then) }
        }
    }
    if (declining) SaySheet(Ph.Buildings, "Decline $name’s invitation?", "Whoever invited you sees that you said no. They can invite you again.", "Decline", { declining = false; m.decline(::leave) }, "Cancel", { declining = false })
}

// ---------- the first moment in one ----------

/**
 * "You're in Acme", once on this phone: as they joined, and for who was let in lately and opens it here for the first time.
 * With the silicons that are for them; while there are none the first page says so by itself. [joined]: they came right from joining.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun InNote(joined: Boolean, nav: Nav) {
    val seat = Beetle.seat
    val me = seat.repo.me.collectAsState().value ?: return
    val org = me.org ?: return
    var some by remember { mutableStateOf<List<SiliconSpec>>(emptyList()) }
    LaunchedEffect(org.orgId, joined) {
        if (seat.prefs.orgGreeted) return@LaunchedEffect
        if (!joined) {
            val got = try { seat.api.get("/api/org").jsonObject.obj("me") } catch (e: ApiError) { return@LaunchedEffect }
            val since = instant(got?.str("joined_at"))
            if (me.org.role == "owner" || since == null || Duration.between(since, Instant.now()) > Duration.ofDays(3)) { seat.prefs.orgGreeted = true; return@LaunchedEffect }
        }
        seat.repo.loadSilicons()
        if (seat.prefs.orgGreeted) return@LaunchedEffect
        seat.prefs.orgGreeted = true
        some = seat.repo.silicons.value.filter { it.org?.orgId == org.orgId && it.stage == "deployed" }.take(8)
    }
    if (some.isEmpty()) return
    Sheet({ some = emptyList() }) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 24.dp, vertical = 8.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Text("You’re in ${org.title}", style = Type.heading, textAlign = TextAlign.Center)
            Text("These silicons are for you.", style = Type.body.copy(color = Ui.secondary), modifier = Modifier.padding(top = 6.dp, bottom = 16.dp))
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                some.forEach { s ->
                    Column(Modifier.width(88.dp).clip(Shapes.container).clickable { some = emptyList(); nav.openChat("s:${s.handle}") }.padding(8.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                        Avatar(s.who, size = 56.dp)
                        Text(s.name, style = Type.small.copy(color = Ui.ink), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 6.dp))
                    }
                }
            }
            Button("OK", { some = emptyList() }, Modifier.fillMaxWidth().padding(top = 18.dp), big = true)
        }
    }
}
