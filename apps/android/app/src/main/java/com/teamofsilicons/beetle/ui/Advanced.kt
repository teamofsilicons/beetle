package com.teamofsilicons.beetle.ui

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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.foundation.rememberScrollState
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
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.unit.dp
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.data.Blueprint
import com.teamofsilicons.beetle.data.MindEdit
import com.teamofsilicons.beetle.data.MindView
import com.teamofsilicons.beetle.data.ModelOptions
import com.teamofsilicons.beetle.data.decode
import com.teamofsilicons.beetle.data.json
import com.teamofsilicons.beetle.data.mindWords
import com.teamofsilicons.beetle.net.Api
import com.teamofsilicons.beetle.net.ApiError
import com.teamofsilicons.beetle.net.Endpoints
import kotlinx.coroutines.delay

// Everything else about a new silicon, under its name and purpose for who wants it (web/create.js):
// what each mind thinks with, what it is told, and its apps. All of it stays on the form until
// Create, and only what differs from Beetle's own defaults is sent.

/** The prompts of a silicon that doesn't exist yet: each change is looked at by Beetle, and kept on the form. */
class FormMinds(private val m: CreateModel) : MindStore {
    override val view: MindView? get() = m.blueprint?.let { m.setup.view(it) }
    override val locked = false
    override val running = false

    override suspend fun edit(e: MindEdit): Boolean {
        val bp = m.blueprint ?: return false
        val next = m.setup.edit(e, bp)
        // Looked at now, so a part Beetle can't use is refused as it is added, not once all is filled in.
        if (e.dna.isNotEmpty()) try {
            Beetle.api.post("/api/blueprint/check", json("advanced" to next.wire()))
        } catch (err: ApiError) {
            if (err.status == 400) { Told.say(err.saying); return false }
        }
        m.setup = m.setup.edit(e, bp)
        return true
    }
}

@Composable
fun AdvancedParts(m: CreateModel, bp: Blueprint) {
    val home by Beetle.repo.home.collectAsState()
    val names = home?.providers.orEmpty().flatMap { it.accounts }.associate { it.id to it.name }
    val got = m.models
    var picking by remember { mutableStateOf<String?>(null) }
    var telling by remember { mutableStateOf(m.setup.dnaChanged) }
    val store = remember(m) { FormMinds(m) }

    Part(m, "models", "What it thinks with", "It has three minds. Your Home picks each one’s model unless you do.", m.setup.modelsChanged, { m.setup = m.setup.withoutModels() }) {
        if (got == null) Box(Modifier.fillMaxWidth().padding(18.dp), contentAlignment = Alignment.Center) { Dots() }
        else Card {
            bp.minds.forEachIndexed { i, mind ->
                val set = m.setup.minds[mind.name]
                val value = set?.model ?: mind.model
                val title = mindWords(mind.name).first
                Column(Modifier.padding(start = 14.dp, end = 14.dp, top = 10.dp)) {
                    Column(Modifier.fillMaxWidth().clickable(onClickLabel = "Choose what it runs on") { picking = mind.name }) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(title, style = Type.label, modifier = Modifier.weight(1f))
                            PhIcon(Ph.CaretRight, size = 16.dp, tint = Ui.faint)
                        }
                        Text(modelChoices(got, names, value, mind.model).firstOrNull { it.value == value }?.label ?: value, style = Type.body.copy(color = Ui.accentStrong), modifier = Modifier.padding(top = 2.dp))
                    }
                    Tuning(title, set?.options ?: ModelOptions(), got.model(value), got.kind(value)?.inherited) { m.setup = m.setup.options(mind.name, it) }
                }
                if (i < bp.minds.size - 1) Box(Modifier.padding(start = 14.dp).fillMaxWidth().height(1.dp).background(Ui.borderSubtle))
            }
        }
    }

    Part(m, "dna", "Prompts and DNA", "What each mind is told. Its DNA is the list it reads first, in order.", m.setup.dnaChanged, { m.setup = m.setup.withoutDna() }) {
        if (telling || m.wrong == "dna") MindsEditor(store, m.wrongMind)
        else Card { ListRow("What each mind is told", icon = Ph.FileText, chevron = true, divider = false) { telling = true } }
    }

    val apps = m.setup.apps ?: bp.apps.default
    var adding by remember { mutableStateOf(false) }
    Part(m, "apps", "Apps", "What it can use. Messages, calls and shared files are always there.", m.setup.apps != null, { m.setup = m.setup.copy(apps = null) }) { Chips(apps, { id -> m.setup = m.setup.apps(apps - id, bp) }) { adding = true } }

    // It takes the silicon's own key, which is better pasted at a desk: the web has the page for it.
    val web = LocalUriHandler.current
    Card(Modifier.padding(top = 26.dp)) {
        ListRow("Bring one you already have", detail = "One you made before, here or somewhere else. Opens Beetle in the browser.", icon = Ph.ArrowSquareOut, divider = false) {
            runCatching { web.openUri("${Endpoints.page}/#/new") }.onFailure { Told.say("There is no browser on this phone.") }
        }
    }

    picking?.let { name ->
        val from = bp.minds.first { it.name == name }.model
        val value = m.setup.minds[name]?.model ?: from
        if (got != null) PickSheet(mindWords(name).first, modelChoices(got, names, value, from), value, { picking = null }) { m.setup = m.setup.model(name, it, bp) }
    }
    if (adding) StoreSheet(apps, bp.apps.core, { adding = false }) { m.setup = m.setup.apps(apps + it, bp) }
}

