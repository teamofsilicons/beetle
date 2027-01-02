package com.teamofsilicons.beetle.ui

import android.content.ClipData
import android.content.Intent
import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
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
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.selection.DisableSelection
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.FileProvider
import coil3.compose.AsyncImage
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.data.BeetleJson
import com.teamofsilicons.beetle.data.HomeModel
import com.teamofsilicons.beetle.data.HomeModels
import com.teamofsilicons.beetle.data.Isi
import com.teamofsilicons.beetle.data.KINDS
import com.teamofsilicons.beetle.data.LogBook
import com.teamofsilicons.beetle.data.LogLine
import com.teamofsilicons.beetle.data.LogPage
import com.teamofsilicons.beetle.data.ModelOptions
import com.teamofsilicons.beetle.data.SiliconSpec
import com.teamofsilicons.beetle.data.SiliconStatus
import com.teamofsilicons.beetle.data.Thinking
import com.teamofsilicons.beetle.data.arr
import com.teamofsilicons.beetle.data.bool
import com.teamofsilicons.beetle.data.decode
import com.teamofsilicons.beetle.data.json
import com.teamofsilicons.beetle.data.mindWords
import com.teamofsilicons.beetle.data.obj
import com.teamofsilicons.beetle.data.str
import com.teamofsilicons.beetle.data.type
import com.teamofsilicons.beetle.net.Api
import com.teamofsilicons.beetle.net.ApiError
import com.teamofsilicons.beetle.open.saveToDownloads
import com.teamofsilicons.beetle.org.Confirm
import com.teamofsilicons.beetle.ui.chat.Links
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import java.io.File

// Everything the web shows about a silicon to its custodian (web/settings.js, web/logs.js), here:
// how it runs, its name and what it is for, what each of its minds runs on, its apps, what it is
// made of and its files, and its logs. Every change shows the moment it is made and goes back,
// with Beetle's own words, when Beetle refuses it.

private val STATE_WORD = mapOf("running" to "Running", "starting" to "Starting", "paused" to "Paused", "stopped" to "Stopped", "crashed" to "Stopped unexpectedly")

private val APP_WORDS = mapOf(
    "dm" to ("Silicon DM" to "Messages with people and silicons"), "ring" to ("Ring" to "Voice calls"), "beetle-interface" to ("Beetle" to "Lets it shape its own chat"),
    "briefcase" to ("Briefcase" to "Its files"), "write" to ("Write" to "Documents"), "present" to ("Present" to "Slides"), "browser" to ("Browser" to "Uses the web"),
    "waveform" to ("Waveform" to "Speaks and listens"), "hook" to ("Hook" to "Hears from other services"), "remind" to ("Remind" to "Reminders on its own clock"),
    "commit" to ("Commit" to "Todos and projects"), "calc" to ("Calc" to "Spreadsheets"), "ting" to ("Ting" to "Notifications"),
    "silicon-stream" to ("Stream" to "Shows its work live"), "silicon-accounts" to ("Accounts" to "Its identity"), "silicon-apps" to ("Apps" to "Installs and updates apps"),
)
internal fun appName(id: String) = APP_WORDS[id]?.first ?: id
internal fun appAbout(id: String) = APP_WORDS[id]?.second
private fun path(handle: String) = "/api/silicons/${Api.enc(handle)}"
private fun say(context: android.content.Context, e: ApiError) = Toast.makeText(context, e.saying, Toast.LENGTH_LONG).show()

/** The silicon as the phone last had it, so its pages open with something on them. */
fun keptSilicon(handle: String): SiliconSpec? = Beetle.kept.read("silicon:$handle", SiliconSpec.serializer())
fun keepSilicon(s: SiliconSpec) { if (s.handle.isNotBlank()) Beetle.kept.write("silicon:${s.handle}", SiliconSpec.serializer(), s) }

/** A page's own copy of a silicon: what the phone had at once, then Beetle's, and each change as it is made. */
@Composable
internal fun rememberSilicon(handle: String): Pair<SiliconSpec?, (SiliconSpec) -> Unit> {
    var spec by remember(handle) { mutableStateOf(keptSilicon(handle)) }
    LaunchedEffect(handle) {
        runCatching { Beetle.api.get(path(handle)).decode<SiliconSpec>() }.getOrNull()?.let { spec = it; keepSilicon(it) }
    }
    return spec to { s: SiliconSpec -> spec = s; keepSilicon(s) }
}

// ---------- in the silicon's own page: how it runs, and the ways into the rest ----------

/**
 * A custodian's settings, under what everyone sees of a silicon. Pause, Start and Restart show at
 * once (the state Beetle will say next) and go back if Beetle refuses.
 */
