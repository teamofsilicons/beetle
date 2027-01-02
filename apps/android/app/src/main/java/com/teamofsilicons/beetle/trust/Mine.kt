package com.teamofsilicons.beetle.trust

import android.content.Context
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.count.shareFile
import com.teamofsilicons.beetle.data.decode
import com.teamofsilicons.beetle.data.json
import com.teamofsilicons.beetle.net.Api
import com.teamofsilicons.beetle.net.ApiError
import com.teamofsilicons.beetle.org.Act as Do
import com.teamofsilicons.beetle.org.Failed
import com.teamofsilicons.beetle.org.Hint
import com.teamofsilicons.beetle.org.Lead
import com.teamofsilicons.beetle.org.Lines
import com.teamofsilicons.beetle.org.Way
import com.teamofsilicons.beetle.org.Ways
import com.teamofsilicons.beetle.org.doing
import com.teamofsilicons.beetle.org.orgWho
import com.teamofsilicons.beetle.org.FaceRow
import com.teamofsilicons.beetle.ui.Button
import com.teamofsilicons.beetle.ui.Card
import com.teamofsilicons.beetle.ui.Input
import com.teamofsilicons.beetle.ui.Labeled
import com.teamofsilicons.beetle.ui.ListRow
import com.teamofsilicons.beetle.ui.Look
import com.teamofsilicons.beetle.ui.OrgFace
import com.teamofsilicons.beetle.ui.SectionLabel
import com.teamofsilicons.beetle.ui.Shapes
import com.teamofsilicons.beetle.ui.Sheet
import com.teamofsilicons.beetle.ui.Type
import com.teamofsilicons.beetle.ui.Ui
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import java.io.File

// One's own data: a copy, and deleting the account; and what was reported and decided (docs/trust.md, "One's data, and leaving").

@Serializable
data class CopyText(val title: String = "", val text: String = "", val button: String = "", val making: String = "", val ready: String = "", val get: String = "", val again: String = "", val retry: String = "")
@Serializable
data class CopyPiece(val file: String = "", val what: String = "", val note: String? = null)
@Serializable
data class CopyOf(val state: String = "none", val at: String? = null, val until: String? = null, val size: Long? = null, val file: String? = null, val parts: List<CopyPiece> = emptyList(), val words: CopyText = CopyText())
@Serializable
data class SiliconWords(val title: String = "", val keep: String = "", val delete: String = "")
@Serializable
data class LeaveWords(
    val title: String = "", val text: String = "", val confirm: String = "", val button: String = "", val keep: String = "", @SerialName("goes_title") val goesTitle: String = "", val goes: List<String> = emptyList(),
    @SerialName("stays_title") val staysTitle: String = "", val stays: List<String> = emptyList(), val silicons: SiliconWords = SiliconWords(),
)
@Serializable
data class LeaveOrg(@SerialName("org_id") val orgId: String = "", val name: String = "", @SerialName("logo_url") val logo: String? = null, val text: String = "", val must: String? = null)
@Serializable
data class First(val code: String = "", val message: String = "", val hint: String? = null, @SerialName("org_id") val orgId: String? = null)
@Serializable
data class LeaveOf(val confirm: String = "", val silicons: List<StillIn2> = emptyList(), val orgs: List<LeaveOrg> = emptyList(), val blocked: First? = null, val words: LeaveWords = LeaveWords())
@Serializable
data class StillIn2(val id: String = "", val name: String = "")
@Serializable
data class LeavingNow(val at: String? = null, val on: String? = null, val why: String? = null, val keep: Boolean = false)
@Serializable
data class BirthdayIs(val day: String = "", val title: String = "", val text: String = "")
@Serializable
data class MyData(val title: String = "", val birthday: BirthdayIs? = null, val copy: CopyOf = CopyOf(), val leaving: LeavingNow? = null, val leave: LeaveOf = LeaveOf())

private suspend fun readMine() = Beetle.api.get("/api/my-data").decode<MyData>()

