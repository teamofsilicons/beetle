package com.teamofsilicons.beetle.org

import com.teamofsilicons.beetle.ui.LocalGround
import android.content.Intent
import android.net.Uri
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
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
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
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.data.Lookup
import com.teamofsilicons.beetle.data.PeopleFound
import com.teamofsilicons.beetle.data.SiliconSpec
import com.teamofsilicons.beetle.data.Who
import com.teamofsilicons.beetle.data.decode
import com.teamofsilicons.beetle.data.json
import com.teamofsilicons.beetle.home.PageBody
import com.teamofsilicons.beetle.net.Api
import com.teamofsilicons.beetle.net.ApiError
import com.teamofsilicons.beetle.ui.Avatar
import com.teamofsilicons.beetle.ui.Button
import com.teamofsilicons.beetle.ui.Card
import com.teamofsilicons.beetle.ui.Field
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
import com.teamofsilicons.beetle.ui.TopBar
import com.teamofsilicons.beetle.ui.Type
import com.teamofsilicons.beetle.ui.Ui
import com.teamofsilicons.beetle.ui.bare
import com.teamofsilicons.beetle.ui.copyWords
import com.teamofsilicons.beetle.ui.rememberSilicon
import com.teamofsilicons.beetle.ui.writeTo
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject
import java.time.Duration
import java.time.Instant

// Letting somebody in, in an organization (docs/organizations.md, 4.11; web/org-share.js). First whether it is for all of it or
// for one silicon; who may do only one of the two isn't asked. Then, for one silicon, its guests: who waits to be let in, a name
// or an email, its link, and who is in. For all of it the form is Invite.kt's.

/** Who talks to one silicon from outside, and how others can come. [already] to [mailto] are about the one that was just invited. */
@Serializable
data class Shared(
    val link: String? = null, val guests: List<Guest> = emptyList(), val invites: List<ShareRow> = emptyList(), val asked: List<AskedHere> = emptyList(),
    val already: Boolean = false, val messaged: Boolean = false, val sent: Boolean = false, val mailto: String? = null,
) {
    val byLink: ShareRow? get() = invites.firstOrNull { it.kind == "link" }
}

/** A link to one silicon, or an email that asked somebody in. */
@Serializable
data class ShareRow(
    val id: String = "", val kind: String = "", val to: String? = null, val url: String = "", val max: Int? = null, val used: Int = 0,
    @SerialName("ends_at") val endsAt: String? = null, val ask: Boolean = false, val state: String = "on",
) {
    /** As the links of the organization are. */
    val asLink: OrgLink get() = OrgLink(id = id, url = url, max = max, used = used, endsAt = endsAt, ask = ask, state = state)
}

/** Somebody who opened a link that asks first. */
@Serializable
data class AskedHere(val id: String = "", val who: Guest = Guest(), val note: String = "", val at: String? = null)

private fun at(handle: String) = "/api/silicons/${Api.enc(handle)}/share"
fun OrgBook.share(handle: String) = at(at(handle), Shared.serializer())

/** This person may let guests in to it. */
val SiliconSpec.letsIn: Boolean get() = org != null && can?.guests == true && stage == "deployed"

object LetWords {
    fun guest(org: String) = "from their own account. They see nothing else of $org."
    fun all(org: String) = "They become a member, with an account of $org. They get every silicon that is for everyone, and can write to everyone they know in $org."
    /** What came of inviting one person. */
    fun said(who: String, silicon: String, got: Shared) = when {
        got.already -> "$who can already talk to $silicon."
        got.messaged -> "$who can talk to $silicon now. They got a message with the link."
        else -> "$who can talk to $silicon now."
    }
}

// ---------- the question ----------

@Composable
private fun Ways2(title: String, onDone: () -> Unit, ways: List<Triple<Pair<String, String>, @Composable () -> Unit, () -> Unit>>) = Sheet(onDone, title = title) {
    ways.forEach { (words, face, run) -> Box(Modifier.padding(horizontal = 6.dp)) { ListRow(words.first, detail = words.second, leading = face, chevron = true, divider = false, onClick = run) } }
}

