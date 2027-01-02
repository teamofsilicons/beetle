package com.teamofsilicons.beetle.trust

import android.content.Intent
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Checkbox
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withLink
import androidx.compose.ui.unit.dp
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.accounts.Seat
import com.teamofsilicons.beetle.accounts.SeatModel
import com.teamofsilicons.beetle.accounts.SignOutSheet
import com.teamofsilicons.beetle.accounts.rememberSigningOut
import com.teamofsilicons.beetle.data.decode
import com.teamofsilicons.beetle.data.json
import com.teamofsilicons.beetle.data.str
import com.teamofsilicons.beetle.net.ApiError
import com.teamofsilicons.beetle.org.BeginPage
import com.teamofsilicons.beetle.org.Failed
import com.teamofsilicons.beetle.org.Lead
import com.teamofsilicons.beetle.org.Waiting
import com.teamofsilicons.beetle.org.YouAre
import com.teamofsilicons.beetle.org.Act as Do
import com.teamofsilicons.beetle.ui.Button
import com.teamofsilicons.beetle.ui.Choice
import com.teamofsilicons.beetle.ui.Input
import com.teamofsilicons.beetle.ui.Labeled
import com.teamofsilicons.beetle.ui.Look
import com.teamofsilicons.beetle.ui.Ph
import com.teamofsilicons.beetle.ui.PhIcon
import com.teamofsilicons.beetle.ui.PickSheet
import com.teamofsilicons.beetle.ui.Shapes
import com.teamofsilicons.beetle.ui.ToldBar
import com.teamofsilicons.beetle.ui.Type
import com.teamofsilicons.beetle.ui.Ui
import com.teamofsilicons.beetle.ui.chat.Links
import androidx.lifecycle.viewmodel.compose.viewModel
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.time.Month
import java.util.Locale

// What fills the window before Beetle opens, or in place of it: the birth date, the terms, being turned away, an account that is
// paused, closed or leaving (docs/trust.md). All its words come from Beetle.

