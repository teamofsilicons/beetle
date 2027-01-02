package com.teamofsilicons.beetle.trust

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Checkbox
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import com.teamofsilicons.beetle.accounts.SeatModel
import com.teamofsilicons.beetle.data.decode
import com.teamofsilicons.beetle.data.json
import com.teamofsilicons.beetle.net.ApiError
import com.teamofsilicons.beetle.org.Failed
import com.teamofsilicons.beetle.org.Lines
import com.teamofsilicons.beetle.ui.Button
import com.teamofsilicons.beetle.ui.Card
import com.teamofsilicons.beetle.ui.Input
import com.teamofsilicons.beetle.ui.Labeled
import com.teamofsilicons.beetle.ui.ListRow
import com.teamofsilicons.beetle.ui.Look
import com.teamofsilicons.beetle.ui.Shapes
import com.teamofsilicons.beetle.ui.Sheet
import com.teamofsilicons.beetle.ui.Type
import com.teamofsilicons.beetle.ui.Ui
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject

// Report (docs/trust.md, "Reporting"): what is wrong, what is sent, thanks. Beetle has every word, and says word for word what goes out.

@Serializable
data class AskedFor(val id: String = "", val label: String = "", val long: Boolean = false, val tick: Boolean = false)
/** A kind with [words] of its own shows them over the field for more, and can't be sent while that is empty. */
@Serializable
data class ReportKind(val id: String = "", val label: String = "", val about: String? = null, val help: String? = null, val asks: List<AskedFor> = emptyList(), val words: String? = null)
@Serializable
data class SentWords(val title: String = "", val text: String = "", val without: String = "")
@Serializable
data class ReportWords(val title: String = "", val text: String = "", val sent: SentWords = SentWords(), val words: String = "", val send: String = "", val cancel: String = "", val kinds: List<ReportKind> = emptyList())
@Serializable
data class Sends(val label: String = "", val value: String = "", val kind: String = "")
@Serializable
data class CanDo(val without: Boolean = false, val also: Int = 0)
@Serializable
data class Looked(val look: String = "", val sends: List<Sends> = emptyList(), val can: CanDo = CanDo(), val text: String = "")
@Serializable
data class Thanks(val title: String = "", val text: String = "", val button: String = "")
@Serializable
data class MayBlock(val id: String = "", val name: String = "", val label: String = "")
@Serializable
data class Reported(val report: Report = Report(), val thanks: Thanks = Thanks(), val block: MayBlock? = null, val help: String? = null)

/** What a report is about, as Beetle takes it. */
object About {
    fun message(chat: String, id: String) = json("type" to "message", "chat" to chat, "message" to id)
    fun one(id: String) = json("type" to if (id.startsWith("si:")) "silicon" else "person", "id" to id)
    fun group(chat: String) = json("type" to "group", "chat" to chat)
    fun invite(link: String) = json("type" to "invite", "link" to link)
}

class ReportModel(private val about: JsonObject) : SeatModel() {
    var words by mutableStateOf<ReportWords?>(null)
        private set
    var kind by mutableStateOf<ReportKind?>(null)
    var looked by mutableStateOf<Looked?>(null)
        private set
    var without by mutableStateOf(false)
        private set
    var more by mutableStateOf("")
    val asks = mutableStateMapOf<String, String>()
    var done by mutableStateOf<Reported?>(null)
        private set
    var busy by mutableStateOf(false)
        private set
    var problem by mutableStateOf<ApiError?>(null)
        private set

    init { begin() }
    fun begin() = run { words = seat.api.get("/api/reports/kinds").decode<ReportWords>() }

    private suspend fun look() { looked = seat.api.post("/api/reports/look", json("about" to about, "words" to !without, "kind" to kind?.id)).decode<Looked>() }
    fun next() = run { look() }
    fun back() { looked = null; problem = null }
    fun leaveOut(out: Boolean) { without = out; run { look() } }
    val ready: Boolean get() = kind?.asks.orEmpty().all { asks[it.id].orEmpty().isNotBlank() } && (kind?.words == null || more.isNotBlank())

    fun send() = run {
        val body = { json("look" to looked?.look, "kind" to kind?.id, "words" to more.trim(), "asks" to kind?.asks.orEmpty().associate { a -> a.id to (if (a.tick) asks[a.id] == "yes" else asks[a.id].orEmpty().trim()) }) }
        done = try { seat.api.post("/api/reports", body()).decode<Reported>() } catch (e: ApiError) { if (e.code != "look_again") throw e; look(); seat.api.post("/api/reports", body()).decode<Reported>() }
        trust.heard("report")
    }
    private val trust = Trust.now

    private fun run(work: suspend () -> Unit) {
        if (busy) return
        busy = true
        problem = null
        scope.launch { try { work() } catch (e: ApiError) { problem = e }; busy = false }
    }
}

