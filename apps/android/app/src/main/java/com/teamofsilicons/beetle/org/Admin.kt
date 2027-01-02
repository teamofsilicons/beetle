package com.teamofsilicons.beetle.org

import android.content.Context
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Checkbox
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.clickable
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.ui.OrgFace
import com.teamofsilicons.beetle.data.decode
import com.teamofsilicons.beetle.data.json
import com.teamofsilicons.beetle.data.str
import com.teamofsilicons.beetle.net.Api
import com.teamofsilicons.beetle.net.ApiError
import com.teamofsilicons.beetle.settings.SettingsPart
import com.teamofsilicons.beetle.ui.Avatar
import com.teamofsilicons.beetle.ui.Button
import com.teamofsilicons.beetle.ui.Card
import com.teamofsilicons.beetle.ui.IconButton
import com.teamofsilicons.beetle.ui.Input
import com.teamofsilicons.beetle.ui.Labeled
import com.teamofsilicons.beetle.ui.ListRow
import com.teamofsilicons.beetle.ui.Look
import com.teamofsilicons.beetle.ui.MoreItem
import com.teamofsilicons.beetle.ui.MoreMenu
import com.teamofsilicons.beetle.ui.Nav
import com.teamofsilicons.beetle.ui.OrgFace
import com.teamofsilicons.beetle.ui.Ph
import com.teamofsilicons.beetle.ui.Screen
import com.teamofsilicons.beetle.ui.Shapes
import com.teamofsilicons.beetle.ui.Sheet
import com.teamofsilicons.beetle.ui.Told
import com.teamofsilicons.beetle.ui.Type
import com.teamofsilicons.beetle.ui.Ui
import com.teamofsilicons.beetle.ui.bare
import com.teamofsilicons.beetle.ui.copyWords
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

// What an organization is run with, in Settings: its profile, invitations and links, guests, who is signed in, its owners, and
// the way out (web/org-admin.js). Its people are in People.kt, its teams in TeamsPages.kt.

private fun on(iso: String?, how: String): String = instant(iso)?.atZone(ZoneId.systemDefault())?.format(DateTimeFormatter.ofPattern(how, Locale.getDefault())).orEmpty()
private fun short(iso: String?) = on(iso, "d MMM")
private fun weekday(iso: String?) = on(iso, "EEEE, d MMMM")

// ---------- profile ----------

