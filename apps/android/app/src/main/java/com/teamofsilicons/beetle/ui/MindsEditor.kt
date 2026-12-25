package com.teamofsilicons.beetle.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.data.MindDna
import com.teamofsilicons.beetle.data.MindEdit
import com.teamofsilicons.beetle.data.MindView
import com.teamofsilicons.beetle.data.Part
import com.teamofsilicons.beetle.data.Side
import com.teamofsilicons.beetle.data.SiliconSpec
import com.teamofsilicons.beetle.data.decode
import com.teamofsilicons.beetle.data.fileName
import com.teamofsilicons.beetle.data.lineDiff
import com.teamofsilicons.beetle.data.mindWords
import com.teamofsilicons.beetle.data.newFilePath
import com.teamofsilicons.beetle.net.Api
import com.teamofsilicons.beetle.net.ApiError
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

// What a silicon's minds are told, to read and change (web/minds.js): the parts each one reads (its
// DNA), the text files behind them, and genes. The same editor is in a silicon's settings, where a
// change is saved as it is made, and in the Advanced part of a new one, where it stays on the form.

interface MindStore {
    val view: MindView?
    val locked: Boolean
    /** It runs already: what it wrote in its memories is its own. */
    val running: Boolean
    /** Takes one change, whole. False when Beetle refused it, which has been said by then. */
    suspend fun edit(e: MindEdit): Boolean
}

/** A silicon's own, on Beetle. One change at a time, each on what the one before it left. */
class LiveMinds(private val handle: String, private val onSaved: () -> Unit) : MindStore {
    private val at = "/api/silicons/${Api.enc(handle)}/minds"
    private val line = Mutex()
    override var view by mutableStateOf<MindView?>(null)
        private set
    var problem by mutableStateOf<String?>(null)
        private set
    override val locked: Boolean get() = view?.mode == "manual"
    override val running: Boolean get() = view?.stage == "deployed"

    suspend fun load() {
        try { view = Beetle.api.get(at).decode<MindView>(); problem = null } catch (e: ApiError) { if (view == null) problem = e.saying }
    }

    override suspend fun edit(e: MindEdit): Boolean = line.withLock { send(e, again = false) }

    private suspend fun send(e: MindEdit, again: Boolean): Boolean {
        val before = view ?: return false
        try {
            view = Beetle.api.patch(at, e.wire(before.revision)).decode<MindView>()
            onSaved()
            return true
        } catch (err: ApiError) {
            if (err.code == "changed") {
                load()
                // Another window changed another part: this change goes on top of it.
                val now = view
                if (!again && now != null && e.touches(before) == e.touches(now)) return send(e, again = true)
            }
            Told.say(err.saying)
            return false
        }
    }

    /** What waits, dropped; once nothing waits, what the last restart replaced, put back. */
    suspend fun undo() = line.withLock {
        val waits = view?.canUndo?.waiting == true
        try {
            view = Beetle.api.post("$at/undo").decode<MindView>()
            onSaved()
            Told.say(if (waits) "Your changes were dropped." else "What it had before is back. It applies when it restarts.")
        } catch (e: ApiError) { Told.say(e.saying) }
    }
}