/** A copy of what is theirs: made, waited for, fetched. Stands also where nothing else of Beetle does. */
@Composable
fun CopyPart(first: CopyOf? = null) {
    val context = LocalContext.current
    val news = Trust.now.news
    var now by remember { mutableStateOf(first) }
    var problem by remember { mutableStateOf<ApiError?>(null) }
    suspend fun read() { try { now = readMine().copy; problem = null } catch (e: ApiError) { problem = e } }
    LaunchedEffect(news) { read(); while (now?.state == "making") { delay(4000); read() } }
    val c = now ?: return problem.let { if (it != null) Failed(it) else Lines(1) }
    val w = c.words
    Card {
        Column(Modifier.fillMaxWidth().padding(14.dp)) {
            Text(w.title, style = Type.label)
            Text(when (c.state) { "making" -> w.making; "ready" -> w.ready.replace("{day}", longDay(c.until)); "failed" -> w.again; else -> w.text }, style = Type.small, modifier = Modifier.padding(top = 2.dp).semantics { liveRegion = LiveRegionMode.Polite })
            suspend fun make() { Beetle.api.post("/api/my-data/copy", json()); read(); while (now?.state == "making") { delay(4000); read() } }
            when (c.state) {
                "making" -> Unit
                "ready" -> Column(Modifier.padding(top = 10.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (c.parts.size < 2) Do(w.get) { fetch(context, c.file ?: c.parts.firstOrNull()?.file ?: "/api/my-data/copy/file") }
                    else c.parts.forEach { p -> Text(listOfNotNull(p.what, p.note).joinToString(". "), style = Type.small); Do(w.get) { fetch(context, p.file) } }
                }
                else -> Do(if (c.state == "failed") w.retry else w.button, Modifier.padding(top = 10.dp)) { make() }
            }
        }
    }
}
private suspend fun fetch(context: Context, path: String) {
    val f = Beetle.api.fetch(path, File(context.cacheDir, "shared/copies/" + (path.substringAfterLast('/').takeIf { '.' in it } ?: "beetle-copy.zip")))
    shareFile(context, f, if (f.name.endsWith(".zip")) "application/zip" else "application/octet-stream")
}

/** Settings → Your data. Also in front of the terms, for who would rather not agree. */
@Composable
fun DataRows() {
    val news = Trust.now.news
    var now by remember { mutableStateOf<MyData?>(null) }
    var problem by remember { mutableStateOf<ApiError?>(null) }
    var leaving by remember { mutableStateOf(false) }
    suspend fun read() { try { now = readMine(); problem = null } catch (e: ApiError) { problem = e } }
    LaunchedEffect(news) { read() }
    val d = now ?: return problem.let { e -> if (e != null) Failed(e, Modifier.padding(top = 14.dp)) { Beetle.scope.launch { read() } } else Lines(3) }
    Spacer(Modifier.height(16.dp))
    CopyPart(d.copy)
    d.birthday?.let { b -> Spacer(Modifier.height(14.dp)); Card { ListRow(b.title.replace("{date}", dayAndMonth(b.day)), detail = b.text, divider = false) } }
    Spacer(Modifier.height(22.dp))
    Card { ListRow(d.leave.words.title, detail = d.leave.words.text, danger = true, chevron = true, divider = false) { leaving = true } }
    Spacer(Modifier.height(24.dp))
    if (leaving) LeaveSheet(d.leave) { leaving = false }
}

@Composable
private fun LeaveSheet(l: LeaveOf, onDone: () -> Unit) {
    val w = l.words
    var typed by remember { mutableStateOf("") }
    var too by remember { mutableStateOf(false) }
    var problem by remember { mutableStateOf<ApiError?>(null) }
    Sheet(onDone, title = w.title) {
        Column(Modifier.imePadding().padding(horizontal = 20.dp).padding(bottom = 12.dp)) {
            Lead(w.text)
            l.blocked?.let { b -> Text(listOfNotNull(b.message, b.hint).joinToString(" "), style = Type.body, modifier = Modifier.fillMaxWidth().padding(top = 14.dp).clip(Shapes.container).background(Ui.amber.tint).padding(14.dp)); Button(w.keep, onDone, Modifier.fillMaxWidth().padding(top = 16.dp), look = Look.Secondary, big = true); return@Column }
            Listed(w.goesTitle, w.goes, false)
            Listed(w.staysTitle, w.stays, true)
            if (l.orgs.isNotEmpty()) Card(Modifier.padding(top = 12.dp)) { l.orgs.forEach { o -> FaceRow({ OrgFace(orgWho(o.orgId, o.name, o.logo), size = 34.dp) }, o.name, listOfNotNull(o.text, o.must).joinToString(" "), o != l.orgs.last()) } }
            if (l.silicons.isNotEmpty()) {
                SectionLabel(w.silicons.title)
                Ways { Way(w.silicons.keep, l.silicons.joinToString(", ") { it.name }, !too) { too = false }; Way(w.silicons.delete, on = too, divider = false) { too = true } }
            }
            Labeled(w.confirm) { Input(typed, { typed = it; problem = null }, "", label = w.confirm, keyboard = KeyboardOptions(capitalization = KeyboardCapitalization.None, autoCorrectEnabled = false)) }
            problem?.let { Failed(it, Modifier.padding(top = 12.dp)) }
            Row(Modifier.fillMaxWidth().padding(top = 18.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Button(w.keep, onDone, Modifier.weight(1f), look = Look.Secondary, big = true)
                Do(w.button, Modifier.weight(1f), look = Look.Danger, big = true, enabled = typed.trim().equals(l.confirm, true)) {
                    try { Beetle.api.post("/api/my-data/leave", json("confirm" to l.confirm, "silicons" to if (too) "delete" else "keep")); onDone(); Trust.now.read() } catch (e: ApiError) { problem = e }
                }
            }
        }
    }
}
/** What goes or stays. Before the first colon stands where it stays. */
@Composable
private fun Listed(title: String, lines: List<String>, where: Boolean) {
    if (lines.isEmpty()) return
    Text(title, style = Type.label, modifier = Modifier.padding(top = 16.dp, bottom = 4.dp).semantics { heading() })
    lines.forEach { l ->
        Row(Modifier.padding(top = 4.dp)) {
            Text("•", style = Type.body, modifier = Modifier.padding(end = 10.dp))
            val at = if (where) l.indexOf(':') else -1
            Text(buildAnnotatedString { if (at > 0) { withStyle(SpanStyle(fontWeight = FontWeight(600))) { append(l.take(at + 1)) }; append(l.drop(at + 1)) } else append(l) }, style = Type.body)
        }
    }
}

// ---------- rules and reports ----------

/** What was decided, why, and the way to say no to it. */
@Composable
fun ActCard(a: Act, heading: String? = null, objects: String? = null, took: (Act) -> Unit) {
    val context = LocalContext.current
    // Without a button of its own to open it, the field is there at once.
    var typing by remember(a.id) { mutableStateOf(objects == null) }
    var words by remember(a.id) { mutableStateOf("") }
    Card {
        Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(heading ?: a.over?.title ?: a.title, style = Type.label, modifier = Modifier.semantics { heading() })
            Text(listOfNotNull(longDay(a.at), a.org?.name, a.about?.name, a.by.ifBlank { null }).filter { it.isNotBlank() }.distinct().joinToString(" · "), style = Type.small)
            if (heading == null) Text(a.over?.text ?: a.text, style = Type.body)
            a.over?.words?.takeIf { it.isNotBlank() }?.let { Text(it, style = Type.body) }
            a.rule?.let { r -> Linked("[${r.title}]", mapOf(r.title to r.url)) }
            if (a.words.isNotBlank()) Text(a.words, style = Type.body)
            val o = a.may ?: return@Column
            o.said?.let { s ->
                Text("“${s.words}”", style = Type.body.copy(color = Ui.secondary)); s.by?.let { Text(it, style = Type.small) }
                val answer = s.answer
                if (answer == null) s.text?.let { Text(it, style = Type.small) } else { answer.title?.let { Text(it, style = Type.label) }; if (answer.words.isNotBlank()) Text(answer.words, style = Type.body) }
            }
            if (o.open && o.said == null) {
                if (!typing) Button(objects ?: o.button ?: "", { typing = true }, Modifier.padding(top = 4.dp), look = Look.Secondary)
                else {
                    o.text?.let { Text(it, style = Type.small) }
                    Input(words, { words = it.take(3000) }, "", lines = 4, label = o.text ?: objects, keyboard = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences))
                    Do(o.button ?: "", Modifier.padding(top = 4.dp), look = Look.Primary, enabled = words.isNotBlank()) { took(Beetle.api.post("/api/trust/acts/${Api.enc(a.id)}/object", json("words" to words.trim())).decode<OneAct>().act); typing = false }
                }
            }
            o.elsewhere?.let { Text(it, style = Type.small) }
        }
    }
}