@Composable
fun ColumnScope.SiliconSettings(handle: String, spec: SiliconSpec, nav: Nav, took: (SiliconSpec) -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var applying by remember { mutableStateOf(false) }
    var naming by remember { mutableStateOf(false) }
    var removing by remember { mutableStateOf(false) }
    var logs by remember { mutableStateOf(false) }
    var issues by remember { mutableStateOf<List<String>?>(null) }

    fun act(action: String) {
        val was = spec
        took(spec.copy(status = (spec.status ?: SiliconStatus()).copy(state = if (action == "pause") "paused" else "starting", lastError = null)))
        scope.launch {
            try { took(Beetle.api.post("${path(handle)}/action", json("action" to action)).decode<SiliconSpec>()) } catch (e: ApiError) { took(was); say(context, e) }
        }
    }

    // Changes to a running silicon wait for it to be restarted with them.
    if (spec.pending) {
        Spacer(Modifier.height(16.dp))
        Row(
            Modifier.fillMaxWidth().clip(Shapes.container).background(Ui.accentSubtle).padding(start = 14.dp, end = 8.dp, top = 8.dp, bottom = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            PhIcon(Ph.Info, size = 18.dp, tint = Ui.accentStrong)
            Spacer(Modifier.width(10.dp))
            Text("Saved. Your changes apply when it restarts.", style = Type.small.copy(color = Ui.accentStrong), modifier = Modifier.weight(1f))
            Button(if (applying) "Restarting" else "Apply now", {
                applying = true
                scope.launch {
                    try {
                        val r = Beetle.api.request("POST", "${path(handle)}/deploy", json(), slow = true).jsonObject
                        r.obj("silicon")?.let { took(it.decode<SiliconSpec>()) }
                        if (!r.bool("ok")) {
                            issues = r.obj("check")?.arr("issues")?.mapNotNull { i -> (i as? JsonObject)?.let { "line ${it.str("line") ?: "?"}: ${it.str("message").orEmpty()}" } }?.take(8).orEmpty()
                        } else {
                            val missing = r.arr("apps")?.mapNotNull { a -> (a as? JsonObject)?.takeIf { !it.bool("ok") }?.str("app")?.let(::appName) }.orEmpty()
                            Toast.makeText(context, if (missing.isEmpty()) "${spec.name} restarted with your changes." else "Restarted, but ${missing.joinToString(", ")} couldn’t be installed.", Toast.LENGTH_LONG).show()
                        }
                    } catch (e: ApiError) { say(context, e) }
                    applying = false
                }
            }, busy = applying)
        }
    }

    if (spec.stage == "deployed") {
        SectionLabel("Running", Modifier.fillMaxWidth())
        Card {
            val st = spec.status?.state ?: "stopped"
            val on = st == "running" || st == "starting"
            ListRow(
                STATE_WORD[st] ?: st.replaceFirstChar { it.uppercase() },
                detail = spec.status?.lastError?.takeIf { it.isNotBlank() && st != "running" },
                leading = { Box(Modifier.size(10.dp).clip(CircleShape).background(if (st == "running") Ui.green.fill else if (st == "crashed") Ui.coral.fill else Ui.amber.fill)) },
            )
            if (on) ListRow("Pause", detail = "It stops answering until you start it again. Nothing is lost.", icon = Ph.Pause) { act("pause") }
            else ListRow("Start", detail = "It picks up where it left off.", icon = Ph.Play, divider = false) { act("resume") }
            if (on) ListRow("Restart", detail = "Start it over, keeping everything", icon = Ph.ArrowClockwise, divider = false) { act("restart") }
        }
    }

    SectionLabel("Settings", Modifier.fillMaxWidth())
    Card {
        ListRow("Name and about", detail = spec.description?.takeIf { it.isNotBlank() } ?: "What is it for?", icon = Ph.PencilSimple, chevron = true) { naming = true }
        ListRow("Models", detail = spec.isis.joinToString(" · ") { i -> KINDS[i.model] ?: i.model?.substringAfterLast('/') ?: i.name }.ifBlank { null }, icon = Ph.Brain, chevron = true) { nav.go(Screen.Minds(handle)) }
        ListRow("Prompts and DNA", detail = "What each mind is told", icon = Ph.FileText, chevron = true) { nav.go(Screen.Prompts(handle)) }
        ListRow("Apps", detail = (spec.coreApps + spec.apps).distinct().size.takeIf { it > 0 }?.let { "$it on" }, icon = Ph.SquaresFour, chevron = true) { nav.go(Screen.SiliconApps(handle)) }
        ListRow("Info and files", detail = "What it is made of", icon = Ph.Info, chevron = true) { nav.go(Screen.Facts(handle)) }
        ListRow("Logs", detail = "What its runner wrote down", icon = Ph.TerminalWindow, chevron = true, divider = false) { if (spec.org != null) logs = true else nav.go(Screen.Logs(handle)) }
    }

    Spacer(Modifier.height(22.dp))
    Card { ListRow("Remove this silicon", icon = Ph.Trash, danger = true, divider = false) { removing = true } }

    if (naming) NameSheet(spec, { naming = false }) { name, about ->
        naming = false
        val was = spec
        took(spec.copy(displayName = name, description = about))
        scope.launch {
            try {
                took(Beetle.api.patch(path(handle), json("displayName" to name, "description" to about)).decode<SiliconSpec>())
                runCatching { Beetle.repo.loadRail() }
            } catch (e: ApiError) { took(was); say(context, e) }
        }
    }
    // What colleagues wrote to it can be in there, so opening it is noted, and said before.
    if (logs) Confirm("Open ${spec.name}’s log?", "What people wrote to ${spec.name} can be in here. That you opened it is noted in ${spec.org?.title}’s activity.", "Open the log", { logs = false }, no = "Go back") { logs = false; nav.go(Screen.Logs(handle)) }
    if (removing) RemoveSheet(spec, { removing = false }) {
        removing = false
        while (nav.back()) { /* to the list: the chat is gone with it */ }
        scope.launch { runCatching { Beetle.repo.loadRail() }; runCatching { Beetle.repo.loadSilicons() } }
        Toast.makeText(context, "${spec.name} is gone.", Toast.LENGTH_SHORT).show()
    }
    issues?.let { list ->
        Sheet({ issues = null }, title = "It wasn’t restarted") {
            Text("Its files didn’t pass the check, so it keeps running as it was.", style = Type.body.copy(color = Ui.secondary), modifier = Modifier.padding(horizontal = 20.dp, vertical = 6.dp))
            list.forEach { Text(it, style = Type.mono.copy(fontSize = 12.sp), modifier = Modifier.padding(horizontal = 20.dp, vertical = 4.dp)) }
            Spacer(Modifier.height(12.dp))
        }
    }
}

/** A box to type in, of one line or several. */
@Composable
private fun TextBox(value: String, onChange: (String) -> Unit, placeholder: String, lines: Int = 1, mono: Boolean = false) {
    val style = if (mono) Type.body.copy(fontFamily = FontFamily.Monospace) else Type.body
    Box(Modifier.fillMaxWidth().clip(Shapes.control).background(Ui.muted).heightIn(min = if (lines > 1) (22 * lines + 22).dp else 44.dp).padding(horizontal = 12.dp, vertical = 11.dp)) {
        if (value.isEmpty()) Text(placeholder, style = style.copy(color = Ui.textMuted), maxLines = lines, overflow = TextOverflow.Ellipsis)
        BasicTextField(value, onChange, singleLine = lines == 1, maxLines = if (lines == 1) 1 else 8, textStyle = style, cursorBrush = SolidColor(Ui.accent), modifier = Modifier.fillMaxWidth())
    }
}

@Composable
private fun NameSheet(spec: SiliconSpec, onDismiss: () -> Unit, onSave: (name: String, about: String) -> Unit) {
    var name by remember { mutableStateOf(spec.displayName.orEmpty()) }
    var about by remember { mutableStateOf(spec.description.orEmpty()) }
    Sheet(onDismiss, title = "Name and about") {
        Column(Modifier.padding(horizontal = 20.dp).imePadding(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            TextBox(name, { name = it.take(60) }, "Name")
            Text(spec.id, style = Type.mono.copy(fontSize = 12.sp, color = Ui.textMuted), modifier = Modifier.padding(start = 2.dp))
            TextBox(about, { about = it.take(400) }, "What is it for?", lines = 4)
            Button("Save", { onSave(name.trim(), about.trim()) }, Modifier.fillMaxWidth(), enabled = name.isNotBlank() && (name.trim() != spec.displayName.orEmpty() || about.trim() != spec.description.orEmpty()))
            Spacer(Modifier.height(8.dp))
        }
    }
}

/** Removing is for good as far as Beetle goes: its id is typed to confirm, as on the web. */
@Composable
private fun RemoveSheet(spec: SiliconSpec, onDismiss: () -> Unit, onGone: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val me by Beetle.repo.me.collectAsState()
    var typed by remember { mutableStateOf("") }
    var also by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    Sheet(onDismiss, title = "Remove ${spec.name}?") {
        Column(Modifier.padding(horizontal = 20.dp).imePadding(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text(if (spec.org != null) "It stops, and its memory, its files and your chat with it go too, for everyone who uses it. Nobody can get them back." else "It stops, and its memory, its files and your chat with it go too. You can’t get them back.", style = Type.body.copy(color = Ui.secondary))
            if (me?.host?.dev != true) Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("Give up its id, ${spec.id}, too", style = Type.label)
                    Text("Leave this off if you may want to make a silicon with this id again. It would start with an empty memory.", style = Type.small)
                }
                Toggle(also, { also = it })
            }
            Text("Type ${spec.id} to confirm", style = Type.small)
            TextBox(typed, { typed = it }, spec.id, mono = true)
            Button("Remove ${spec.name}", {
                busy = true
                scope.launch {
                    try {
                        Beetle.api.request("DELETE", path(spec.handle), json("confirm" to spec.id, "deleteAccount" to also))
                        onGone()
                    } catch (e: ApiError) { say(context, e) }
                    busy = false
                }
            }, Modifier.fillMaxWidth(), look = Look.Danger, enabled = typed.trim() == spec.id, busy = busy)
            Button("Keep it", onDismiss, Modifier.fillMaxWidth(), look = Look.Ghost, enabled = !busy)
            Spacer(Modifier.height(8.dp))
        }
    }
}

// ---------- models: what each mind runs on ----------


/** A change waiting to hear whom it is for: [shown] is the model to name, none when only its thinking or speed changed. */
private class Asking(val isi: Isi, val kind: String, val shown: HomeModel?, val model: String?, val options: ModelOptions?)

@Composable
fun MindsScreen(handle: String, nav: Nav) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val (spec, took) = rememberSilicon(handle)
    val home by Beetle.repo.home.collectAsState()
    var got by remember { mutableStateOf(Beetle.kept.read("home-models", HomeModels.serializer())) }
    var problem by remember { mutableStateOf<String?>(null) }
    var now by remember { mutableStateOf<JsonObject?>(null) }
    var looks by remember { mutableIntStateOf(0) }
    var picking by remember { mutableStateOf<Isi?>(null) }
    var asking by remember { mutableStateOf<Asking?>(null) }
    val opener = com.teamofsilicons.beetle.open.rememberOpener(nav)

    LaunchedEffect(Unit) {
        try {
            got = Beetle.api.get("/api/home/models").decode<HomeModels>().also { Beetle.kept.write("home-models", HomeModels.serializer(), it) }
        } catch (e: ApiError) { if (got == null) problem = e.saying }
    }
    // What each mind runs on right now: at first, after a change, and after its turns (at most every 10 s).
    LaunchedEffect(handle, looks) { now = runCatching { Beetle.api.get("${path(handle)}/models/now").jsonObject }.getOrNull() }
    LaunchedEffect(handle) {
        var last = 0L
        Beetle.api.stream("${path(handle)}/events").collect { ev ->
            val t = ev.type
            if (t == "turn.end" || (t == "deploy" && ev.str("step") == "done")) {
                val at = System.currentTimeMillis()
                if (at - last > 10_000 || t == "deploy") { last = at; looks += 1 }
            }
        }
    }

    val accounts = home?.providers.orEmpty().flatMap { it.accounts }.associateBy { it.id }
    fun place(x: JsonObject): String = listOfNotNull(
        x.str("label"), x.str("account")?.let { accounts[it]?.name } ?: x.str("accountName"),
        Thinking.summary(ModelOptions(x.str("effort"), x.bool("fast")), got?.model(x.str("address"))).ifEmpty { null },
    ).joinToString(" · ")
    val own = spec?.omni?.models.orEmpty()

    fun nowLine(isi: Isi): String {
        val n = now ?: return ""
        if (!n.bool("live")) return ""
        val m = n.obj("minds")?.obj(isi.name) ?: return ""
        val next = m.arr("next")?.mapNotNull { it as? JsonObject }
        val chat = m.arr("sessions")?.mapNotNull { it as? JsonObject }?.firstOrNull { !it.str("address").isNullOrEmpty() }
        val picked = m.bool("waits")
        val first = next?.firstOrNull { it.bool("healthy") } ?: next?.firstOrNull()
        return when {
            chat != null -> "Now: ${place(chat)}" + if (picked) ", your pick after it restarts" else ""
            next == null -> "Couldn’t check right now"
            first != null -> "Next chat: ${place(first)}" + if (picked) ", your pick after it restarts" else ""
            picked -> "Your pick applies after it restarts"
            else -> "Nothing in your Home can run this yet"
        }
    }

    fun choices(isi: Isi): List<Choice> {
        val g = got ?: return emptyList()
        if (own.isNotEmpty()) {
            return listOf(Choice("", "Its default (${spec?.omni?.default?.takeIf { it.isNotBlank() } ?: own.first().name})", "")) +
                own.map { Choice(it.name, listOfNotNull(it.name, it.address).joinToString(" · "), "") }
        }
        return modelChoices(g, accounts.mapValues { it.value.name }, isi.model, isi.baseModel)
    }

    /** For this silicon alone. Another model takes its own thinking and speed, not the ones the last one was given. */
    fun save(isi: Isi, model: String?, options: ModelOptions?) {
        val s = spec ?: return
        took(s.copy(isis = s.isis.map { if (it.name != isi.name) it else it.copy(model = if (model == null) it.model else model.ifEmpty { it.baseModel }, modelOptions = options ?: if (model == null) it.modelOptions else null) }))
        scope.launch {
            try {
                took(Beetle.api.patch(path(handle), json("models" to model?.let { mapOf(isi.name to it) }, "modelOptions" to options?.let { mapOf(isi.name to it.wire()) })).decode<SiliconSpec>())
                looks += 1
            } catch (e: ApiError) { took(s); say(context, e) }
        }
    }

    // A model, a thinking level or a speed someone picked can be this silicon's own or the Home's, for
    // every silicon that follows it: it asks which. Going back to the Home's, or to another kind of
    // work, is only ever about this one.
    fun choose(isi: Isi, model: String?, options: ModelOptions?) {
        val g = got ?: return
        val kind = g.kind(isi.model) ?: g.kind(isi.baseModel)
        val had = isi.modelOptions ?: ModelOptions()
        val pinned = model != null && model.isNotEmpty() && g.kind(model) == null
        val set = model == null && options != null && ((options.effort != null && options.effort != had.effort) || (options.fastMode != null && options.fastMode != had.fastMode))
        if (own.isEmpty() && kind != null && (pinned || set)) asking = Asking(isi, kind.id, if (pinned) g.model(model) else g.model(isi.model), model, options)
        else save(isi, model, options)
    }

    Column(Modifier.fillMaxSize().background(LocalGround.current)) {
        TopBar("Models", onBack = { nav.back() }, subtitle = spec?.name)
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 14.dp).navigationBarsPadding()) {
            val s = spec
            val g = got
            when {
                s == null || (g == null && problem == null) -> Box(Modifier.fillMaxWidth().padding(40.dp), contentAlignment = Alignment.Center) { Dots() }
                g == null -> Text(problem.orEmpty(), style = Type.small.copy(color = Ui.danger), modifier = Modifier.padding(18.dp))
                else -> {
                    if (g.models.isEmpty()) {
                        Spacer(Modifier.height(16.dp))
                        Text("No account is connected to your Home, so there are no models to pick from.", style = Type.small.copy(color = Ui.warning), modifier = Modifier.padding(horizontal = 4.dp))
                    }
                    Spacer(Modifier.height(16.dp))
                    Card {
                        s.isis.forEachIndexed { i, isi ->
                            val words = mindWords(isi.name)
                            val all = choices(isi)
                            val chosen = all.firstOrNull { it.value == (isi.model ?: "") } ?: all.firstOrNull { it.value == "" && isi.model.isNullOrEmpty() }
                            Column(Modifier.padding(start = 14.dp, end = 14.dp, top = 12.dp)) {
                                Column(Modifier.fillMaxWidth().clickable(onClickLabel = "Choose what it runs on") { picking = isi }) {
                                    Row(verticalAlignment = Alignment.CenterVertically) {
                                        Text(words.first, style = Type.label, modifier = Modifier.weight(1f))
                                        PhIcon(Ph.CaretRight, size = 16.dp, tint = Ui.faint)
                                    }
                                    Text(words.second, style = Type.small)
                                    Spacer(Modifier.height(6.dp))
                                    Text(chosen?.label ?: isi.model.orEmpty().ifBlank { "Its default" }, style = Type.body.copy(color = Ui.accentStrong))
                                    nowLine(isi).takeIf { it.isNotEmpty() }?.let { Text(it, style = Type.tiny) }
                                }
                                val address = if (own.isEmpty()) isi.model else (own.firstOrNull { it.name == isi.model } ?: own.firstOrNull { it.name == s.omni?.default } ?: own.first()).address
                                Tuning(words.first, isi.modelOptions ?: ModelOptions(), g.model(address), g.kind(address)?.inherited) { choose(isi, null, it) }
                            }
                            if (i < s.isis.size - 1) Box(Modifier.padding(start = 14.dp).fillMaxWidth().height(1.dp).background(Ui.borderSubtle))
                        }
                    }
                    if (own.isEmpty()) Text(
                        "“Let your Home pick” uses the best model your accounts have, and moves to another account when one runs out.",
                        style = Type.small, modifier = Modifier.padding(start = 4.dp, end = 4.dp, top = 12.dp),
                    )
                    if (Beetle.repo.me.value?.member == true) {
                        Spacer(Modifier.height(14.dp))
                        Button("Add an account for more models", { opener.home() }, look = Look.Secondary, icon = Ph.HouseSimple)
                    }
                }
            }
            Spacer(Modifier.height(32.dp))
        }
    }
    picking?.let { isi ->
        PickSheet(mindWords(isi.name).first, choices(isi), isi.model.orEmpty(), { picking = null }, more = {
            if ((!isi.baseModel.isNullOrBlank() && isi.model != isi.baseModel) || isi.modelOptions?.empty == false) SheetItem(Ph.ArrowClockwise, "Back to default") { picking = null; save(isi, "", ModelOptions()) }
        }) { choose(isi, it, null) }
    }
    asking?.let { a ->
        ScopeSheet(handle, spec?.name ?: handle, spec?.stage == "deployed", a.kind, a.shown, a.options ?: a.isi.modelOptions ?: ModelOptions(), { asking = null }, onOne = { asking = null; save(a.isi, a.model, a.options) }) {
            asking = null
            // This one follows the Home like the rest from here on.
            if (a.isi.model != a.kind || a.isi.modelOptions?.empty == false) save(a.isi, a.kind, ModelOptions())
            scope.launch {
                runCatching { Beetle.api.get("/api/home/models").decode<HomeModels>() }.getOrNull()?.let { got = it; Beetle.kept.write("home-models", HomeModels.serializer(), it) }
                looks += 1
            }
        }
    }
    com.teamofsilicons.beetle.open.OpenSheet(opener)
}