@Composable
fun PromptsScreen(handle: String, nav: Nav) {
    val scope = rememberCoroutineScope()
    val kept = remember(handle) { keptSilicon(handle) }
    val store = remember(handle) {
        LiveMinds(handle) { Beetle.scope.launch { runCatching { Beetle.api.get("/api/silicons/${Api.enc(handle)}").decode<SiliconSpec>() }.getOrNull()?.let(::keepSilicon) } }
    }
    LaunchedEffect(handle) { store.load() }
    Column(Modifier.fillMaxSize().background(Ui.canvas).imePadding()) {
        TopBar("Prompts and DNA", onBack = { nav.back() }, subtitle = kept?.name)
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 14.dp).navigationBarsPadding()) {
            val v = store.view
            when {
                v == null && store.problem != null -> Text(store.problem.orEmpty(), style = Type.small.copy(color = Ui.danger), modifier = Modifier.padding(18.dp))
                v == null -> Box(Modifier.fillMaxWidth().padding(40.dp), contentAlignment = Alignment.Center) { Dots() }
                else -> {
                    Text(
                        "What ${kept?.name ?: "it"} is told, part by part. A mind is one of the ways it thinks; its DNA is the list it reads first.",
                        style = Type.small, modifier = Modifier.padding(start = 4.dp, end = 4.dp, top = 16.dp, bottom = 12.dp),
                    )
                    if (store.locked) Text("This silicon has a hand-written file. Edit that file on a computer to change what it reads.", style = Type.small.copy(color = Ui.accentStrong), modifier = Modifier.padding(start = 4.dp, bottom = 12.dp))
                    MindsEditor(store)
                    if (v.pending) Text("Your changes apply when it restarts (Apply now, on its page).", style = Type.small.copy(color = Ui.accentStrong), modifier = Modifier.padding(start = 4.dp, top = 14.dp))
                    v.canUndo?.takeIf { !store.locked }?.let { u ->
                        Spacer(Modifier.height(10.dp))
                        Button(if (u.waiting) "Undo my changes" else "Go back to before ${When.exact(u.at).orEmpty()}", { scope.launch { store.undo() } }, look = Look.Secondary, icon = Ph.ArrowUUpLeft)
                    }
                }
            }
            Spacer(Modifier.height(32.dp))
        }
    }
}

