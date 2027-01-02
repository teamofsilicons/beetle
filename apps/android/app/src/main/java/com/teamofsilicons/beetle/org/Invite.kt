package com.teamofsilicons.beetle.org

import android.app.DatePickerDialog
import android.content.Context
import android.content.Intent
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.toMutableStateList
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.compose.foundation.layout.offset
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.accounts.SeatModel
import com.teamofsilicons.beetle.data.arr
import com.teamofsilicons.beetle.data.bool
import com.teamofsilicons.beetle.data.decode
import com.teamofsilicons.beetle.data.json
import com.teamofsilicons.beetle.data.obj
import com.teamofsilicons.beetle.data.str
import com.teamofsilicons.beetle.feel.Feel
import com.teamofsilicons.beetle.net.ApiError
import com.teamofsilicons.beetle.ui.Button
import com.teamofsilicons.beetle.ui.Card
import com.teamofsilicons.beetle.ui.Choice
import com.teamofsilicons.beetle.ui.IconButton
import com.teamofsilicons.beetle.ui.Input
import com.teamofsilicons.beetle.ui.Look
import com.teamofsilicons.beetle.ui.Ph
import com.teamofsilicons.beetle.ui.PhFill
import com.teamofsilicons.beetle.ui.PhIcon
import com.teamofsilicons.beetle.ui.PickSheet
import com.teamofsilicons.beetle.ui.Segmented
import com.teamofsilicons.beetle.ui.Shapes
import com.teamofsilicons.beetle.ui.Sheet
import com.teamofsilicons.beetle.ui.Toggle
import com.teamofsilicons.beetle.ui.Type
import com.teamofsilicons.beetle.ui.Ui
import com.teamofsilicons.beetle.ui.copyWords
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.temporal.ChronoUnit
import java.util.UUID

// Inviting people into an organization: by email or id, line by line, or with a link. The same form stands on the page after an
// organization was made, in its settings, and in a sheet anywhere else (docs/organizations.md, 4.13).

/** Somebody to invite: one line of the form. */
class InviteLine(val n: Int, team: String? = null) {
    var to by mutableStateOf("")
    var handle by mutableStateOf("")
    var typed = false
    var team by mutableStateOf(team)
    var admin by mutableStateOf(false)
    var problem by mutableStateOf<String?>(null)
    /** It went out: the link they get, to send it oneself. */
    var sent by mutableStateOf<String?>(null)
    val done: Boolean get() = sent != null

    fun write(v: String) { to = v.trimStart(); problem = null; if (!typed) handle = handleFrom(to) }
    fun named(v: String) { typed = true; handle = OrgId.clean(v); problem = null }

    /** What is missing, if anything. */
    fun lacks(needsTeam: Boolean): String? = when {
        !isWho(to.trim()) -> "Type an email address, or an id like c:bea."
        !OrgId.valid(handle) -> "${if (handle.isEmpty()) "Type a handle for them:" else "Their handle needs"} 3 to 30 of a-z, 0-9, - and _."
        needsTeam && team == null -> "Choose a team."
        else -> null
    }
}

/** What a link gives, and for how long. [link]: one that is being changed. Without [teams] it gives none (a silicon's). */
class LinkChoices(link: OrgLink? = null, val teams: Boolean = true, team: String? = null) {
    val chosen = (link?.teams?.map { it.id } ?: listOfNotNull(team)).toMutableStateList()
    val until = instant(link?.endsAt)
    /** keep, 1, 7, 30 or date. */
    var ends by mutableStateOf(if (link != null) "keep" else "7")
    var date by mutableStateOf<LocalDate>(LocalDate.now().plusDays(14))
    var limited by mutableStateOf(link?.max != null)
    var max by mutableStateOf((link?.max ?: 10).toString())
    var ask by mutableStateOf(link?.ask == true)

    fun ok(needsTeam: Boolean) = !(needsTeam && chosen.isEmpty()) && (!limited || (max.toIntOrNull() ?: 0) in 1..10_000)

    fun body(now: Instant = Instant.now()): JsonObject {
        val end = when (ends) { "keep" -> null; "date" -> date.atTime(23, 59).atZone(ZoneId.systemDefault()).toInstant(); else -> now.plus(ends.toLong(), ChronoUnit.DAYS) }
        return json("teams" to (if (teams) chosen.toList() else null), "ends_at" to end?.toString(), "max" to (if (limited) max.toInt() else JsonNull), "ask" to ask)
    }
}

