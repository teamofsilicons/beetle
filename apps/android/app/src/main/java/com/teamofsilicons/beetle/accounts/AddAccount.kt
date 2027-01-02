package com.teamofsilicons.beetle.accounts

import com.teamofsilicons.beetle.ui.LocalGround
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.verticalScroll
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.ImeAction
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.net.ApiError
import com.teamofsilicons.beetle.org.InvitesCard
import com.teamofsilicons.beetle.org.linkIn
import com.teamofsilicons.beetle.org.openLink
import com.teamofsilicons.beetle.org.roleName
import com.teamofsilicons.beetle.ui.AccountFace
import com.teamofsilicons.beetle.ui.Button
import com.teamofsilicons.beetle.ui.Card
import com.teamofsilicons.beetle.ui.Input
import com.teamofsilicons.beetle.ui.ListRow
import com.teamofsilicons.beetle.ui.Nav
import com.teamofsilicons.beetle.ui.OrgFace
import com.teamofsilicons.beetle.ui.Ph
import com.teamofsilicons.beetle.ui.Screen
import com.teamofsilicons.beetle.ui.SectionLabel
import com.teamofsilicons.beetle.ui.Shapes
import com.teamofsilicons.beetle.ui.SignInFlow
import com.teamofsilicons.beetle.ui.Told
import com.teamofsilicons.beetle.ui.TopBar
import com.teamofsilicons.beetle.ui.Type
import com.teamofsilicons.beetle.ui.Ui
import com.teamofsilicons.beetle.ui.bare
import kotlinx.coroutines.launch

/** Signing in at Silicon Accounts asks which account, and can't be told: so Beetle says it first. */
class Wanted(val id: String, val title: String)

@Composable
fun WantedSheet(w: Wanted, onDone: () -> Unit) {
    val context = LocalContext.current
    SaySheet(Ph.SignIn, w.title, "Choose ${bare(w.id)} on the next page.", "Continue", { onDone(); SignInFlow.start(context, w.id) }, "Cancel", onDone)
}

/** Another account on this phone: an organization they are in, or any Silicon Account (docs/organizations.md, 4.9). */
@Composable
fun AddAccountScreen(nav: Nav) {
    val here = Beetle.accounts
    val said by here.device.collectAsState()
    val all by here.all.collectAsState()
    val context = LocalContext.current
    var want by remember { mutableStateOf<Wanted?>(null) }
    var alone by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { here.read() }
    Column(Modifier.fillMaxSize().background(LocalGround.current)) {
        TopBar("Add an account", onBack = { nav.back() })
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp).padding(bottom = 24.dp + WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding())) {
            if (here.full) { Note(SignInFlow.FULL, Modifier.padding(top = 16.dp)); return@Column }
            val invites = said?.invites.orEmpty()
            if (invites.isNotEmpty()) { SectionLabel("Invitations"); InvitesCard(invites, nav) }
            val orgs = said?.orgs.orEmpty()
            if (orgs.isNotEmpty()) {
                SectionLabel("Your organizations")
                Card {
                    orgs.forEach { o ->
                        ListRow(
                            o.who.name, detail = listOf(bare(o.account.id), roleName(o.role)).filter { it.isNotBlank() }.joinToString(" · "),
                            leading = { OrgFace(o.who, size = 34.dp) }, chevron = true, divider = o != orgs.last(),
                        ) { want = Wanted(o.account.id, "Open ${o.who.name}") }
                    }
                }
            }
            if (said?.away == true) Text("Silicon Organizations isn’t answering, so organizations you aren’t signed in to may be missing here.", style = Type.small, modifier = Modifier.padding(top = 10.dp, start = 4.dp, end = 4.dp))
            if (orgs.isNotEmpty() || invites.isNotEmpty()) SectionLabel("Or") else Spacer(Modifier.padding(top = 16.dp))
            Card {
                ListRow("Make a new organization", detail = "One Home and silicons shared with your team.", icon = Ph.Buildings, chevron = true) { nav.go(Screen.MakeOrg) }
                LinkRow(nav)
                if (all.none { it.chosen && it.place == null }) {
                    // A sign-in of their own that only served to open an organization so far.
                    val quiet = here.individual?.takeIf { !it.chosen }
                    ListRow("Your individual account", detail = "A Home and silicons of your own${quiet?.let { ", as ${bare(it.id)}" }.orEmpty()}.", icon = Ph.User, chevron = true) {
                        if (quiet == null) alone = true
                        else quiet.scope.launch { try { quiet.repo.start("individual"); nav.begun(); Beetle.front.show(quiet) } catch (e: ApiError) { Told.say(e.saying) } }
                    }
                }
                ListRow("Another Silicon Account", detail = "Sign in with one you have, or make a new one.", icon = Ph.UserPlus, chevron = true, divider = false) { SignInFlow.start(context) }
            }
        }
    }
    want?.let { WantedSheet(it) { want = null } }
    if (alone) SaySheet(Ph.User, "Your individual account", "On the next page, choose the account that is only yours. It has no organization after its name.", "Continue", { alone = false; SignInFlow.start(context) }, "Cancel", { alone = false })
}