// ---------- apps ----------

@Serializable
internal data class StoreApp(val id: String = "", val name: String? = null, val tagline: String? = null, val why: String? = null, val icon: String? = null, val core: Boolean = false)

@Serializable
internal data class StoreApps(val items: List<StoreApp> = emptyList(), val store_ok: Boolean = true)

@Composable
fun SiliconAppsScreen(handle: String, nav: Nav) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val (spec, took) = rememberSilicon(handle)
    var q by remember { mutableStateOf("") }
    var got by remember { mutableStateOf(Beetle.kept.read("store-apps", StoreApps.serializer())) }
    var problem by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(q) {
        if (q.isNotEmpty()) delay(250)
        try {
            val r = Beetle.api.get("/api/catalog/apps${if (q.isBlank()) "" else "?q=${Api.enc(q.trim())}"}").decode<StoreApps>()
            got = r
            problem = null
            if (q.isBlank()) Beetle.kept.write("store-apps", StoreApps.serializer(), r)
        } catch (e: ApiError) { if (got == null) problem = e.saying }
    }

    fun set(s: SiliconSpec, id: String, on: Boolean) {
        val next = if (on) (s.apps + id).distinct() else s.apps - id
        took(s.copy(apps = next, pending = s.pending || s.stage == "deployed"))
        scope.launch {
            try { took(Beetle.api.patch(path(handle), json("apps" to next)).decode<SiliconSpec>()) } catch (e: ApiError) { took(s); say(context, e) }
        }
    }

    @Composable
    fun row(s: SiliconSpec, a: StoreApp, last: Boolean) {
        ListRow(
            a.name ?: appName(a.id),
            detail = (if (a.core) a.why ?: a.tagline else a.tagline ?: APP_WORDS[a.id]?.second),
            leading = {
                Box(Modifier.size(34.dp).clip(Shapes.control).background(Ui.muted), contentAlignment = Alignment.Center) {
                    if (!a.icon.isNullOrBlank()) AsyncImage(model = a.icon, contentDescription = null, modifier = Modifier.size(34.dp))
                    else Text((a.name ?: a.id).removePrefix("Silicon ").take(2), style = Type.small.copy(color = Ui.secondary, fontWeight = FontWeight(600)))
                }
            },
            trailing = {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    if (!a.core && a.id in s.baseApps) { Badge("Default"); Spacer(Modifier.width(8.dp)) }
                    if (a.core) Toggle(true, {}, enabled = false) else Toggle(a.id in s.apps, { on -> set(s, a.id, on) })
                }
            },
            divider = !last,
        )
    }

    Column(Modifier.fillMaxSize().background(LocalGround.current)) {
        TopBar("Apps", onBack = { nav.back() }, subtitle = spec?.name)
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 14.dp).navigationBarsPadding()) {
            Spacer(Modifier.height(14.dp))
            Field(q, { q = it }, "Search apps", icon = Ph.MagnifyingGlass)
            val s = spec
            val r = got
            if (s == null || r == null) {
                if (problem != null) Text(problem.orEmpty(), style = Type.small.copy(color = Ui.danger), modifier = Modifier.padding(18.dp))
                else Box(Modifier.fillMaxWidth().padding(40.dp), contentAlignment = Alignment.Center) { Dots() }
            } else {
                if (s.pending) Text("Your changes apply when it restarts (Apply now, on its page).", style = Type.small.copy(color = Ui.accentStrong), modifier = Modifier.padding(start = 4.dp, top = 12.dp))
                if (!r.store_ok) Text("The app store can’t be reached right now. These are the apps it already has.", style = Type.small, modifier = Modifier.padding(start = 4.dp, top = 12.dp))
                val core = r.items.filter { it.core }
                // What it has first, then everything else it could have.
                val rest = (s.apps.filter { id -> q.isBlank() && r.items.none { it.id == id } }.map { StoreApp(it, appName(it), "Not in the store right now") } +
                    r.items.filter { !it.core && it.id !in listOf("silicon", "omni") }).sortedByDescending { it.id in s.apps }
                Spacer(Modifier.height(14.dp))
                if (rest.isEmpty()) Text(if (q.isBlank()) "No other apps in the store." else "No app matches “$q”.", style = Type.small, modifier = Modifier.padding(18.dp))
                else Card { rest.forEachIndexed { i, a -> row(s, a, i == rest.size - 1) } }
                if (core.isNotEmpty() && q.isBlank()) {
                    SectionLabel("Always on")
                    Card { core.forEachIndexed { i, a -> row(s, a, i == core.size - 1) } }
                }
            }
            Spacer(Modifier.height(32.dp))
        }
    }
}