/** From a silicon: its chat, its page. */
@Composable
fun LetInSheet(spec: SiliconSpec, nav: Nav, onDone: () -> Unit) {
    val me = Beetle.repo.me.collectAsState().value ?: return
    val org = me.org ?: return
    var all by remember { mutableStateOf(!spec.letsIn && me.can.invite) }
    val straight = spec.letsIn && !me.can.invite
    fun one() { onDone(); nav.go(Screen.LetIn(spec.handle)) }
    LaunchedEffect(Unit) { if (straight) one() }
    when {
        straight -> Unit
        all -> InviteSheet(onDone = onDone)
        !spec.letsIn -> AskSomebody(nav, onDone)
        else -> Ways2("Who should be let in?", onDone, listOf(
            Triple("Only ${spec.name}" to "They talk to ${spec.name} ${LetWords.guest(org.title)}", { Avatar(spec.who, size = 40.dp) }, ::one),
            Triple("All of ${org.title}" to LetWords.all(org.title), { OrgFace(orgWho(org.orgId, org.name, org.logo), size = 40.dp) }, { all = true }),
        ))
    }
}

/** From anywhere else in the organization. */
@Composable
fun InviteTo(nav: Nav, onDone: () -> Unit) {
    val org = Beetle.repo.me.collectAsState().value?.org ?: return
    val some = Beetle.repo.silicons.collectAsState().value.filter { it.org?.orgId == org.orgId && it.letsIn }
    var way by remember { mutableStateOf(if (some.isEmpty()) "all" else "") }
    fun one(s: SiliconSpec) { onDone(); nav.go(Screen.LetIn(s.handle)) }
    when (way) {
        "all" -> InviteSheet(onDone = onDone)
        "one" -> Sheet(onDone, title = "Which silicon?") { some.forEach { s -> Box(Modifier.padding(horizontal = 6.dp)) { ListRow(s.name, leading = { Avatar(s.who, size = 38.dp) }, chevron = true, divider = false) { one(s) } } } }
        else -> Ways2("Who should be let in?", onDone, listOf(
            Triple("All of ${org.title}" to LetWords.all(org.title), { OrgFace(orgWho(org.orgId, org.name, org.logo), size = 40.dp) }, { way = "all" }),
            Triple("Only one silicon" to "They talk to it ${LetWords.guest(org.title)}", { Avatar(some[0].who, size = 40.dp) }, { if (some.size == 1) one(some[0]) else way = "one" }),
        ))
    }
}

/** Who may let nobody in: who can. */
@Composable
private fun AskSomebody(nav: Nav, onDone: () -> Unit) {
    val org = Beetle.repo.me.collectAsState().value?.org ?: return
    val book = Orgs.book
    Sheet(onDone, title = "Let someone in") {
        Column(Modifier.padding(horizontal = 16.dp)) {
            Lead("Ask an owner or admin of ${org.title} to let someone in.")
            Live(book.members) {
                val run = book.members.value!!.members.filter { it.runs }
                Card(Modifier.padding(top = 14.dp)) {
                    run.forEach { m -> FaceRow({ Avatar(m.who, size = 38.dp) }, m.title, roleName(m.role), m != run.last()) { Button("Message", { onDone(); doing { writeTo(m.who, nav) } }, Modifier.semantics { contentDescription = "Message ${m.title}" }, look = Look.Secondary) } }
                }
            }
            Spacer(Modifier.height(14.dp))
        }
    }
}

// ---------- who waits for a yes ----------