/** [team]: the one it was opened from. */
class InviteModel(private val from: String? = null) : SeatModel() {
    private val api = seat.api
    val me get() = seat.repo.me.value
    val org get() = me?.org
    /** A team admin lets people only into their own teams, and into one of them at least. */
    val needsTeam: Boolean get() = me?.can?.members != "all"
    val mayAdmin: Boolean get() = org?.role == "owner" || (org?.role == "admin" && org?.manageAdmins == true)
    var teams by mutableStateOf<List<Team>>(emptyList())
        private set

    var byLink by mutableStateOf(false)
    private var count = 0
    private fun line() = InviteLine(count++, from ?: teams.singleOrNull()?.id?.takeIf { needsTeam })
    val lines = mutableStateListOf(line())
    val open: List<InviteLine> get() = lines.filter { !it.done }
    var busy by mutableStateOf(false)
        private set
    var problem by mutableStateOf<ApiError?>(null)
        private set
    /** How many went out, or links made. */
    var sent by mutableIntStateOf(0)
        private set
    private var key = key()
    private fun key() = "invite-${UUID.randomUUID()}"

    var choices by mutableStateOf(LinkChoices(team = from))
        private set
    var link by mutableStateOf<OrgLink?>(null)
        private set

    init {
        scope.launch {
            val all = runCatching { api.get("/api/org/teams").decode<Teams>().teams }.getOrNull() ?: return@launch
            teams = all.filter { !it.adminTeam && (!needsTeam || it.id in me?.can?.teamAdmin.orEmpty()) }
            if (needsTeam && teams.size == 1) { lines.forEach { if (it.team == null) it.team = teams[0].id }; if (choices.chosen.isEmpty()) choices.chosen.add(teams[0].id) }
        }
    }

    fun more() { if (lines.size < MOST) lines.add(line()) }
    fun drop(l: InviteLine) { lines.remove(l); if (lines.none { !it.done }) more() }

    /** A list pasted into one line becomes a line for each. */
    fun write(l: InviteLine, v: String) {
        val some = if (v.length > l.to.length + 3) whoIn(v) else emptyList()
        if (some.size < 2) { l.write(v); return }
        l.write(some[0])
        some.drop(1).take(MOST - lines.size).forEach { one -> lines.add(line().apply { write(one) }) }
    }

    fun send() {
        val some = open.filter { it.to.isNotBlank() }
        some.forEach { it.problem = it.lacks(needsTeam) }
        if (busy || some.isEmpty() || some.any { it.problem != null }) return
        busy = true
        problem = null
        scope.launch {
            try {
                val people = some.map { l -> json("to" to l.to.trim(), "handle" to l.handle, "teams" to l.team?.let(::listOf), "admin" to true.takeIf { l.admin }) }
                val got = api.post("/api/org/invites", json("key" to key, "people" to people)).jsonObject.arr("results").orEmpty().map { it.jsonObject }
                key = key()
                var n = 0
                some.forEachIndexed { i, l ->
                    val r = got.getOrNull(i) ?: got.firstOrNull { it.str("to") == l.to.trim() }
                    if (r?.bool("ok") == true) { l.sent = r.obj("invite")?.str("url").orEmpty(); n++ }
                    else l.problem = r?.obj("error")?.let { listOfNotNull(it.str("message"), it.str("hint")).joinToString(" ") }?.ifEmpty { null } ?: "It wasn’t sent."
                }
                sent += n
                if (n > 0) Feel.send()
                if (open.isEmpty()) more()
            } catch (e: ApiError) { problem = e }
            busy = false
        }
    }

    fun makeLink() {
        if (busy || !choices.ok(needsTeam)) return
        busy = true
        problem = null
        scope.launch {
            try { link = api.post("/api/org/links", choices.body()).decode<OrgLink>(); sent++; Feel.send() } catch (e: ApiError) { problem = e }
            busy = false
        }
    }
    fun another() { link = null; choices = LinkChoices(team = from) }

    companion object { const val MOST = 20 }
}