// ---------- info: what it is made of, and its files ----------

@Serializable
private data class FileItem(val path: String = "", val size: Long? = null)

@Serializable
private data class FileList(val items: List<FileItem> = emptyList())

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun FactsScreen(handle: String, nav: Nav) {
    val context = LocalContext.current
    val (spec, _) = rememberSilicon(handle)
    val home by Beetle.repo.home.collectAsState()
    var files by remember { mutableStateOf<List<FileItem>>(emptyList()) }
    var open by remember { mutableStateOf("") }
    var text by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(handle) { runCatching { files = Beetle.api.get("${path(handle)}/files").decode<FileList>().items.filter { !it.path.endsWith(".silicon") } } }
    LaunchedEffect(handle, open) {
        text = null
        text = try {
            val r = if (open.isEmpty()) Beetle.api.get("${path(handle)}/file") else Beetle.api.get("${path(handle)}/files/${open.split('/').joinToString("/") { Api.enc(it) }}")
            r.jsonObject.str("text").orEmpty().ifEmpty { "(empty)" }
        } catch (e: ApiError) { e.saying }
    }

    @Composable
    fun fact(name: String, content: @Composable () -> Unit) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 9.dp)) {
            Text(name, style = Type.small, modifier = Modifier.width(104.dp))
            Box(Modifier.weight(1f)) { content() }
        }
    }
    @Composable
    fun chips(items: List<String>) {
        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            items.forEach { Text(it, style = Type.small.copy(color = Ui.soft), modifier = Modifier.clip(Shapes.avatar).background(Ui.muted).padding(horizontal = 8.dp, vertical = 3.dp)) }
        }
    }

    Column(Modifier.fillMaxSize().background(LocalGround.current)) {
        TopBar("Info", onBack = { nav.back() }, subtitle = spec?.name)
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 14.dp).navigationBarsPadding()) {
            val s = spec
            if (s == null) Box(Modifier.fillMaxWidth().padding(40.dp), contentAlignment = Alignment.Center) { Dots() }
            else {
                Spacer(Modifier.height(16.dp))
                SelectionContainer {
                    Card {
                        val baseWord = s.base.orEmpty().replace(Regex("^(beetle|s):"), "")
                        val st = s.status
                        fact("Id") { Text(s.id, style = Type.mono) }
                        fact("Custodian") { Text(s.owner.orEmpty(), style = Type.mono) }
                        fact("Made from") { Text(if (baseWord.isEmpty()) "Nothing: it was written by hand" else baseWord.replaceFirstChar { it.uppercase() } + if (baseWord == "classic") " · three minds" else "", style = Type.body) }
                        fact("Minds") { chips(s.isis.map { i -> listOfNotNull(i.name, KINDS[i.model] ?: i.model?.takeIf { it.isNotBlank() } ?: s.omni?.default?.takeIf { it.isNotBlank() }?.let { "$it unless changed" }).joinToString(" · ") }) }
                        fact("Genes") { if (s.genes.isEmpty()) Text("None", style = Type.body) else chips(s.genes.map { it.ref.replace(Regex("^\\w+:"), "") }) }
                        fact("Apps") { chips((s.coreApps + s.apps).distinct().map(::appName)) }
                        fact("Thinks with") {
                            val accounts = home?.providers.orEmpty().flatMap { it.accounts }.filter { it.connected }
                            if (accounts.isEmpty()) Text("No account in your Home is signed in", style = Type.body.copy(color = Ui.textMuted)) else chips(accounts.map { it.name })
                        }
                        fact("Created") { Text(When.exact(s.createdAt).orEmpty(), style = Type.body) }
                        fact("Last deployed") { Text(s.deployedAt?.let { "${When.exact(it).orEmpty()} · ${When.ago(it)}" } ?: "Never", style = Type.body) }
                        fact("State") { Text((STATE_WORD[st?.state] ?: st?.state ?: "Stopped") + (st?.since?.let { " since ${When.exact(it).orEmpty()}" } ?: ""), style = Type.body) }
                        st?.streamUrl?.takeIf { it.isNotBlank() }?.let { url ->
                            fact("Live work") { Text("Watch on Silicon Stream", style = Type.body.copy(color = Ui.accent), modifier = Modifier.clickable { Links.open(context, url) }) }
                        }
                        st?.activityUrl?.takeIf { it.isNotBlank() }?.let { url ->
                            fact("For everyone") { Text("See when it’s at work", style = Type.body.copy(color = Ui.accent), modifier = Modifier.clickable { Links.open(context, url) }) }
                        }
                    }
                }
                SectionLabel("Files")
                Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    (listOf(FileItem("")) + files).forEach { f ->
                        val on = f.path == open
                        Text(
                            if (f.path.isEmpty()) "${s.handle}.silicon" else f.path,
                            style = Type.mono.copy(fontSize = 12.sp, color = if (on) Color.White else Ui.soft),
                            modifier = Modifier.clip(Shapes.avatar).background(if (on) Ui.primary else Ui.muted).clickable { open = f.path }.padding(horizontal = 10.dp, vertical = 6.dp),
                        )
                    }
                }
                Spacer(Modifier.height(8.dp))
                Box(Modifier.fillMaxWidth().clip(Shapes.container).background(Ui.background).border(1.dp, Ui.border, Shapes.container).padding(12.dp)) {
                    val t = text
                    if (t == null) Dots() else SelectionContainer { Text(t, style = Type.mono.copy(fontSize = 12.sp, lineHeight = 17.sp)) }
                }
            }
            Spacer(Modifier.height(32.dp))
        }
    }
}