/** A link somebody sent, pasted here: it opens as if it had been pressed. */
@Composable
private fun LinkRow(nav: Nav) {
    val context = LocalContext.current
    var open by remember { mutableStateOf(false) }
    var text by remember { mutableStateOf("") }
    var wrong by remember { mutableStateOf(false) }
    fun go() {
        val to = linkIn(text)
        wrong = to == null
        if (to != null) openLink(to, nav, context)
    }
    ListRow("Join with a link", detail = "From an organization, or to one silicon.", icon = Ph.LinkSimple, chevron = !open) { open = !open }
    if (open) Column(Modifier.padding(start = 14.dp, end = 14.dp, top = 4.dp, bottom = 14.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.weight(1f)) { Input(text, { v -> text = v; wrong = false; if (v.length > 20 && linkIn(v) != null) go() }, "Paste the link", label = "The link you were sent", keyboard = KeyboardOptions(autoCorrectEnabled = false, keyboardType = KeyboardType.Uri, imeAction = ImeAction.Go), actions = KeyboardActions(onGo = { go() })) }
            Spacer(Modifier.width(8.dp))
            Button("Open", ::go, enabled = text.isNotBlank())
        }
        if (wrong) Text("That isn’t an invitation to Beetle.", style = Type.small.copy(color = Ui.danger), modifier = Modifier.padding(top = 8.dp, start = 2.dp))
    }
}

/** A line to be read, in a frame of its own. */
@Composable
fun Note(text: String, modifier: Modifier = Modifier) =
    Text(text, style = Type.body.copy(color = Ui.secondary), modifier = modifier.fillMaxWidth().clip(Shapes.container).background(Ui.background).border(1.dp, Ui.border, Shapes.container).padding(14.dp))

/** The accounts side by side, the one in use marked: for what can be done in any of them. */
@Composable
fun AccountPick(all: List<Seat>, now: Seat, onPick: (Seat) -> Unit) {
    Row(Modifier.fillMaxWidth().selectableGroup().horizontalScroll(rememberScrollState()).padding(horizontal = 14.dp, vertical = 6.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        all.sortedByDescending { it === now }.forEach { s ->
            val on = s === now
            Row(
                Modifier.clip(Shapes.container).background(if (on) Ui.accentSubtle else Ui.muted).selectable(on, role = Role.Tab) { if (!on) onPick(s) }.heightIn(min = 44.dp).padding(start = 8.dp, end = 12.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                AccountFace(s.who, s.org, size = 26.dp)
                Spacer(Modifier.width(9.dp))
                Text(s.place ?: "Individual", style = Type.label.copy(color = if (on) Ui.accentStrong else Ui.ink), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.widthIn(max = 160.dp))
            }
        }
    }
}