/** The form in a sheet, from anywhere in an organization. */
@Composable
fun InviteSheet(team: String? = null, onDone: () -> Unit) {
    val m: InviteModel = viewModel(key = "invite:${team.orEmpty()}:${remember { System.nanoTime() }}") { InviteModel(team) }
    Sheet(onDone, title = "Invite people to ${m.org?.title}") {
        Column(Modifier.fillMaxWidth().imePadding().padding(horizontal = 16.dp, vertical = 4.dp)) {
            InviteBox(m)
            Button("Done", onDone, Modifier.fillMaxWidth().padding(top = 14.dp), look = Look.Ghost, big = true)
        }
    }
}

@Composable
fun InviteBox(m: InviteModel) = Column(Modifier.fillMaxWidth()) {
    Segmented(listOf("mail" to "By email or id", "link" to "With a link"), if (m.byLink) "link" else "mail", Modifier.fillMaxWidth(), stretch = true, plain = true) { m.byLink = it == "link" }
    Spacer(Modifier.height(14.dp))
    if (m.byLink) ByLink(m) else ByMail(m)
    m.problem?.let { Failed(it, Modifier.padding(top = 12.dp)) }
}

// ---------- by email or id ----------

@Composable
private fun ByMail(m: InviteModel) {
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) { m.lines.forEach { l -> if (l.done) SentLine(m, l) else Line(m, l, alone = m.open.size == 1) } }
    val some = m.open.count { it.to.isNotBlank() }
    Row(Modifier.fillMaxWidth().padding(top = 10.dp), verticalAlignment = Alignment.CenterVertically) {
        if (m.lines.size < InviteModel.MOST) Button("Add another", { m.more() }, Modifier.offset(x = (-16).dp), look = Look.Ghost, icon = Ph.Plus)
        Spacer(Modifier.weight(1f))
        Button(if (some > 1) "Send $some invitations" else "Send", { m.send() }, look = Look.Accent, enabled = some > 0, busy = m.busy)
    }
    Text("Silicon Organizations sends the email. You can also copy the link and send it yourself.", style = Type.small, modifier = Modifier.padding(top = 10.dp, start = 2.dp))
}

/** One person: who, and once that is there, the handle they get and where they come in. */
@Composable
private fun Line(m: InviteModel, l: InviteLine, alone: Boolean) {
    var team by remember { mutableStateOf(false) }
    var role by remember { mutableStateOf(false) }
    var was by remember { mutableStateOf(false) }
    Card(padding = androidx.compose.foundation.layout.PaddingValues(10.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.weight(1f).onFocusChanged { f ->
                // Said once the line was left, not while it is being typed.
                if (was && !f.hasFocus && l.to.isNotBlank()) l.problem = l.lacks(false)
                was = f.hasFocus
            }) {
                Input(l.to, { m.write(l, it) }, "Email or c:id", label = "Email or id", keyboard = KeyboardOptions(capitalization = KeyboardCapitalization.None, autoCorrectEnabled = false, keyboardType = KeyboardType.Email, imeAction = ImeAction.Next), actions = KeyboardActions.Default)
            }
            if (!alone) IconButton(Ph.X, { m.drop(l) }, tint = Ui.textMuted, label = "Take this line away")
        }
        if (l.to.isNotBlank()) {
            Spacer(Modifier.height(8.dp))
            Input(l.handle, l::named, "handle", suffix = ".${m.org?.orgId}", label = "Their handle in ${m.org?.title}", keyboard = KeyboardOptions(capitalization = KeyboardCapitalization.None, autoCorrectEnabled = false, keyboardType = KeyboardType.Ascii, imeAction = ImeAction.Done))
            if (m.teams.isNotEmpty() || m.mayAdmin) Row(Modifier.padding(top = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                if (m.teams.isNotEmpty()) Picked(m.teams.firstOrNull { it.id == l.team }?.name ?: if (m.needsTeam) "Team" else "No team", "Team") { team = true }
                if (m.mayAdmin) Picked(if (l.admin) "Admin" else "Member", "Role") { role = true }
            }
        }
        l.problem?.let { Text(it, style = Type.small.copy(color = Ui.danger), modifier = Modifier.padding(top = 8.dp, start = 2.dp).semantics { liveRegion = LiveRegionMode.Polite }) }
    }
    if (team) PickSheet("Team", (if (m.needsTeam) emptyList() else listOf(Choice("", "No team", ""))) + m.teams.map { Choice(it.id, it.name, "") }, l.team.orEmpty(), { team = false }) { l.team = it.ifEmpty { null }; l.problem = null }
    if (role) PickSheet("Role", listOf(Choice("", "Member", ""), Choice("admin", "Admin", "")), if (l.admin) "admin" else "", { role = false }) { l.admin = it == "admin" }
}