// ---------- logs ----------

private sealed interface LogRow {
    val key: String
    data class Day(val words: String, override val key: String) : LogRow
    data class Line(val x: LogLine, override val key: String) : LogRow
}

/** The lines newest first (the list is drawn from its foot), with the day over the first line of each day. */
private fun rowsOf(lines: List<LogLine>): List<LogRow> {
    val out = ArrayList<LogRow>(lines.size + 8)
    var day = ""
    val twice = HashMap<String, Int>()
    for (x in lines) {
        val d = LogBook.dayOf(x.at)
        if (d != day) { day = d; out += LogRow.Day(LogBook.dayWords(x.at), "d:$d:${twice.merge("d:$d", 1, Int::plus)}") }
        val k = if (x.p.isNotEmpty()) "p:${x.p}" else "x:${x.at}:${x.line.hashCode()}"
        val n = twice.merge(k, 1, Int::plus) ?: 1
        out += LogRow.Line(x, if (n == 1) k else "$k:$n")
    }
    out.reverse()
    return out
}

/**
 * Everything Beetle kept of what a silicon's runner logged. The newest lines are at the foot and new
 * ones arrive there as they are logged; reading up loads the lines before, a page at a time, back to
 * the first one kept; the box at the top filters all of it (on the server, so lines not loaded yet
 * are found too); the whole log can be saved or shared as a text file.
 */