fun openIt(context: android.content.Context, link: String) {
    if (link.startsWith("mailto:")) runCatching { context.startActivity(Intent(Intent.ACTION_SENDTO, Uri.parse(link)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
    else Links.open(context, if (link.startsWith("http")) link else Beetle.api.base.trimEnd('/') + link)
}

/** A text of Beetle's with its links. */
@Composable
fun Linked(text: String, links: Map<String, String>, modifier: Modifier = Modifier, style: TextStyle = Type.body.copy(color = Ui.secondary)) {
    val context = LocalContext.current
    Text(buildAnnotatedString {
        parts(text, links).forEach { (words, to) ->
            if (to == null) append(words)
            else withLink(LinkAnnotation.Clickable(words, TextLinkStyles(SpanStyle(color = Ui.accent, textDecoration = TextDecoration.Underline))) { openIt(context, to) }) { append(words) }
        }
    }, style = style, modifier = modifier)
}

class StepsModel : SeatModel() {
    val trust = Trust.now
    var busy by mutableStateOf(false)
        private set
    var problem by mutableStateOf<String?>(null)

    // What is being typed of the date: here alone, and gone with the page.
    var day by mutableStateOf("")
    var month by mutableStateOf<Int?>(null)
    var year by mutableStateOf("")
    var sure by mutableStateOf<LocalDate?>(null)
    val ticked = mutableStateListOf<String>()

    fun look(words: StepWords) {
        problem = null
        val d = day.toIntOrNull(); val m = month; val y = year.toIntOrNull()
        if (d == null || m == null || y == null) { problem = words.missing; return }
        val date = runCatching { LocalDate.of(y, m, d) }.getOrNull()
        if (date == null || y < 1900 || date.isAfter(LocalDate.now())) problem = words.wrong else sure = date
    }
    fun age(words: StepWords) = send(words) { val born = sure!!; trust.took(seat.api.post("/api/trust/age", json("birth" to born.toString())).decode<Standing>()); day = ""; month = null; year = ""; sure = null }
    fun agree(now: Standing) = send(now.words) { trust.took(seat.api.post("/api/trust/agree", json("version" to now.version, "ticks" to ticked.toList())).decode<Standing>()); ticked.clear() }
    fun stay() = send(StepWords()) { seat.api.delete("/api/my-data/leave"); trust.read() }

    private fun send(words: StepWords, run: suspend () -> Unit) {
        if (busy) return
        busy = true
        problem = null
        scope.launch {
            try { run() } catch (e: ApiError) {
                when (e.code) {
                    "bad_date" -> { sure = null; problem = words.wrong }
                    "too_many" -> { sure = null; problem = words.tries.replace("{time}", clockOf(e.details?.str("again_at"))) }
                    "not_ticked" -> problem = words.open
                    "newer_terms", "age_first" -> trust.read()
                    else -> problem = e.saying
                }
            }
            busy = false
        }
    }
}

/** In place of an account's pages, while it may not go on. */
@Composable
fun TrustPage(seat: Seat) {
    val m = viewModel(key = "trust:${seat.slot}:${seat.id}") { StepsModel() }
    val now = m.trust.now
    val out = rememberSigningOut()
    LaunchedEffect(seat) { m.trust.read() }
    Box(Modifier.fillMaxSize()) {
        when {
            now == null || !now.must -> m.trust.problem.let { e -> if (e != null) BeginPage("Beetle", under = { YouAre(seat) }) { Failed(e) { seat.scope.launch { m.trust.read() } } } else BeginPage("") { Waiting("One moment") } }
            now.state == "ok" && now.next == "age" -> AgeStep(m, now.words, seat)
            now.state == "ok" -> TermsStep(m, now, seat, out::ask)
            now.state == "away" -> AwayPage(now, out::ask)
            else -> StoppedPage(m, now, seat, out::ask)
        }
        SignOutSheet(out)
        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.BottomCenter) { ToldBar() }
    }
}

/** What went wrong with what was filled in, where it is read. */
@Composable
private fun Wrong(text: String?) { if (text != null) Text(text, style = Type.body.copy(color = Ui.danger), modifier = Modifier.padding(top = 12.dp).semantics { liveRegion = LiveRegionMode.Assertive }) }

@Composable
private fun AgeStep(m: StepsModel, words: StepWords, seat: Seat) {
    val focus = LocalFocusManager.current
    val wide = Modifier.fillMaxWidth()
    val sure = m.sure
    BackHandler(sure != null) { m.sure = null }
    if (sure != null) {
        val c = words.confirm
        BeginPage(c.title.replace("{date}", longDay(sure)), { m.sure = null }, foot = {
            Button(c.yes, { m.age(words) }, wide, big = true, busy = m.busy)
            Button(c.no, { m.sure = null }, wide, look = Look.Secondary, big = true, enabled = !m.busy)
        }) { Lead(c.text); Wrong(m.problem) }
        return
    }
    var picking by remember { mutableStateOf(false) }
    var why by remember { mutableStateOf(false) }
    val reason = remember(words) { words.why?.let { runCatching { it.decode<WhyWords>() }.getOrNull() } }
    val name = { n: Int -> Month.of(n).getDisplayName(java.time.format.TextStyle.FULL_STANDALONE, Locale.getDefault()).replaceFirstChar { it.titlecase(Locale.getDefault()) } }
    BeginPage(words.title, foot = { Button(words.button.orEmpty(), { focus.clearFocus(); m.look(words) }, wide, big = true) }, under = { YouAre(seat) }) {
        Lead(words.text)
        Row(Modifier.fillMaxWidth().padding(top = 8.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            val number = { more: ImeAction -> KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = more) }
            Box(Modifier.weight(1f)) { Labeled(words.fields.day) { Input(m.day, { v -> m.day = v.filter(Char::isDigit).take(2); m.problem = null }, "", label = words.says.day, keyboard = number(ImeAction.Done), actions = KeyboardActions { focus.clearFocus(); if (m.month == null) picking = true }) } }
            Box(Modifier.weight(1.7f)) {
                Labeled(words.fields.month) {
                    Row(
                        Modifier.fillMaxWidth().clip(Shapes.control).background(Ui.muted).clickable(role = Role.DropdownList) { focus.clearFocus(); picking = true }.heightIn(min = 44.dp).padding(horizontal = 12.dp).semantics { contentDescription = listOfNotNull(words.says.month, m.month?.let(name)).joinToString(", ") },
                        verticalAlignment = Alignment.CenterVertically,
                    ) { Text(m.month?.let(name).orEmpty(), style = Type.body, maxLines = 1, modifier = Modifier.weight(1f)); PhIcon(Ph.CaretDown, size = 14.dp, tint = Ui.textMuted) }
                }
            }
            Box(Modifier.weight(1.3f)) { Labeled(words.fields.year) { Input(m.year, { v -> m.year = v.filter(Char::isDigit).take(4); m.problem = null }, "", label = words.says.year, keyboard = number(ImeAction.Done), actions = KeyboardActions { focus.clearFocus(); m.look(words) }) } }
        }
        Wrong(m.problem)
        if (reason != null) {
            Row(Modifier.padding(top = 14.dp).clip(Shapes.control).clickable(role = Role.Button) { why = !why }.padding(vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) { Text(reason.link, style = Type.body.copy(color = Ui.accent)); Spacer(Modifier.width(6.dp)); PhIcon(if (why) Ph.CaretUp else Ph.CaretDown, size = 14.dp, tint = Ui.accent) }
            if (why) Lead(reason.text, Modifier.semantics { liveRegion = LiveRegionMode.Polite })
        }
    }
    if (picking) PickSheet(words.fields.month, (1..12).map { Choice(it.toString(), name(it), "") }, m.month?.toString().orEmpty(), { picking = false }) { m.month = it.toInt(); m.problem = null }
}

@Composable
private fun TermsStep(m: StepsModel, now: Standing, seat: Seat, signOut: () -> Unit) {
    val words = now.words
    var data by remember { mutableStateOf(false) }
    if (data) { BackHandler { data = false }; BeginPage(words.data.orEmpty(), { data = false }) { DataRows() }; return }
    BeginPage(words.title, foot = { Button(words.button.orEmpty(), { m.agree(now) }, Modifier.fillMaxWidth(), big = true, busy = m.busy) }, under = { YouAre(seat) }) {
        Lead(words.text)
        words.changes.forEach { Row(Modifier.padding(top = 10.dp)) { Text("•", style = Type.body, modifier = Modifier.padding(end = 10.dp)); Text(it, style = Type.body) } }
        Spacer(Modifier.height(16.dp))
        words.ticks.forEach { t ->
            val on = t.id in m.ticked
            Row(Modifier.fillMaxWidth().padding(top = 8.dp).clip(Shapes.container).background(Ui.muted).toggleable(on, role = Role.Checkbox) { if (it) m.ticked.add(t.id) else m.ticked.remove(t.id); m.problem = null }.padding(start = 6.dp, end = 14.dp, top = 6.dp, bottom = 12.dp)) {
                Checkbox(on, null, Modifier.padding(12.dp))
                Column(Modifier.weight(1f).padding(top = 9.dp)) {
                    Linked(t.text, words.links, style = Type.body)
                    t.small?.let { Text(it, style = Type.small, modifier = Modifier.padding(top = 6.dp)) }
                }
            }
        }
        Wrong(m.problem)
        words.more?.let { Linked(it, words.links, Modifier.padding(top = 16.dp)) }
        Spacer(Modifier.height(10.dp))
        words.data?.let { Button(it, { data = true }, look = Look.Ghost) }
        words.out?.let { Button(it, signOut, look = Look.Ghost) }
    }
}

@Composable
private fun AwayPage(now: Standing, signOut: () -> Unit) {
    val w = now.words
    BeginPage(w.title, foot = { Button(w.out ?: w.button.orEmpty(), signOut, Modifier.fillMaxWidth(), look = if (w.out != null) Look.Secondary else Look.Primary, big = true) }) {
        Lead(w.text)
        if (w.copy != null) { Spacer(Modifier.height(18.dp)); CopyPart() }
        w.slip?.let { Linked(it, w.links, Modifier.padding(top = 18.dp), Type.small) }
    }
}

/** Paused, closed, or on its way out. */
@Composable
private fun StoppedPage(m: StepsModel, now: Standing, seat: Seat, signOut: () -> Unit) {
    val w = now.words
    var act by remember { mutableStateOf<Act?>(null) }
    LaunchedEffect(now.act, m.trust.news) { if (now.act != null) try { act = seat.api.get("/api/trust/acts").decode<Acts>().items.firstOrNull { it.id == now.act } } catch (e: ApiError) { /* the page says the rest */ } }
    BeginPage(w.title, foot = {
        w.keep?.let { Button(it, { m.stay() }, Modifier.fillMaxWidth(), big = true, busy = m.busy) }
        w.out?.let { Button(it, signOut, Modifier.fillMaxWidth(), look = Look.Secondary, big = true) }
    }, under = { YouAre(seat) }) {
        Lead(w.text)
        act?.takeIf { w.objects != null }?.let { a -> Spacer(Modifier.height(18.dp)); ActCard(a, heading = (w.why as? kotlinx.serialization.json.JsonPrimitive)?.content, objects = w.objects) { act = it } }
        if (w.copy != null) { Spacer(Modifier.height(18.dp)); CopyPart() }
        Wrong(m.problem)
    }
}