/** Settings → Rules and reports: what was decided about them, what came of what they reported, and the pages with the rules. */
@Composable
fun RulesPart() {
    val context = LocalContext.current
    val trust = Trust.now
    var acts by remember { mutableStateOf<List<Act>?>(null) }
    var reports by remember { mutableStateOf<List<Report>?>(null) }
    var problem by remember { mutableStateOf<ApiError?>(null) }
    LaunchedEffect(trust.news) {
        try {
            acts = Beetle.api.get("/api/trust/acts").decode<Acts>().items
            reports = Beetle.api.get("/api/reports").decode<Reports>().items
            problem = null
            if (trust.now == null) trust.read()
            if ((trust.now?.news?.acts ?: 0) > 0) trust.seen("acts")
            if ((trust.now?.news?.reports ?: 0) > 0) trust.seen("reports")
        } catch (e: ApiError) { problem = e }
    }
    problem?.let { Failed(it, Modifier.padding(top = 14.dp)) }
    acts?.takeIf { it.isNotEmpty() }?.let { all ->
        SectionLabel("Decisions")
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) { all.forEach { a -> ActCard(a) { now -> acts = acts?.map { if (it.id == now.id) now else it } } } }
    }
    SectionLabel("What you reported")
    val said = reports
    if (said == null) { if (problem == null) Lines(1) } else if (said.isEmpty()) Hint("You haven’t reported anything.", first = true)
    else Column(verticalArrangement = Arrangement.spacedBy(10.dp)) { said.forEach { r -> ReportCard(r) { now -> reports = reports?.map { if (it.id == now.id) now else it } } } }
    SectionLabel("Our pages")
    Card {
        listOf("Terms" to "/terms", "Rules" to "/rules", "Privacy" to "/privacy", "Report something" to "/report").let { l -> l.forEach { (title, to) -> ListRow(title, chevron = true, divider = to != l.last().second) { openIt(context, to) } } }
    }
    trust.now?.contact?.abuse?.takeIf { it.isNotBlank() }?.let { Linked("Write to us: [mail]".replace("[mail]", "[$it]"), mapOf(it to "mailto:$it"), Modifier.padding(start = 4.dp, top = 10.dp), Type.small) }
    Spacer(Modifier.height(24.dp))
}