/** People who asked to talk to a silicon, each with a yes and a no. */
@Composable
fun AskedCard(handle: String, name: String, asked: List<AskedHere>, about: (AskedHere) -> String, then: suspend (Shared) -> Unit) = Card {
    asked.forEach { a ->
        fun answer(yes: Boolean): suspend () -> Unit = {
            val got = Beetle.api.post("${at(handle)}/asked/${Api.enc(a.id)}", json("answer" to if (yes) "yes" else "no")).decode<Shared>()
            Told.say(if (yes) "${a.who.title} can talk to $name now." else "${a.who.title} wasn’t let in.")
            then(got)
        }
        FaceRow({ Avatar(a.who.who, size = 38.dp) }, a.who.title, listOfNotNull(about(a), a.note.takeIf { it.isNotBlank() }?.let { "“$it”" }).joinToString(" · "), divider = false)
        androidx.compose.foundation.layout.FlowRow(Modifier.fillMaxWidth().padding(start = 64.dp, end = 14.dp, bottom = 14.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Act("Say no", (if (androidx.compose.ui.platform.LocalDensity.current.fontScale > 1.3f) Modifier.fillMaxWidth() else Modifier.weight(1f)).semantics { contentDescription = "Say no to ${a.who.title}" }, run = answer(false))
            Act("Let in", (if (androidx.compose.ui.platform.LocalDensity.current.fontScale > 1.3f) Modifier.fillMaxWidth() else Modifier.weight(1f)).semantics { contentDescription = "Let in ${a.who.title}" }, look = Look.Primary, run = answer(true))
        }
    }
}

// ---------- the guests of one silicon ----------

@Composable
fun LetInScreen(handle: String, nav: Nav) {
    val (spec, _) = rememberSilicon(handle)
    val org = Beetle.repo.me.collectAsState().value?.org
    val page = Orgs.book.share(handle)
    val name = spec?.name ?: Beetle.repo.item("s:$handle")?.title ?: handle
    var out by remember { mutableStateOf<Guest?>(null) }
    Column(Modifier.fillMaxSize().background(LocalGround.current)) {
        TopBar("Let people in to $name", onBack = { nav.back() })
        PageBody {
            if (org == null) return@PageBody
            Spacer(Modifier.height(14.dp))
            Lead("They talk to $name ${LetWords.guest(org.title)}", Modifier.padding(horizontal = 4.dp))
            Live(page) {
                val now = page.value!!
                if (now.asked.isNotEmpty()) { Heading("Waiting to be let in"); AskedCard(handle, name, now.asked, { bare(it.who.id) }) { page.set(it) } }
                Heading("Invite someone")
                InviteOne(handle, name, org.title, spec?.can?.who == true, now) { page.set(it) }
                Heading("Or send a link")
                OneLink(handle, name, now.byLink) { page.set(it) }
                Heading("Guests")
                val mail = now.invites.filter { it.kind == "email" }
                if (now.guests.isEmpty() && mail.isEmpty()) Hint("Nobody from outside ${org.title} talks to $name.", first = true)
                else Card {
                    now.guests.forEach { g -> GuestRow(g, g != now.guests.last() || mail.isNotEmpty()) { out = g } }
                    mail.forEach { i ->
                        FaceRow({ Box(Modifier.size(34.dp).clip(Shapes.avatar).background(Ui.muted), contentAlignment = Alignment.Center) { PhIcon(Ph.EnvelopeSimple, size = 18.dp, tint = Ui.textMuted) } }, i.to.orEmpty(), "Invited", i != mail.last()) {
                            Act("Take back", Modifier.semantics { contentDescription = "Take back the invitation for ${i.to}" }) { page.set(Beetle.api.delete("${at(handle)}/invites/${Api.enc(i.id)}").decode<Shared>()) }
                        }
                    }
                }
                Spacer(Modifier.height(24.dp))
            }
        }
    }
    out?.let { g -> TakeGuestOut(handle, name, g, { out = null }) { page.read(); Orgs.changed("guests") } }
}

/** A name, an id or an email. Who is in the organization and can't use it yet comes first, and is no guest. */
@Composable
private fun InviteOne(handle: String, name: String, org: String, mayUse: Boolean, now: Shared, took: (Shared) -> Unit) {
    val context = LocalContext.current
    val book = Orgs.book
    var q by remember { mutableStateOf("") }
    var found by remember { mutableStateOf<List<Who>>(emptyList()) }
    var looked by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf<String?>(null) }
    var said by remember { mutableStateOf<String?>(null) }
    var bad by remember { mutableStateOf(false) }
    var mail by remember { mutableStateOf<Shared?>(null) }
    var use by remember { mutableStateOf<Member?>(null) }
    val uses = if (mayUse) book.who(handle) else null
    LaunchedEffect(handle, mayUse) { if (uses != null) { launch { book.members.read() }; launch { uses.read() } } }
    val members = if (mayUse) book.members.value?.members.orEmpty() else emptyList()
    val can = uses?.value
    val few = if (can == null || !can.all) emptyList() else members.filter { m -> can.people.none { it.uuid == m.uuid } }
    LaunchedEffect(q) {
        val v = q.trim()
        if (v.isEmpty()) { found = emptyList(); looked = ""; return@LaunchedEffect }
        delay(200)
        val people = runCatching { Beetle.api.get("/api/people/search?q=${Api.enc(v)}").decode<PeopleFound>().items }.getOrDefault(emptyList())
        val exact = if (Regex("^c:[a-z0-9][a-z0-9_.-]{0,62}$").matches(v.lowercase())) runCatching { Beetle.api.get("/api/people/lookup?q=${Api.enc(v.lowercase())}").decode<Lookup>().account }.getOrNull() else null
        found = (listOfNotNull(exact) + people).distinctBy { it.id }.filter { w -> !w.me && w.id.startsWith("c:") && now.guests.none { it.id == w.id } }.take(8)
        looked = v
    }
    fun say(text: String, wrong: Boolean = false) { said = text; bad = wrong }
    fun send(key: String, body: JsonObject, then: (Shared) -> Unit) {
        if (busy != null) return
        busy = key; said = null; mail = null
        doing({ busy = null }) { try { val got = Beetle.api.post(at(handle), body).decode<Shared>(); took(got); then(got); q = "" } catch (e: ApiError) { say(e.saying, true) } }
    }
    fun person(w: Who) {
        val m = members.firstOrNull { it.id == w.id }
        when {
            m == null -> send(w.id, json("action" to "invite", "carbon" to w.id)) { say(LetWords.said(w.label, name, it)) }
            few.any { it.id == w.id } -> use = m
            else -> { q = ""; say("${w.label} is in $org and can use $name already.") }
        }
    }
    val email = q.trim().takeIf { '@' in it && isWho(it) }
    fun mailTo(to: String) = send(to, json("action" to "invite", "email" to to)) { got -> if (got.sent) say("Invite sent to $to.") else { mail = got; say("Beetle couldn’t send the email. You can send it yourself.") } }

    Field(
        q, { q = it; said = null; mail = null }, "Name, id or email", icon = Ph.MagnifyingGlass,
        keyboard = KeyboardOptions(capitalization = KeyboardCapitalization.None, autoCorrectEnabled = false, keyboardType = KeyboardType.Email, imeAction = ImeAction.Done), actions = KeyboardActions { email?.let(::mailTo) },
    )
    val near = if (q.isBlank()) few.take(5) else few.filter { found(q, it.title, it.id) }.take(5)
    if (near.isNotEmpty()) {
        Hint("In $org, and can’t use $name yet")
        Card(Modifier.padding(top = 6.dp)) { near.forEach { m -> ListRow(m.title, detail = bare(m.id), leading = { Avatar(m.who, size = 34.dp) }, divider = m != near.last()) { use = m } } }
    }
    val rest = found.filter { w -> near.none { it.id == w.id } }
    if (q.isNotBlank() && (rest.isNotEmpty() || email != null)) Card(Modifier.padding(top = 8.dp)) {
        if (email != null) ListRow("Invite $email", detail = "They get an email.", icon = Ph.EnvelopeSimple, divider = rest.isNotEmpty()) { mailTo(email) }
        rest.forEach { w -> ListRow(w.label, detail = if (busy == w.id) "One moment" else bare(w.id), leading = { Avatar(w, size = 34.dp) }, divider = w != rest.last()) { person(w) } }
    } else if (q.isNotBlank() && looked == q.trim() && near.isEmpty() && email == null) Hint("Nobody by that name. Write their whole id or their email.")
    said?.let { Text(it, style = Type.small.copy(color = if (bad) Ui.danger else Ui.secondary), modifier = Modifier.padding(start = 4.dp, top = 8.dp).semantics { liveRegion = LiveRegionMode.Polite }) }
    mail?.let { got ->
        FlowRow(Modifier.padding(top = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            got.mailto?.let { to -> Button("Open mail app", { runCatching { context.startActivity(Intent(Intent.ACTION_SENDTO, Uri.parse(to))) }.onFailure { Told.say("This phone has no mail app.") } }, look = Look.Secondary) }
            got.link?.let { l -> Button("Copy their link", { copyWords(context, l, "Their link is copied.") }, look = Look.Secondary) }
        }
    }
    use?.let { m ->
        var letting by remember { mutableStateOf(false) }
        Confirm("Let ${m.title} use $name?", "${m.title} is in $org, so they use it from there and not as a guest.", "Let them use $name", { use = null }, busy = letting) {
            letting = true
            doing({ letting = false }) {
                Beetle.api.put("/api/org/members/${Api.enc(m.uuid)}/silicons/${Api.enc(handle)}", json())
                use = null; q = ""
                say("${m.title} can use $name now.")
                uses?.read()
                Orgs.changed("silicons")
            }
        }
    }
}

/** Its one link: made with what it gives, then changed, renewed, switched off. */
@Composable
private fun OneLink(handle: String, name: String, link: ShareRow?, took: (Shared) -> Unit) {
    var making by remember { mutableStateOf(false) }
    var changing by remember { mutableStateOf(false) }
    var renewing by remember { mutableStateOf(false) }
    suspend fun post(body: JsonObject) = took(Beetle.api.post(at(handle), JsonObject(json("action" to "link") + body)).decode<Shared>())
    if (link == null || link.state != "on") {
        if (link != null) Hint(if (link.state == "off") "The link is switched off." else "The last link doesn’t work any more.", first = true)
        Button(if (link == null) "Make a link" else "Make a new link", { making = true }, Modifier.padding(top = if (link == null) 0.dp else 8.dp), look = Look.Secondary, icon = Ph.LinkSimple, enabled = !LocalAway.current)
    } else {
        LinkMade(link.url, link.asLink.words(), name, "Talk to $name on Beetle")
        FlowRow(Modifier.padding(top = 4.dp), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            Button("Change", { changing = true }, look = Look.Ghost, enabled = !LocalAway.current)
            Button("Renew", { renewing = true }, look = Look.Ghost, enabled = !LocalAway.current)
            Act("Switch off", look = Look.Ghost) { post(json("off" to true)); Told.say("The link is off.") }
        }
    }
    if (making || changing) {
        val choices = remember { LinkChoices(if (changing) link?.asLink else null, teams = false) }
        fun close() { making = false; changing = false }
        Sheet(::close, title = if (changing) "Change the link" else "Make a link") {
            Column(Modifier.padding(horizontal = 20.dp)) {
                LinkForm(choices, emptyList(), false, name)
                Row(Modifier.fillMaxWidth().padding(top = 16.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Button("Cancel", ::close, Modifier.weight(1f), look = Look.Secondary, big = true)
                    Act(if (changing) "Save" else "Make link", Modifier.weight(1f), look = Look.Primary, big = true, enabled = choices.ok(false)) {
                        post(if (making && link != null) JsonObject(json("renew" to true) + choices.body()) else choices.body())
                        close()
                    }
                }
            }
        }
    }
    if (renewing) {
        var busy by remember { mutableStateOf(false) }
        Confirm("Renew the link?", "It gets a new address, and ends 7 days from now. The address it has now stops working. Who is in stays in.", "Renew", { renewing = false }, busy = busy) {
            busy = true
            doing({ busy = false }) { post(json("renew" to true, "ends_at" to Instant.now().plus(Duration.ofDays(7)).toString())); renewing = false }
        }
    }
}