private val GLYPH = mapOf("file" to Ph.FileText, "words" to Ph.Quotes, "command" to Ph.TerminalWindow, "gene" to Ph.Dna)

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun MindsEditor(store: MindStore, start: String? = null) {
    val view = store.view ?: return
    val scope = rememberCoroutineScope()
    var mind by remember(start) { mutableStateOf(start ?: view.minds.firstOrNull()?.name) }
    var open by remember { mutableStateOf<String?>(null) }          // the part whose text is open: its key
    var menu by remember { mutableStateOf<Int?>(null) }
    var adding by remember { mutableStateOf<String?>(null) }        // "", what to add; then "words", "file" or "command"
    var against by remember { mutableStateOf(false) }
    var reading by remember { mutableStateOf<Pair<String, String>?>(null) }
    val typed = remember { mutableStateMapOf<String, String>() }    // text being typed, until Beetle has it

    val m = view.mind(mind)
    if (m == null) { Text("This silicon has no minds to edit here.", style = Type.small, modifier = Modifier.padding(4.dp)); return }

    suspend fun flush(path: String) {
        val text = typed[path] ?: return
        if (store.edit(MindEdit(files = mapOf(path to text))) && typed[path] == text) typed.remove(path)
    }
    // Leaving, or opening another part, keeps what was typed.
    fun flushAll() { typed.keys.toList().forEach { p -> Beetle.scope.launch { flush(p) } } }
    DisposableEffect(store) { onDispose { flushAll() } }

    fun parts(next: List<Part>, then: () -> Unit = {}) { scope.launch { if (store.edit(MindEdit(dna = mapOf(m.name to next)))) then() } }
    fun textOf(path: String) = typed[path] ?: view.file(path)?.text.orEmpty()
    fun changed(p: Part): Boolean {
        val from = p.path?.let { view.file(it)?.default }
        return if (p.kind == "file" && from != null) textOf(p.path) != from else m.defaultDna != null && m.defaultDna.none { it.key == p.key }
    }

    if (view.minds.size > 1) Row(Modifier.horizontalScroll(rememberScrollState())) {
        Segmented(view.minds.map { it.name to mindWords(it.name).first }, m.name) { flushAll(); mind = it; open = null; against = false }
    }
    Text("${mindWords(m.name).second} It reads these from top to bottom when a conversation starts.", style = Type.small, modifier = Modifier.padding(horizontal = 4.dp, vertical = 10.dp))

    val added = view.added.filter { m.name in it.minds && it.text.isNotBlank() }
    Card {
        if (added.isNotEmpty()) ListRow("How Beetle works", detail = "Beetle keeps this up to date", icon = Ph.LockSimple, chevron = true, divider = m.dna.isNotEmpty()) { reading = "How Beetle works" to added.joinToString("\n\n") { it.text } }
        m.dna.forEachIndexed { i, p ->
            val isOpen = open == p.key
            Row(
                Modifier.fillMaxWidth().clickable(enabled = p.kind != "gene", onClickLabel = if (isOpen) "Close" else "Open") { flushAll(); open = if (isOpen) null else p.key }.heightIn(min = 52.dp).padding(start = 14.dp, end = 4.dp, top = 6.dp, bottom = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                PhIcon(GLYPH[p.kind] ?: Ph.FileText, size = 20.dp, tint = Ui.secondary)
                Spacer(Modifier.width(12.dp))
                Column(Modifier.weight(1f)) {
                    Text(p.title, style = Type.body, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    val sub = when (p.kind) {
                        "file" -> listOfNotNull(p.path, view.file(p.path)?.minds?.size?.takeIf { it > 1 }?.let { "read by $it minds" }).joinToString(" · ")
                        "words" -> "Words, said right here"
                        "command" -> p.text.orEmpty()
                        else -> "Shared instructions"
                    }
                    Text(sub, style = if (p.kind == "words" || p.kind == "gene") Type.small else Type.mono.copy(fontSize = 12.sp, color = Ui.textMuted), maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                if (changed(p)) { Spacer(Modifier.width(6.dp)); Badge("Changed", Ui.blue) }
                if (!store.locked) IconButton(Ph.DotsThree, { menu = i }, tint = Ui.textMuted, label = "More for ${p.title}")
            }
            if (isOpen) Column(Modifier.fillMaxWidth().padding(start = 14.dp, end = 14.dp, bottom = 14.dp)) {
                if (p.kind == "file") FilePart(store, view, p.path.orEmpty(), typed, ::flush) else InlinePart(p, store.locked) { text ->
                    val next = if (p.kind == "words") Part.words(text) else Part.command(text)
                    parts(m.dna.mapIndexed { j, x -> if (j == i) next else x }) { open = next.key }
                }
            }
            if (i < m.dna.size - 1) Box(Modifier.padding(start = 14.dp).fillMaxWidth().height(1.dp).background(Ui.borderSubtle))
        }
    }
    if (!store.locked) FlowRow(Modifier.padding(top = 10.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Button("Add", { adding = "" }, look = Look.Secondary, icon = Ph.Plus)
        if (m.changed) {
            Button(if (against) "Hide what changed" else "See what changed", { against = !against }, look = Look.Ghost)
            Button("Reset this list", { val was = m.dna; parts(m.defaultDna.orEmpty()) { Told.say("This list is back to its default.", "Undo") { parts(was) } } }, look = Look.Ghost)
        }
    }
    if (against && m.changed) { Spacer(Modifier.height(8.dp)); DiffView(m.defaultDna.orEmpty().joinToString("\n") { lineOf(it) }, m.dna.joinToString("\n") { lineOf(it) }) }

    if (view.genes.isNotEmpty()) {
        SectionLabel("Genes: habits every mind gets")
        Card {
            view.genes.forEachIndexed { i, g ->
                ListRow(
                    g.title, detail = g.description, divider = i < view.genes.size - 1, onClick = g.text?.let { { reading = g.title to it } },
                    trailing = { Toggle(g.on, { on -> scope.launch { store.edit(MindEdit(genes = view.genes.filter { if (it.id == g.id) on else it.on }.map { it.id })) } }, enabled = !store.locked) },
                )
            }
        }
    }

    reading?.let { (title, text) ->
        Sheet({ reading = null }, title = title) {
            Column(Modifier.heightIn(max = 560.dp).verticalScroll(rememberScrollState()).padding(horizontal = 20.dp)) { Text(text, style = Type.mono.copy(fontSize = 12.sp, lineHeight = 17.sp)); Spacer(Modifier.height(12.dp)) }
        }
    }
    menu?.let { i ->
        val p = m.dna.getOrNull(i)
        if (p == null) menu = null else Sheet({ menu = null }, title = p.title) {
            fun move(to: Int) { menu = null; parts(m.dna.toMutableList().also { it.add(to, it.removeAt(i)) }) }
            if (i > 0) SheetItem(Ph.ArrowUp, "Move up") { move(i - 1) }
            if (i < m.dna.size - 1) SheetItem(Ph.ArrowDown, "Move down") { move(i + 1) }
            SheetItem(Ph.X, "Take out", danger = true) {
                menu = null
                val was = m.dna
                parts(m.dna.filterIndexed { j, _ -> j != i }) { Told.say("${p.title.take(60)} was taken out.", "Undo") { parts(was) } }
            }
        }
    }
    when (val what = adding) {
        null -> {}
        "" -> Sheet({ adding = null }, title = "Add") {
            SheetItem(Ph.Quotes, "Words", "Something it should know or do") { adding = "words" }
            SheetItem(Ph.FileText, "A file", "A new one, or one it already has") { adding = "file" }
            SheetItem(Ph.TerminalWindow, "A command", "It reads what the command answers") { adding = "command" }
        }
        "file" -> AddFile(view, m, { adding = null }) { path, fresh ->
            adding = null
            // A new file and the part that reads it go together: one without the other would be refused.
            scope.launch { if (store.edit(MindEdit(mapOf(m.name to m.dna + Part.file(path)), if (fresh) mapOf(path to "") else emptyMap()))) open = Part.file(path).key }
        }
        else -> AddInline(what, { adding = null }) { text ->
            adding = null
            parts(m.dna + if (what == "words") Part.words(text) else Part.command(text))
        }
    }
}

private fun lineOf(p: Part) = when (p.kind) { "file" -> p.path.orEmpty(); "command" -> "! ${p.text}"; "gene" -> "gene ${p.text}"; else -> p.text.orEmpty() }

/** A file's text: kept as it is typed, and saved a moment after. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun FilePart(store: MindStore, view: MindView, path: String, typed: MutableMap<String, String>, flush: suspend (String) -> Unit) {
    val f = view.file(path)
    if (f == null) { Text("This file isn’t text Beetle can show.", style = Type.small); return }
    val scope = rememberCoroutineScope()
    var against by remember(path) { mutableStateOf(false) }
    val text = typed[path] ?: f.text
    LaunchedEffect(path, typed[path]) { if (typed[path] != null) { delay(700); Beetle.scope.launch { flush(path) } } }
    TextArea(text, { typed[path] = it }, "${fileName(path)}, its text", if (f.missing) "Nothing is written here yet." else "", store.locked, min = 140, max = 360)
    val hint = listOfNotNull(
        "It writes here itself. What you save takes the place of what it wrote.".takeIf { f.kind == "memory" && store.running },
        "${f.minds.size} minds read this.".takeIf { f.minds.size > 1 },
    ).joinToString(" ")
    if (hint.isNotEmpty()) Text(hint, style = Type.small, modifier = Modifier.padding(top = 6.dp))
    if (f.default != null && text != f.default) {
        FlowRow(Modifier.padding(top = 6.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Button(if (against) "Hide what changed" else "See what changed", { against = !against }, look = Look.Ghost)
            if (!store.locked) Button("Reset", {
                typed[path] = f.default
                scope.launch { flush(path) }
                Told.say("${fileName(path)} is back to its default.", "Undo") { typed[path] = text; Beetle.scope.launch { flush(path) } }
            }, look = Look.Ghost)
        }
        if (against) DiffView(f.default, text)
    }
}

@Composable
private fun InlinePart(p: Part, locked: Boolean, onSave: (String) -> Unit) {
    var text by remember(p.key) { mutableStateOf(p.text.orEmpty()) }
    TextArea(text, { text = it }, if (p.kind == "command") "The command" else "The words", "", locked, min = if (p.kind == "command") 44 else 88, max = 240, mono = p.kind == "command")
    Row(Modifier.padding(top = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(if (p.kind == "command") "It runs each time a conversation starts, and the mind reads what it answers." else "Read exactly as written.", style = Type.small, modifier = Modifier.weight(1f))
        Spacer(Modifier.width(8.dp))
        Button("Save", { onSave(text.trim()) }, enabled = !locked && text.isNotBlank() && text.trim() != p.text)
    }
}

@Composable
private fun TextArea(value: String, onChange: (String) -> Unit, label: String, placeholder: String, locked: Boolean, min: Int, max: Int, mono: Boolean = false) {
    val style = if (mono) Type.mono else Type.body
    Box(Modifier.fillMaxWidth().clip(Shapes.control).background(Ui.muted).heightIn(min = min.dp, max = max.dp).padding(horizontal = 12.dp, vertical = 11.dp)) {
        if (value.isEmpty() && placeholder.isNotEmpty()) Text(placeholder, style = style.copy(color = Ui.faint))
        BasicTextField(
            value, onChange, readOnly = locked, textStyle = style, cursorBrush = SolidColor(Ui.accent), modifier = Modifier.fillMaxWidth().semantics { contentDescription = label },
            keyboardOptions = if (mono) KeyboardOptions(capitalization = KeyboardCapitalization.None, autoCorrectEnabled = false) else KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
        )
    }
}

@Composable
private fun AddInline(kind: String, onDismiss: () -> Unit, onAdd: (String) -> Unit) {
    var text by remember { mutableStateOf("") }
    val words = kind == "words"
    Sheet(onDismiss, title = if (words) "Add words" else "Add a command") {
        Column(Modifier.padding(horizontal = 20.dp).imePadding(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            TextArea(text, { text = it }, if (words) "What it should know or do" else "A command on its computer", if (words) "Answer in one short paragraph unless asked for more." else "date", false, min = if (words) 100 else 44, max = 240, mono = !words)
            if (!words) Text("The mind reads what it answers, each time a conversation starts.", style = Type.small)
            Button("Add", { onAdd(text.trim()) }, Modifier.fillMaxWidth(), enabled = text.isNotBlank())
        }
    }
}

@Composable
private fun AddFile(view: MindView, m: MindDna, onDismiss: () -> Unit, onAdd: (path: String, fresh: Boolean) -> Unit) {
    var name by remember { mutableStateOf("") }
    val has = m.dna.mapNotNullTo(HashSet()) { it.path }
    val others = view.files.filter { it.path !in has }
    val path = newFilePath(name)
    val problem = when (path) { null -> null; "prompts/beetle.md" -> "Beetle uses that name. Choose another."; in has -> "This mind already reads that file."; else -> null }
    Sheet(onDismiss, title = "Add a file") {
        Column(Modifier.heightIn(max = 520.dp).verticalScroll(rememberScrollState()).imePadding()) {
            Row(Modifier.padding(horizontal = 20.dp), verticalAlignment = Alignment.CenterVertically) {
                Field(name, { name = it.take(40) }, "Tone of voice", Modifier.weight(1f))
                Spacer(Modifier.width(8.dp))
                Button("Create", { path?.let { p -> onAdd(p, view.files.none { it.path == p }) } }, enabled = path != null && problem == null)
            }
            if (problem != null) Text(problem, style = Type.small.copy(color = Ui.danger), modifier = Modifier.padding(horizontal = 20.dp, vertical = 6.dp))
            if (others.isNotEmpty()) {
                Text("Or one it already has", style = Type.small, modifier = Modifier.padding(start = 20.dp, top = 16.dp, bottom = 4.dp))
                others.forEach { f -> SheetItem(Ph.FileText, fileName(f.path), f.path) { onAdd(f.path, false) } }
            }
        }
    }
}

/** What went and what came, with a little of what stayed around it. */
@Composable
private fun DiffView(before: String, after: String) {
    val rows = remember(before, after) { lineDiff(before, after) }
    Column(Modifier.fillMaxWidth().clip(Shapes.control).background(Ui.muted).heightIn(max = 320.dp).verticalScroll(rememberScrollState()).padding(vertical = 6.dp)) {
        var i = 0
        while (i < rows.size) {
            fun near(n: Int) = (maxOf(0, n - 2)..minOf(rows.size - 1, n + 2)).any { rows[it].first != Side.Same }
            if (near(i)) {
                val (side, text) = rows[i]
                val (mark, ink, tint) = when (side) { Side.Gone -> Triple("−", Ui.coral.ink, Ui.coral.tint); Side.New -> Triple("+", Ui.green.ink, Ui.green.tint); Side.Same -> Triple(" ", Ui.textMuted, Ui.muted) }
                Text("$mark $text", style = Type.mono.copy(fontSize = 12.sp, lineHeight = 17.sp, color = ink), modifier = Modifier.fillMaxWidth().background(tint).padding(horizontal = 10.dp, vertical = 1.dp).semantics { contentDescription = when (side) { Side.Gone -> "Removed: $text"; Side.New -> "Added: $text"; Side.Same -> text } })
                i++
            } else {
                var to = i
                while (to + 1 < rows.size && !near(to + 1)) to++
                Text("${to - i + 1} ${if (to == i) "line" else "lines"} the same", style = Type.tiny, modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp))
                i = to + 1
            }
        }
    }
}