private val HOW = mapOf("arrived" to "We have it", "looking" to "We’re looking at it", "done" to "Settled")

@Composable
private fun ReportCard(r: Report, took: (Report) -> Unit) {
    var typing by remember(r.id) { mutableStateOf(false) }
    var words by remember(r.id) { mutableStateOf("") }
    Card {
        Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(listOf(r.about.name, r.kind.label).filter { it.isNotBlank() }.joinToString(": "), style = Type.label)
            Text(listOf(HOW[r.state] ?: "", longDay(r.at), r.no).filter { it.isNotBlank() }.joinToString(" · "), style = Type.small)
            r.result?.let { c -> Text(c.text, style = Type.body); if (c.words.isNotBlank()) Text(c.words, style = Type.body) }
            if (r.again.open && !typing) r.again.text?.let { Text(it, style = Type.small); Button("Look again", { typing = true }, look = Look.Secondary) }
            if (typing) {
                Input(words, { words = it.take(3000) }, "", lines = 3, label = r.again.text, keyboard = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences))
                Do("Send", look = Look.Primary, enabled = words.isNotBlank()) { took(Beetle.api.post("/api/reports/${Api.enc(r.id)}/again", json("words" to words.trim())).decode<OneReport>().report); typing = false }
            }
        }
    }
}

// ---------- the small cards ----------

/** A change of the terms that is coming, or the reminder: one at a time, in the list, and in nobody's way. */
@Composable
fun TrustCard(modifier: Modifier = Modifier) {
    val context = LocalContext.current
    val trust = Trust.now
    val now = trust.now ?: return
    val coming = now.coming
    val remind = now.remind
    if (coming == null && remind == null) return
    Column(modifier.padding(horizontal = 14.dp, vertical = 8.dp).fillMaxWidth().clip(Shapes.container).background(Ui.muted).padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        if (coming != null) {
            coming.items.forEach { c ->
                Text(c.title, style = Type.label, modifier = Modifier.semantics { heading() })
                if (c.changes.isNotEmpty()) Text(coming.text, style = Type.small)
                c.changes.forEach { Text("• $it", style = Type.small.copy(color = Ui.secondary)) }
                Linked("[${coming.read}]", mapOf(coming.read to c.url), style = Type.small)
            }
            Text(coming.after, style = Type.small)
            Do(coming.button, Modifier.padding(top = 6.dp)) { trust.seen("coming") }
        } else if (remind != null) {
            Text(remind.title, style = Type.label, modifier = Modifier.semantics { heading() })
            Linked(remind.text, remind.links, style = Type.small)
            Do(remind.button, Modifier.padding(top = 6.dp)) { trust.seen("remind") }
        }
    }
}