/** Something chosen from a few: what it is now, and the sheet with the others. */
@Composable
internal fun Picked(now: String, what: String, run: () -> Unit) = Row(
    Modifier.clip(Shapes.control).background(Ui.muted).clickable(enabled = !LocalAway.current, role = Role.Button, onClickLabel = "Change the ${what.lowercase()}", onClick = run).heightIn(min = 40.dp).padding(horizontal = 12.dp), verticalAlignment = Alignment.CenterVertically,
) {
    Text(now, style = Type.body, maxLines = 1, overflow = TextOverflow.Ellipsis)
    PhIcon(Ph.CaretDown, size = 12.dp, tint = Ui.textMuted, modifier = Modifier.padding(start = 8.dp))
}

@Composable
private fun SentLine(m: InviteModel, l: InviteLine) {
    val context = LocalContext.current
    Row(Modifier.fillMaxWidth().clip(Shapes.container).background(Ui.green.tint).padding(start = 12.dp, end = 8.dp, top = 8.dp, bottom = 8.dp).semantics { liveRegion = LiveRegionMode.Polite }, verticalAlignment = Alignment.CenterVertically) {
        PhIcon(Ph.CheckCircle, size = 20.dp, tint = Ui.success)
        Column(Modifier.weight(1f).padding(horizontal = 10.dp)) {
            Text(l.to.trim(), style = Type.label, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text("${l.handle}.${m.org?.orgId}", style = Type.small.copy(color = Ui.secondary))
        }
        val url = l.sent
        if (url.isNullOrEmpty()) Text("Sent", style = Type.small) else Button("Copy link", { copyWords(context, url, "Link copied") }, look = Look.Secondary)
    }
}

// ---------- with a link ----------

@Composable
private fun ByLink(m: InviteModel) {
    val made = m.link
    if (made != null) {
        LinkMade(made.url, made.words(), m.org?.title.orEmpty())
        Button("Make another", { m.another() }, Modifier.padding(top = 8.dp).offset(x = (-16).dp), look = Look.Ghost, icon = Ph.Plus)
        return
    }
    LinkForm(m.choices, m.teams, m.needsTeam, m.org?.title.orEmpty())
    Button("Make link", { m.makeLink() }, Modifier.fillMaxWidth().padding(top = 12.dp), look = Look.Accent, big = true, enabled = m.choices.ok(m.needsTeam), busy = m.busy)
}

/** What a link gives and for how long: the same for an organization's, for one being changed, and for a silicon's. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun LinkForm(c: LinkChoices, teams: List<Team>, needsTeam: Boolean, name: String) {
    val context = LocalContext.current
    var ends by remember { mutableStateOf(false) }
    var many by remember { mutableStateOf(false) }
    Card {
        if (c.teams) Column(Modifier.fillMaxWidth().padding(14.dp)) {
            Text("What it gives", style = Type.label)
            Text(if (needsTeam) "A place in one of your teams, always as a member." else "$name, always as a member.${if (teams.isEmpty()) "" else " You can add teams."}", style = Type.small)
            if (teams.isNotEmpty()) FlowRow(Modifier.padding(top = 10.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                teams.forEach { t -> Chip(t.name, t.id in c.chosen) { on -> if (on) c.chosen.add(t.id) else c.chosen.remove(t.id) } }
            }
            Box(Modifier.padding(top = 14.dp).fillMaxWidth().height(1.dp).background(Ui.borderSubtle))
        }
        Line("It ends", null) { Picked(endWords(c), "day it ends") { ends = true } }
        Line("How many people", null) {
            if (c.limited) { Box(Modifier.width(74.dp)) { Input(c.max, { v -> c.max = v.filter(Char::isDigit).take(5) }, "10", label = "How many people", keyboard = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Done)) }; Spacer(Modifier.width(6.dp)) }
            Picked(if (c.limited) "Only" else "Any number", "number") { many = true }
        }
        Row(Modifier.fillMaxWidth().toggleable(c.ask, role = Role.Switch) { c.ask = it }.padding(start = 14.dp, end = 14.dp, top = 8.dp, bottom = 10.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f).padding(end = 12.dp)) { Text("Ask me first", style = Type.body); Text("You let in each person yourself.", style = Type.small) }
            Toggle(c.ask, { c.ask = it })
        }
    }
    if (ends) PickSheet(
        "It ends", (if (c.ends == "keep" || c.until != null) listOf(Choice("keep", if (c.until == null) "Never" else day(c.until), "")) else emptyList()) + listOf(Choice("1", "In 1 day", ""), Choice("7", "In 7 days", ""), Choice("30", "In 30 days", "")),
        c.ends, { ends = false },
        more = { Row(Modifier.fillMaxWidth().clickable { ends = false; pickDay(context, c) }.padding(horizontal = 20.dp, vertical = 12.dp)) { Text("On a date…", style = Type.body.copy(fontWeight = FontWeight(if (c.ends == "date") 600 else 400))) } },
    ) { c.ends = it }
    if (many) PickSheet("How many people", listOf(Choice("", "Any number", ""), Choice("n", "Only so many…", "")), if (c.limited) "n" else "", { many = false }) { c.limited = it == "n" }
}

private fun endWords(c: LinkChoices) = when (c.ends) { "keep" -> if (c.until == null) "Never" else day(c.until); "1" -> "In 1 day"; "date" -> day(c.date.atStartOfDay(ZoneId.systemDefault()).toInstant()); else -> "In ${c.ends} days" }

/** Android's own calendar: from tomorrow, 90 days at most. */
private fun pickDay(context: Context, c: LinkChoices) {
    val now = System.currentTimeMillis()
    val day = 86_400_000L
    DatePickerDialog(context, { _, y, m, d -> c.date = LocalDate.of(y, m + 1, d); c.ends = "date" }, c.date.year, c.date.monthValue - 1, c.date.dayOfMonth)
        .apply { datePicker.minDate = now + day; datePicker.maxDate = now + 90 * day }.show()
}

@Composable
private fun Line(title: String, about: String?, end: @Composable () -> Unit) {
    Row(Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(start = 14.dp, end = 10.dp, top = 6.dp, bottom = 6.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) { Text(title, style = Type.body); if (about != null) Text(about, style = Type.small) }
        end()
    }
    Box(Modifier.padding(start = 14.dp).fillMaxWidth().height(1.dp).background(Ui.borderSubtle))
}

/** One of several that can be on together. */
@Composable
fun Chip(text: String, on: Boolean, onChange: (Boolean) -> Unit) = Row(
    Modifier.clip(Shapes.avatar).background(if (on) Ui.accentSubtle else Ui.muted).toggleable(on, role = Role.Checkbox, onValueChange = onChange).heightIn(min = 36.dp).padding(horizontal = 14.dp), verticalAlignment = Alignment.CenterVertically,
) {
    if (on) { PhIcon(Ph.Check, size = 14.dp, tint = Ui.accentStrong); Spacer(Modifier.width(6.dp)) }
    Text(text, style = Type.body.copy(color = if (on) Ui.accentStrong else Ui.ink))
}

/** The link itself: to copy, to share, and as a QR code for who stands next to them. */
@Composable
fun LinkMade(url: String, words: String, name: String, title: String = "Join $name on Beetle") {
    val context = LocalContext.current
    var code by remember { mutableStateOf(false) }
    Column(Modifier.fillMaxWidth()) {
        SelectionContainer { Text(url, style = Type.mono, modifier = Modifier.fillMaxWidth().clip(Shapes.control).background(Ui.muted).padding(12.dp)) }
        if (words.isNotEmpty()) Text(words, style = Type.small, modifier = Modifier.padding(top = 8.dp, start = 2.dp))
        Row(Modifier.fillMaxWidth().padding(top = 12.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Button("Copy", { copyWords(context, url, "Link copied") }, Modifier.weight(1f), icon = Ph.Copy)
            Button("Share", { shareWords(context, url, title) }, Modifier.weight(1f), look = Look.Secondary, icon = Ph.ShareNetwork)
            Button("QR code", { code = !code }, Modifier.weight(1f), look = Look.Secondary)
        }
        if (code) Box(Modifier.fillMaxWidth().padding(top = 16.dp), contentAlignment = Alignment.Center) { QrCode(url, "QR code of the link to $name", Modifier.size(220.dp).clip(Shapes.container)) }
    }
}

fun shareWords(context: Context, url: String, title: String) {
    runCatching { context.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, url).putExtra(Intent.EXTRA_SUBJECT, title), title)) }
}