@Composable
fun ReportSheet(about: JsonObject, onDone: () -> Unit) {
    val m = viewModel(key = "report:${remember { System.nanoTime() }}") { ReportModel(about) }
    val w = m.words
    val done = m.done
    var block by remember { mutableStateOf<MayBlock?>(null) }
    val wide = Modifier.fillMaxWidth()
    block?.let { b -> BlockSheet(b.id, b.name, onDone); return }
    Sheet(onDone, title = done?.thanks?.title ?: if (m.looked != null) w?.sent?.title else w?.title, about = if (done != null) 3 else if (m.looked != null) 2 else 1) {
        Column(wide.imePadding().padding(horizontal = 20.dp).padding(bottom = 12.dp)) {
            when {
                w == null -> m.problem.let { e -> if (e != null) Failed(e) { m.begin() } else Lines(3) }
                done != null -> {
                    Text(done.thanks.text, style = Type.body)
                    done.help?.let { Help(it) }
                    Spacer(Modifier.height(18.dp))
                    done.block?.takeIf { !Trust.now.blocked(it.id) }?.let { b -> Button(b.label, { block = b }, wide, look = Look.Secondary, big = true); Spacer(Modifier.height(8.dp)) }
                    Button(done.thanks.button, onDone, wide, big = true)
                }
                m.looked != null -> Sending(m, w, onDone)
                else -> {
                    Text(w.text, style = Type.body.copy(color = Ui.secondary), modifier = Modifier.padding(bottom = 12.dp))
                    Card { w.kinds.forEach { k -> Box(if (k == m.kind) Modifier.background(Ui.accentSubtle) else Modifier) { ListRow(k.label, detail = k.about, divider = k != w.kinds.last(), chevron = true) { m.kind = k; if (k.help == null) m.next() } } } }
                    // What helps right now comes before anything is sent.
                }
            }
        }
    }
    val help = m.kind?.help
    if (w != null && m.looked == null && done == null && help != null) Sheet({ m.kind = null }, title = m.kind!!.label) {
        Column(Modifier.padding(horizontal = 20.dp).padding(bottom = 12.dp)) {
            Help(help)
            m.problem?.let { Failed(it, Modifier.padding(top = 12.dp)) }
            Button("Go on", { m.next() }, wide.padding(top = 18.dp), big = true, busy = m.busy)
        }
    } else if (m.looked == null && done == null && w != null) m.problem?.let { e -> Sheet({ m.back() }, title = m.kind?.label ?: w.title) { Column(Modifier.padding(horizontal = 20.dp).padding(bottom = 12.dp)) { Failed(e) { m.next() } } } }
}

@Composable
private fun Help(text: String) = Text(text, style = Type.body, modifier = Modifier.fillMaxWidth().padding(top = 8.dp).clip(Shapes.container).background(Ui.amber.tint).padding(14.dp).semantics { liveRegion = LiveRegionMode.Polite })

@Composable
private fun Sending(m: ReportModel, w: ReportWords, onDone: () -> Unit) {
    val now = m.looked ?: return
    Card {
        Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            now.sends.forEach { s -> Column { Text(s.label, style = Type.small); Text(s.value, style = Type.body) } }
        }
    }
    Text(now.text.ifEmpty { w.sent.text }, style = Type.small, modifier = Modifier.padding(top = 8.dp, start = 2.dp))
    if (now.can.without || m.without) Ticked(w.sent.without, m.without) { m.leaveOut(it) }
    m.kind?.asks.orEmpty().forEach { a ->
        if (a.tick) Ticked(a.label, m.asks[a.id] == "yes") { on -> if (on) m.asks[a.id] = "yes" else m.asks.remove(a.id) }
        else Labeled(a.label) { Input(m.asks[a.id].orEmpty(), { m.asks[a.id] = it.take(2000) }, "", lines = if (a.long) 3 else 1, label = a.label) }
    }
    // Here also when the message is left out: some kinds can't be sent without these.
    val say = m.kind?.words ?: w.words
    Labeled(say) { Input(m.more, { m.more = it.take(2000) }, "", lines = 3, label = say, keyboard = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences)) }
    m.problem?.let { Failed(it, Modifier.padding(top = 12.dp)) }
    Row(Modifier.fillMaxWidth().padding(top = 18.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Button(w.cancel, onDone, Modifier.weight(1f), look = Look.Secondary, big = true, enabled = !m.busy)
        Button(w.send, { m.send() }, Modifier.weight(1f), big = true, enabled = m.ready, busy = m.busy)
    }
}

@Composable
internal fun Ticked(text: String, on: Boolean, onChange: (Boolean) -> Unit) = Row(Modifier.fillMaxWidth().padding(top = 4.dp).clip(Shapes.control).toggleable(on, role = Role.Checkbox, onValueChange = onChange).heightIn(min = 48.dp), verticalAlignment = Alignment.CenterVertically) {
    Checkbox(on, null, Modifier.padding(end = 10.dp))
    Text(text, style = Type.body, modifier = Modifier.weight(1f))
}