/** One part: what it is, a way back once it was changed, and Beetle's words when it was what a refusal is about. */
@Composable
private fun Part(m: CreateModel, id: String, title: String, text: String, changed: Boolean, onReset: () -> Unit, content: @Composable () -> Unit) {
    val here = remember { BringIntoViewRequester() }
    val wrong = m.wrong == id
    LaunchedEffect(wrong, m.problem) { if (wrong) { delay(80); here.bringIntoView() } }
    Column(Modifier.fillMaxWidth().padding(top = 26.dp).bringIntoViewRequester(here)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(title, style = Type.title, modifier = Modifier.weight(1f))
            if (changed) Button("Reset", { onReset(); if (wrong) m.settled() }, look = Look.Ghost)
        }
        Text(text, style = Type.small, modifier = Modifier.padding(top = 2.dp, bottom = 10.dp))
        if (wrong) Text(m.problem.orEmpty(), style = Type.small.copy(color = Ui.danger), modifier = Modifier.padding(bottom = 10.dp))
        content()
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun Chips(apps: List<String>, onDrop: (String) -> Unit, onAdd: () -> Unit) {
    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp), itemVerticalAlignment = Alignment.CenterVertically) {
        apps.forEach { id ->
            Row(Modifier.clip(Shapes.control).background(Ui.muted).padding(start = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(appName(id), style = Type.body)
                IconButton(Ph.X, { onDrop(id) }, size = 40.dp, tint = Ui.textMuted, label = "Take out ${appName(id)}")
            }
        }
        Button("Add", onAdd, look = Look.Secondary, icon = Ph.Plus)
    }
}

/** The apps it could have besides, from the store. */
@Composable
private fun StoreSheet(has: List<String>, core: List<String>, onDismiss: () -> Unit, onPick: (String) -> Unit) {
    var q by remember { mutableStateOf("") }
    var got by remember { mutableStateOf(Beetle.kept.read("store-apps", StoreApps.serializer())) }
    var problem by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(q) {
        if (q.isNotEmpty()) delay(250)
        try { got = Beetle.api.get("/api/catalog/apps${if (q.isBlank()) "" else "?q=${Api.enc(q.trim())}"}").decode<StoreApps>(); problem = null } catch (e: ApiError) { if (got == null) problem = e.saying }
    }
    Sheet(onDismiss, title = "Add an app") {
        Field(q, { q = it }, "Search apps", Modifier.padding(horizontal = 20.dp), icon = Ph.MagnifyingGlass)
        Column(Modifier.heightIn(max = 460.dp).verticalScroll(rememberScrollState()).padding(top = 8.dp)) {
            val rest = got?.items.orEmpty().filter { !it.core && it.id !in core && it.id !in has && it.id !in listOf("silicon", "omni") }
            when {
                got == null && problem != null -> Text(problem.orEmpty(), style = Type.small.copy(color = Ui.danger), modifier = Modifier.padding(20.dp))
                got == null -> Box(Modifier.fillMaxWidth().padding(24.dp), contentAlignment = Alignment.Center) { Dots() }
                rest.isEmpty() -> Text(if (q.isBlank()) "It has every app in the store." else "No app matches “$q”.", style = Type.small, modifier = Modifier.padding(20.dp))
                else -> rest.forEach { a -> SheetItem(Ph.Plus, a.name ?: appName(a.id), a.tagline ?: appAbout(a.id)) { onPick(a.id) } }
            }
        }
    }
}