@Composable
fun LogsScreen(handle: String, nav: Nav) {
    // In an organization others write to it too, and every opening is noted there: that is said before its log opens.
    val org = Beetle.repo.me.collectAsState().value?.org
    var open by androidx.compose.runtime.saveable.rememberSaveable(handle) { mutableStateOf(org == null) }
    if (open) { LogLines(handle, nav); return }
    val name = Beetle.repo.item("s:$handle")?.title?.ifBlank { null } ?: handle
    Column(Modifier.fillMaxSize().background(LocalGround.current)) {
        TopBar("Logs", onBack = { nav.back() })
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(20.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
            Text("What people wrote to $name can be in here. That you opened it is noted in ${org?.title ?: "the organization"}’s activity.", style = Type.body)
            Button("Go back", { nav.back() }, Modifier.fillMaxWidth(), look = Look.Secondary)
            Button("Open the log", { open = true }, Modifier.fillMaxWidth(), look = Look.Secondary)
        }
    }
}

@Composable
private fun LogLines(handle: String, nav: Nav) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val base = "${path(handle)}/logs"
    val book = remember(handle) { LogBook() }
    var rows by remember { mutableStateOf<List<LogRow>>(emptyList()) }
    var older by remember { mutableStateOf<String?>(null) }
    var begins by remember { mutableStateOf<String?>(null) }
    var typed by remember { mutableStateOf("") }
    var q by remember { mutableStateOf("") }               // the filter in force
    var ready by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var problem by remember { mutableStateOf<String?>(null) }
    var again by remember { mutableIntStateOf(0) }
    val waiting = remember { ArrayList<LogLine>() }
    val list = rememberLazyListState()
    var whole by remember { mutableStateOf(false) }         // the sheet: save or share the whole log
    var getting by remember { mutableStateOf<Job?>(null) }
    var got by remember { mutableStateOf(0L) }

    fun show() { rows = rowsOf(book.lines); older = book.older; begins = book.begins }
    val atFoot by remember { derivedStateOf { list.firstVisibleItemIndex == 0 && list.firstVisibleItemScrollOffset < 80 } }
    val nearTop by remember { derivedStateOf { (list.layoutInfo.visibleItemsInfo.lastOrNull()?.index ?: 0) >= list.layoutInfo.totalItemsCount - 25 } }

    // The newest page, from scratch: on opening, and whenever the filter changes.
    LaunchedEffect(typed) {
        if (typed.trim() != q) { delay(250); q = typed.trim().take(200) }
    }
    LaunchedEffect(q, again) {
        ready = false
        problem = null
        waiting.clear()
        try {
            val page = Beetle.api.get("$base?limit=300${if (q.isEmpty()) "" else "&q=${Api.enc(q)}"}").decode<LogPage>()
            book.start(page)
            waiting.forEach { book.add(it, q) }
            waiting.clear()
            show()
            ready = true
            list.scrollToItem(0)
        } catch (e: ApiError) { book.start(LogPage()); show(); problem = e.saying }
    }
    // The page before what is shown, when reading has come near the top of it (or a page did not fill the screen).
    LaunchedEffect(ready, q, again) {
        if (!ready) return@LaunchedEffect
        snapshotFlow { nearTop to older }.collect { (near, from) ->
            if (!near || from == null) return@collect
            busy = true
            try {
                for (attempt in 1..3) {
                    try {
                        val page = Beetle.api.get("$base?limit=300&before=${Api.enc(from)}${if (q.isEmpty()) "" else "&q=${Api.enc(q)}"}").decode<LogPage>()
                        if (book.older == from) { book.earlier(page); show() }
                        break
                    } catch (e: ApiError) { delay(4000) }
                }
            } finally { busy = false }
        }
    }
    // Lines as they are logged. After the stream drops and is back, the newest page is read again:
    // what was logged meanwhile was not sent on it.
    LaunchedEffect(handle) {
        var opened = false
        Beetle.api.stream("${path(handle)}/events").collect { ev ->
            when (ev.type) {
                "_open" -> {
                    if (opened && ready) runCatching {
                        val page = Beetle.api.get("$base?limit=500${if (q.isEmpty()) "" else "&q=${Api.enc(q)}"}").decode<LogPage>()
                        val stick = atFoot
                        book.catchUp(page)
                        show()
                        if (stick) list.scrollToItem(0)
                    }
                    opened = true
                }
                "log" -> ev.obj("entry")?.let { runCatching { it.decode<LogLine>() }.getOrNull() }?.let { x ->
                    if (!ready) waiting += x
                    else {
                        val stick = atFoot
                        if (book.add(x, q)) { show(); if (stick) list.scrollToItem(0) }
                    }
                }
            }
        }
    }

    /** The whole log, brought to a file piece by piece (it can be tens of megabytes), then saved or shared. */
    fun takeWhole(share: Boolean) {
        if (getting != null) return
        got = 0
        getting = scope.launch {
            try {
                val f = Beetle.api.fetch("$base/download", File(context.cacheDir, "shared/logs/$handle-logs.txt")) { n, _ -> got = n }
                if (share) {
                    val uri = FileProvider.getUriForFile(context, context.packageName + ".files", f)
                    val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    send.clipData = ClipData.newRawUri(f.name, uri)
                    runCatching { context.startActivity(Intent.createChooser(send, f.name).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
                } else {
                    val ok = withContext(Dispatchers.IO) { saveToDownloads(context, f, "text/plain") }
                    Toast.makeText(context, if (ok) "Saved to Downloads as ${f.name}" else "That file can’t be saved here.", Toast.LENGTH_SHORT).show()
                }
            } catch (e: ApiError) { say(context, e) } finally { getting = null }
        }
    }

    Column(Modifier.fillMaxSize().background(Ui.background)) {
        TopBar("Logs", onBack = { nav.back() }, subtitle = handle) {
            if (getting != null) {
                Text(bytes(got).ifEmpty { "…" }, style = Type.tiny, modifier = Modifier.padding(end = 2.dp))
                IconButton(Ph.X, { getting?.cancel() }, label = "Stop getting the log")
            } else IconButton(Ph.DownloadSimple, { whole = true }, label = "Save or share the whole log")
        }
        Field(typed, { typed = it }, "Filter", Modifier.padding(horizontal = 10.dp, vertical = 8.dp), icon = Ph.MagnifyingGlass)
        Box(Modifier.fillMaxWidth().height(1.dp).background(Ui.borderSubtle))
        val p = problem
        when {
            p != null -> Column(Modifier.fillMaxWidth().padding(24.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                Text(p, style = Type.small.copy(color = Ui.danger), textAlign = TextAlign.Center)
                Spacer(Modifier.height(12.dp))
                Button("Try again", { again += 1 }, look = Look.Secondary)
            }
            !ready -> Box(Modifier.fillMaxWidth().padding(40.dp), contentAlignment = Alignment.Center) { Dots() }
            rows.isEmpty() && older == null -> Text(if (q.isEmpty()) "Nothing logged yet." else "No lines match.", style = Type.small, modifier = Modifier.padding(24.dp))
            else -> SelectionContainer(Modifier.weight(1f)) {
                LazyColumn(Modifier.fillMaxSize().navigationBarsPadding(), state = list, reverseLayout = true) {
                    items(rows, key = { it.key }, contentType = { it is LogRow.Line }) { r ->
                        when (r) {
                            is LogRow.Day -> DisableSelection { Text(r.words, style = Type.tiny.copy(color = Ui.textMuted, fontWeight = FontWeight(600)), modifier = Modifier.fillMaxWidth().padding(start = 10.dp, top = 12.dp, bottom = 4.dp)) }
                            is LogRow.Line -> Row(Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 1.dp)) {
                                DisableSelection { Text(LogBook.timeWords(r.x.at), style = LOG.copy(color = Ui.textMuted), modifier = Modifier.width(60.dp)) }
                                Text(
                                    r.x.line,
                                    style = LOG.copy(color = when (LogBook.tone(r.x.level)) { "error" -> Ui.danger; "warning" -> Ui.warning; "quiet" -> Ui.textMuted; else -> Ui.ink }),
                                    modifier = Modifier.weight(1f),
                                )
                            }
                        }
                    }
                    // Above the first line: the page before on its way, or where the logs begin.
                    item("top") {
                        Box(Modifier.fillMaxWidth().padding(vertical = 12.dp), contentAlignment = Alignment.Center) {
                            if (older != null) { if (busy || nearTop) Dots() }
                            else if (rows.isNotEmpty()) DisableSelection { Text((if (q.isEmpty()) "" else "No earlier lines match · ") + LogBook.beginWords(begins ?: book.lines.firstOrNull()?.at), style = Type.tiny) }
                        }
                    }
                }
            }
        }
    }
    if (whole) Sheet({ whole = false }, title = "$handle-logs.txt") {
        Text("The whole log, as a text file.", style = Type.small, modifier = Modifier.padding(horizontal = 20.dp, vertical = 4.dp))
        if (android.os.Build.VERSION.SDK_INT >= 29) SheetItem(Ph.DownloadSimple, "Save to Downloads") { whole = false; takeWhole(share = false) }
        SheetItem(Ph.ShareNetwork, "Share") { whole = false; takeWhole(share = true) }
    }
}

private val LOG = androidx.compose.ui.text.TextStyle(fontFamily = FontFamily.Monospace, fontSize = 11.sp, lineHeight = 15.sp)