@Composable
fun ProfilePart() {
    val me = Beetle.repo.me.collectAsState().value ?: return
    val book = Orgs.book
    val context = LocalContext.current
    val focus = LocalFocusManager.current
    Live(book.inside) {
        val inside = book.inside.value!!
        val o = inside.org
        val may = me.can.settings
        suspend fun save(body: JsonObject) { book.inside.set(Beetle.api.patch("/api/org", body).decode<OrgInside>()); Told.say("Saved.") }
        var name by remember(o.name) { mutableStateOf(o.name) }
        var saving by remember { mutableStateOf(false) }
        // Saved when the field is left, or with Done.
        fun keep() {
            val next = name.trim()
            if (next.isEmpty()) { name = o.name; return }
            if (next == o.name || saving) return
            saving = true
            doing({ saving = false }) { try { save(json("name" to next)) } catch (e: ApiError) { name = o.name; throw e } }
        }
        Column(Modifier.fillMaxWidth().padding(top = 22.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            val face = orgWho(o.orgId, o.name, o.logo)
            if (may && !LocalAway.current) LogoPick(face, Beetle.seat) { save(json("logo_id" to it.id)) } else OrgFace(face, size = 72.dp)
            if (may && o.logo != null) Act("Take the photo away", look = Look.Ghost) { save(json("logo_id" to JsonNull)) }
            if (!may) Text(o.name.ifBlank { o.orgId }, style = Type.heading, modifier = Modifier.padding(top = 12.dp).semantics { heading() })
        }
        if (may) {
            var had by remember { mutableStateOf(false) }
            Column(Modifier.onFocusChanged { if (had && !it.hasFocus) keep(); had = it.hasFocus }) {
                Labeled("Name") { Input(name, { name = it.take(100) }, o.orgId, label = "Name", keyboard = KeyboardOptions(capitalization = KeyboardCapitalization.Words, imeAction = ImeAction.Done), actions = KeyboardActions { focus.clearFocus() }) }
            }
        }
        Spacer(Modifier.height(22.dp))
        Card {
            ListRow("Organization id", detail = "${o.orgId}. It can’t be changed.", divider = o.madeAt != null, trailing = { IconButton(Ph.Copy, { copyWords(context, o.orgId, "Copied") }, tint = Ui.textMuted, label = "Copy the id") })
            if (o.madeAt != null) ListRow("Made on", divider = false, trailing = { Text(day(instant(o.madeAt)), style = Type.small) })
        }
        if (!may) Hint("Owners and admins can change the name and the photo.")
        Spacer(Modifier.height(24.dp))
    }
}

// ---------- invitations and links ----------

private val ENDED = mapOf("off" to "Switched off", "ended" to "Ended", "used_up" to "Used by as many as it was for", "maker" to "Off: who made it can’t invite any more")
private val SAID = mapOf("expired" to "It ended.", "declined" to "They said no.")

@Composable
fun InvitesPart(nav: Nav) {
    val me = Beetle.repo.me.collectAsState().value ?: return
    val org = me.org ?: return
    val can = me.can
    val book = Orgs.book
    val page = book.invites
    val context = LocalContext.current
    var inviting by remember { mutableStateOf(false) }
    var overToo by rememberSaveable { mutableStateOf(false) }
    var showing by remember { mutableStateOf<OrgLink?>(null) }
    var editing by remember { mutableStateOf<OrgLink?>(null) }
    var renewing by remember { mutableStateOf<OrgLink?>(null) }
    Live(page, book.teams) {
        val all = page.value!!
        val teams = book.teams.value!!.teams.filter { !it.adminTeam && (can.members == "all" || it.id in can.teamAdmin) }
        suspend fun link(l: OrgLink, body: JsonObject): OrgLink = Beetle.api.patch("/api/org/links/${Api.enc(l.id)}", body).decode<OrgLink>()
        fun gives(l: OrgLink) = if (l.teams.isEmpty()) org.title else "${org.title}, ${listed(l.teams.map { it.name })}"

        Button("Invite people", { inviting = true }, Modifier.fillMaxWidth().padding(top = 16.dp), icon = Ph.UserPlus, big = true)

        if (all.asked.isNotEmpty()) {
            Heading("Waiting to be let in")
            Card {
                all.asked.forEach { a ->
                    fun answer(yes: Boolean): suspend () -> Unit = {
                        val got = Beetle.api.post("/api/org/asked/${Api.enc(a.id)}", json("answer" to if (yes) "yes" else "no")).jsonObject
                        val joined = got["joined"]?.jsonPrimitive?.booleanOrNull == true
                        Told.say(if (!yes) "${a.who.title} wasn’t let in." else if (joined) "${a.who.title} is in ${org.title}." else "${a.who.title} isn’t signed in right now. An invitation waits for them.")
                        page.read()
                    }
                    FaceRow({ Avatar(a.who.who, size = 38.dp) }, a.who.title, listOfNotNull("wants to be ${a.handle}.${org.orgId}", a.teams.takeIf { it.isNotEmpty() }?.let { listed(it) }, a.note.takeIf { it.isNotBlank() }?.let { "“$it”" }).joinToString(" · "), divider = false)
                    androidx.compose.foundation.layout.FlowRow(Modifier.fillMaxWidth().padding(start = 64.dp, end = 14.dp, bottom = 14.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Act("Say no", (if (androidx.compose.ui.platform.LocalDensity.current.fontScale > 1.3f) Modifier.fillMaxWidth() else Modifier.weight(1f)).semantics { contentDescription = "Say no to ${a.who.title}" }, run = answer(false))
                        Act("Let in", (if (androidx.compose.ui.platform.LocalDensity.current.fontScale > 1.3f) Modifier.fillMaxWidth() else Modifier.weight(1f)).semantics { contentDescription = "Let in ${a.who.title}" }, look = Look.Primary, run = answer(true))
                    }
                }
            }
        }

        Heading("Invitations")
        val shown = all.invites.filter { it.status != "cancelled" && it.status != "accepted" }
        if (shown.isEmpty()) Hint("Nobody is invited right now.", first = true)
        else Card {
            shown.forEach { i ->
                val waits = i.status == "pending"
                suspend fun resend() { Beetle.api.post("/api/org/invites/${Api.enc(i.id)}/again", json()); Told.say("Sent to ${i.to} again."); page.read() }
                ListRow(
                    i.to, divider = i != shown.last(),
                    detail = listOfNotNull("${i.handle}.${org.orgId}", i.teams.takeIf { it.isNotEmpty() }?.let { listed(it) }, if (i.admin) "as an admin" else null, SAID[i.status] ?: i.by.name.takeIf { it.isNotBlank() }?.let { "by $it" }, if (waits && i.endsAt != null) "until ${short(i.endsAt)}" else null).joinToString(" · "),
                    trailing = {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            if (!waits) Act("Send again") { resend() }
                            MoreMenu("More about the invitation for ${i.to}") { close ->
                                if (waits) { MoreItem("Copy link") { close(); copyWords(context, i.url, "Link copied") }; MoreItem("Send again") { close(); doing { resend() } } }
                                if (!LocalAway.current) MoreItem(if (waits) "Take back" else "Take off the list", danger = waits) { close(); doing { Beetle.api.delete("/api/org/invites/${Api.enc(i.id)}"); Told.say("The invitation for ${i.to} is taken back."); page.read() } }
                            }
                        }
                    },
                )
            }
        }

        Heading("Links")
        val live = all.links.filter { it.state == "on" || it.state == "by_hand" }
        val over = all.links - live.toSet()
        @Composable
        fun LinkRow(l: OrgLink, last: Boolean) {
            val works = l in live
            val may = l.by.uuid == me.account?.uuid || can.settings
            val by = l.by.name.takeIf { it.isNotBlank() }?.let { "by $it" }
            ListRow(gives(l), detail = listOfNotNull(if (works) l.words(gives = false) else ENDED[l.why] ?: "Over", by).joinToString(" · "), icon = Ph.LinkSimple, divider = !last, trailing = {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    if (works) Button("Copy", { copyWords(context, l.url, "Link copied") }, Modifier.semantics { contentDescription = "Copy the link to ${gives(l)}" }, look = Look.Secondary)
                    else if (may) Button("Renew", { renewing = l }, look = Look.Secondary, enabled = !LocalAway.current)
                    if (works) MoreMenu("More about the link to ${gives(l)}") { close ->
                        MoreItem("Show with QR code") { close(); showing = l }
                        if (may && !LocalAway.current) {
                            MoreItem("Change") { close(); editing = l }
                            MoreItem("Renew") { close(); renewing = l }
                            MoreItem("Switch off", danger = true) { close(); doing { link(l, json("off" to true)); Told.say("The link is off."); page.read() } }
                        }
                    }
                }
            })
        }
        if (live.isEmpty()) Hint("No link lets anybody in right now.", first = true) else Card { live.forEach { LinkRow(it, it == live.last()) } }
        live.filter { it.state == "by_hand" }.forEach { Hint("${it.by.name.ifBlank { "Who made it" }} is signed out. People who open the link to ${gives(it)} have to be let in by hand.") }
        if (over.isNotEmpty()) {
            Button("${plural(over.size, "link")} that ${if (over.size == 1) "doesn’t" else "don’t"} work any more", { overToo = !overToo }, Modifier.padding(top = 8.dp), look = Look.Ghost, icon = if (overToo) Ph.CaretDown else Ph.CaretRight)
            if (overToo) Card { over.forEach { LinkRow(it, it == over.last()) } }
        }
        Spacer(Modifier.height(24.dp))

        showing?.let { l -> Sheet({ showing = null }, title = "The link to ${org.title}") { Column(Modifier.padding(horizontal = 20.dp)) { LinkMade(l.url, l.words(), org.title) } } }
        editing?.let { l ->
            val choices = remember(l.id) { LinkChoices(l) }
            val needsTeam = can.members != "all"
            Sheet({ editing = null }, title = "Change the link", about = l.id) {
                Column(Modifier.padding(horizontal = 20.dp)) {
                    LinkForm(choices, teams, needsTeam, org.title)
                    Row(Modifier.fillMaxWidth().padding(top = 16.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        Button("Cancel", { editing = null }, Modifier.weight(1f), look = Look.Secondary, big = true)
                        Act("Save", Modifier.weight(1f), look = Look.Primary, big = true, enabled = choices.ok(needsTeam)) { link(l, choices.body()); editing = null; Told.say("Saved."); page.read() }
                    }
                }
            }
        }
        renewing?.let { l ->
            var busy by remember { mutableStateOf(false) }
            Confirm("Renew the link?", "It gets a new address, and ends 7 days from now. The address it has now stops working.", "Renew", { renewing = null }, busy = busy) {
                busy = true
                doing({ busy = false }) { val got = link(l, json("renew" to true)); renewing = null; showing = got; page.read() }
            }
        }
    }
    if (inviting) InviteTo(nav) { inviting = false }
}

// ---------- guests ----------

private val MAY = listOf("admins" to "Owners and admins", "managers" to "Whoever looks after the silicon", "everyone" to "Everyone who can use it")

@Composable
fun GuestsPart() {
    val org = Beetle.repo.me.collectAsState().value?.org ?: return
    val book = Orgs.book
    var out by remember { mutableStateOf<Guest?>(null) }
    Live(book.guests, book.inside) {
        val inside = book.inside.value!!
        Spacer(Modifier.height(16.dp))
        Card {
            Column(Modifier.fillMaxWidth().padding(14.dp)) {
                Text("Who can let guests in", style = Type.body)
                Text("A guest talks to one silicon from their own account. They aren’t in ${org.title}, and see only its name and that silicon.", style = Type.small, modifier = Modifier.padding(bottom = 10.dp))
                PickOne("Who can let guests in", MAY, inside.settings?.guests ?: "admins") { to ->
                    book.inside.set(inside.copy(settings = (inside.settings ?: OrgSettings()).copy(guests = to)))
                    doing { try { Beetle.api.patch("/api/org/settings", json("guests" to to)); Told.say("Saved.") } catch (e: Exception) { book.inside.set(inside); throw e } }
                }
            }
        }
        val by = book.guests.value!!.guests.groupBy { it.silicon?.handle.orEmpty() }
        if (by.isEmpty()) { Heading("Guests"); Hint("Nobody from outside ${org.title} talks to its silicons. You let somebody in from the silicon itself, under “Who can use it”.", first = true) }
        by.values.forEach { some ->
            Heading(some[0].silicon?.name.orEmpty())
            Card { some.forEach { g -> GuestRow(g, g != some.last()) { out = g } } }
        }
        Spacer(Modifier.height(24.dp))
    }
    out?.let { g -> TakeGuestOut(g.silicon?.handle.orEmpty(), g.silicon?.name.orEmpty(), g, { out = null }) { book.guests.read() } }
}

// ---------- security ----------

@Composable
fun SecurityPart(nav: Nav) {
    val me = Beetle.repo.me.collectAsState().value ?: return
    val org = me.org ?: return
    val page = Orgs.book.signIns
    var out by remember { mutableStateOf<Signed?>(null) }
    var everyone by remember { mutableStateOf(false) }
    Live(page) {
        val people = page.value!!.people
        Hint("Where people are signed in to Beetle as somebody from ${org.title}.")
        people.forEach { p ->
            // (With large text the button goes under the name instead of squeezing it.)
            FlowRow(Modifier.fillMaxWidth().padding(top = 14.dp, bottom = 4.dp), horizontalArrangement = Arrangement.SpaceBetween, itemVerticalAlignment = Alignment.CenterVertically) {
                Row(Modifier.clip(Shapes.control).clickable(onClickLabel = "Open ${p.name}’s page", role = Role.Button) { nav.go(Screen.OrgMember(p.uuid)) }.padding(vertical = 6.dp, horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                    Avatar(p.who, size = 28.dp)
                    Text(p.name, style = Type.label, modifier = Modifier.padding(start = 10.dp))
                    if (p.role != "member") Text(roleName(p.role), style = Type.small, modifier = Modifier.padding(start = 8.dp))
                }
                if (p.maySignOut && p.items.size > 1 && p.uuid != me.account?.uuid) Button("Sign out everywhere", { out = p }, Modifier.semantics { contentDescription = "Sign ${p.name} out everywhere" }, look = Look.Ghost, enabled = !LocalAway.current)
            }
            Card { p.items.forEach { SignInRow(it, p.uuid, p.name, p.maySignOut, it != p.items.last()) { page.read() } } }
        }
        if (me.can.owners && people.size > 1) { Spacer(Modifier.height(22.dp)); Card { ListRow("Sign everyone out…", icon = Ph.SignOut, danger = true, divider = false) { everyone = true } } }
        Hint("Which apps people may use is set at Silicon Organizations.")
        val context = androidx.compose.ui.platform.LocalContext.current
        val apps = Orgs.book.inside
        LaunchedEffect(Unit) { if (apps.value == null) apps.read() }
        apps.value?.appsUrl?.let { url -> Button("Open", { com.teamofsilicons.beetle.trust.openIt(context, url) }, look = Look.Secondary, icon = Ph.ArrowSquareOut) }
        if (me.org.role == "owner") com.teamofsilicons.beetle.count.OrgCounting()
        Spacer(Modifier.height(24.dp))
    }
    out?.let { p -> SignOutEverywhere(p.uuid, p.name, { out = null }) { page.read() } }
    if (everyone) {
        var busy by remember { mutableStateOf(false) }
        Confirm("Sign everyone out of ${org.title}?", "Everybody but you has to sign in again. What they wrote but didn’t send may be lost.", "Sign everyone out", { everyone = false }, danger = true, busy = busy) {
            busy = true
            doing({ busy = false }) { Beetle.api.delete("/api/org/sign-ins"); everyone = false; Told.say("Everybody else is signed out."); page.read() }
        }
    }
}

// ---------- ownership ----------

/** Something that waits for an answer, with the two ways to give it. */
@Composable
private fun Asked(title: String, text: String, more: String? = null, buttons: (@Composable () -> Unit)? = null) = Card(Modifier.padding(top = 16.dp)) {
    Column(Modifier.fillMaxWidth().padding(16.dp)) {
        Text(title, style = Type.label, modifier = Modifier.semantics { heading() })
        Text(text, style = Type.body.copy(color = Ui.secondary), modifier = Modifier.padding(top = 4.dp))
        if (more != null) Text(more, style = Type.small, modifier = Modifier.padding(top = 4.dp))
        if (buttons != null) FlowRow(Modifier.fillMaxWidth().padding(top = 14.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) { buttons() }
    }
}

@Composable
fun OwnersPart(nav: Nav) {
    val me = Beetle.repo.me.collectAsState().value ?: return
    val org = me.org ?: return
    val can = me.can
    val my = me.account?.uuid
    val book = Orgs.book
    val page = book.owners
    var offering by remember { mutableStateOf(false) }
    var down by remember { mutableStateOf(false) }
    var about by remember { mutableStateOf<Member?>(null) }
    Live(page, if (can.owners) book.members else null) {
        val (owners, offers, votes) = page.value!!
        suspend fun took(said: String?, vararg body: Pair<String, Any?>): Owners { val got = Beetle.api.post("/api/org/owners", json(*body)).decode<Owners>(); page.set(got); if (said != null) Told.say(said); return got }
        val mine = offers.filter { it.mine }
        mine.forEach { o ->
            Asked("${o.by.title} offers you ownership of ${org.title}", "An owner can do everything in ${org.title}, and can’t be taken out without a vote of the owners.") {
                Act("Decline") { took("You said no.", "do" to "decline", "id" to o.id); if (!can.owners) nav.leave(SettingsPart.OrgOwners.screen) }
                Act("Become an owner", look = Look.Primary) { took("You’re an owner of ${org.title} now.", "do" to "accept", "id" to o.id); Beetle.repo.load() }
            }
        }
        votes.forEach { v ->
            val mineToo = v.about.uuid == my
            val said = when (my) { in v.yes -> "yes"; in v.no -> "no"; else -> null }
            Asked(
                if (mineToo) "A vote about your ownership" else "A vote about ${v.about.title}",
                if (mineToo) "${v.by.title} asked the owners to end your ownership of ${org.title}. They vote until ${weekday(v.endsAt)}. Until then nothing changes."
                else "${if (v.mine) "You" else v.by.title} asked to remove ${v.about.title} as an owner${if (v.alsoRemove) ", and from ${org.title}" else ""}. ${v.yes.size} of ${v.of} said yes, ${v.needed} have to. It ends on ${weekday(v.endsAt)}.",
                if (said != null && !v.mine) "You said $said." else null,
                if (!v.mine && (mineToo || said != null)) null else ({
                    if (!mineToo && said == null) {
                        Act("No") { took("You said no.", "do" to "no", "id" to v.id) }
                        Act("Yes, remove") { took("You said yes.", "do" to "yes", "id" to v.id) }
                    }
                    if (v.mine) Act("Stop the vote") { took("The vote is over. Nothing changed.", "do" to "cancel", "id" to v.id) }
                }),
            )
        }
        if (!can.owners) { if (mine.isEmpty()) Hint("Nothing waits for you here any more.") }
        else {
            Heading(plural(owners.size, "owner")) { Button("Offer ownership", { offering = true }, look = Look.Ghost, icon = Ph.Plus, enabled = !LocalAway.current) }
            Card {
                owners.forEach { o ->
                    FaceRow({ Avatar(o.who, size = 38.dp) }, if (o.uuid == my) "${o.title} (you)" else o.title, bare(o.id), divider = o != owners.last()) {
                        if (o.uuid == my) { if (owners.size > 1) Button("Step down", { down = true }, look = Look.Secondary, enabled = !LocalAway.current) }
                        else if (votes.any { it.about.uuid == o.uuid }) Text("A vote is on", style = Type.small)
                        else Button("Ask to remove", { about = o }, Modifier.semantics { contentDescription = "Ask to remove ${o.title}" }, look = Look.Secondary, enabled = !LocalAway.current)
                    }
                }
            }
            val theirs = offers - mine.toSet()
            if (theirs.isNotEmpty()) {
                Heading("Offered")
                Card { theirs.forEach { o -> FaceRow({ Avatar(o.to.who, size = 38.dp) }, o.to.title, "${o.by.title} asked ${short(o.at)}. Nothing changes until they say yes.", divider = o != theirs.last()) } }
            }
            Hint(if (owners.size == 1) "${org.title} always needs an owner. With a second one, nobody is stuck when you’re away." else "An owner is taken out only by a vote: three out of four of the others have to say yes.")
        }
        Spacer(Modifier.height(24.dp))

        if (offering) {
            val people = book.members.value?.members.orEmpty().filter { m -> m.role != "owner" && offers.none { it.to.uuid == m.uuid } }
            PickWho("Who else should own ${org.title}?", Chosen(), emptyList(), people, { offering = false }, text = "They can do everything you can, and can’t be taken out without a vote. Nothing changes until they say yes in Beetle.", done = "Offer ownership", min = 1, one = true) { got ->
                offering = false
                people.firstOrNull { it.uuid == got.people.firstOrNull() }?.let { p -> doing { took("${p.title} was asked.", "do" to "offer", "person" to p.uuid) } }
            }
        }
        if (down) {
            var busy by remember { mutableStateOf(false) }
            Confirm("Step down as an owner of ${org.title}?", "You stay in it. Only another owner can make you an owner again.", "Step down", { down = false }, danger = true, busy = busy) {
                busy = true
                doing({ busy = false }) { Beetle.api.post("/api/org/owners", json("do" to "step_down")); down = false; nav.leave(SettingsPart.OrgOwners.screen); Told.say("You’re not an owner of ${org.title} any more."); Beetle.repo.load(); Orgs.changed("owners") }
            }
        }
        about?.let { o -> VoteSheet(o, org.title, owners.count { it.uuid != my }, { about = null }) { also ->
            val got = took(null, "do" to "vote", "person" to o.uuid, "also_remove" to also)
            Told.say(if (got.votes.any { it.about.uuid == o.uuid }) "The owners were asked." else "${o.title} isn’t an owner any more.")
        } }
    }
}

@Composable
private fun VoteSheet(o: Member, org: String, others: Int, onDone: () -> Unit, run: suspend (Boolean) -> Unit) {
    var also by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    // With two owners there is nobody else to ask: the one yes is enough.
    val alone = others == 1
    val until = weekday(Instant.now().plusSeconds(7 * 86_400L).toString())
    Confirm(
        if (alone) "Remove ${o.title} as an owner?" else "Ask the owners to remove ${o.title} as an owner?",
        if (alone) "You’re the only other owner, so your yes is enough. ${o.title} stops being an owner at once." else "They vote until $until, and ${(others * 3 + 3) / 4} of $others have to say yes, you among them. Nothing changes before that.",
        if (alone) "Remove" else "Ask them", onDone, danger = true, busy = busy,
        more = {
            Row(Modifier.fillMaxWidth().padding(top = 8.dp).clip(Shapes.control).toggleable(also, role = Role.Checkbox) { also = it }.padding(vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                Checkbox(also, null)
                Text("Remove ${o.title} from $org as well", style = Type.body, modifier = Modifier.padding(start = 10.dp))
            }
        },
    ) { busy = true; doing({ busy = false }) { run(also); onDone() } }
}

// ---------- leaving ----------

/** Whether what was typed is theirs: with the organization or without, with or without the "c:". */
fun typedMine(typed: String, mine: String): Boolean = typed.trim().lowercase().removePrefix("c:").let { it == mine || it == mine.substringBefore('.') }

@Composable
fun LeavePart(nav: Nav) {
    val me = Beetle.repo.me.collectAsState().value ?: return
    val org = me.org ?: return
    val book = Orgs.book
    val mine = bare(me.account?.id.orEmpty())
    var typed by remember { mutableStateOf("") }
    Live(book.inside, if (me.can.owners) book.owners else null) {
        Spacer(Modifier.height(22.dp))
        if (me.can.owners && book.owners.value?.owners?.size == 1) {
            Text("${org.title} needs an owner", style = Type.heading, modifier = Modifier.semantics { heading() })
            Text("Hand it on first, then you can leave.", style = Type.body.copy(color = Ui.secondary), modifier = Modifier.padding(top = 6.dp, bottom = 16.dp))
            Button("Offer ownership", { nav.go(SettingsPart.OrgOwners.screen) }, big = true)
            return@Live
        }
        Text("Leave ${org.title}?", style = Type.heading, modifier = Modifier.semantics { heading() })
        Text("You lose ${org.title}’s chats and silicons, and the silicons you made stay with ${org.title}. $mine can’t come back: if you join again, you get a new id. Your individual account stays as it is.", style = Type.body.copy(color = Ui.secondary), modifier = Modifier.padding(top = 6.dp))
        Labeled("Type $mine to leave") { Input(typed, { typed = it }, mine, label = "Type $mine to leave", keyboard = KeyboardOptions(capitalization = KeyboardCapitalization.None, autoCorrectEnabled = false, keyboardType = KeyboardType.Ascii, imeAction = ImeAction.Done)) }
        Row(Modifier.fillMaxWidth().padding(top = 20.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Button("Stay", { nav.back() }, Modifier.weight(1f), look = Look.Secondary, big = true)
            val seat = Beetle.seat
            // Said, and shown, where every account that ends is (GoneSheet).
            Act("Leave", Modifier.weight(1f).semantics { contentDescription = "Leave ${org.title}" }, look = Look.Danger, big = true, enabled = typedMine(typed, mine)) { Beetle.api.post("/api/org/leave", json("handle" to typed.trim())); Beetle.accounts.ended(seat, "left") }
        }
    }
}
