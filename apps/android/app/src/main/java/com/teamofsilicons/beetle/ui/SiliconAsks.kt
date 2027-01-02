package com.teamofsilicons.beetle.ui

import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.border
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
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.accounts.own
import com.teamofsilicons.beetle.data.SiliconAsk
import com.teamofsilicons.beetle.data.SiliconAskWhole
import com.teamofsilicons.beetle.data.SiliconAsks
import com.teamofsilicons.beetle.data.Who
import com.teamofsilicons.beetle.data.str
import com.teamofsilicons.beetle.feel.Feel
import com.teamofsilicons.beetle.net.ApiError
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File

// A silicon asks for a new silicon (data/SiliconAsks.kt): its row among the Requests, its card on top of the chat
// with the silicon that asks, and everything the new one would be, with the answer. Every word of it is Beetle's
// or shown as plain text: nothing in it is drawn or opened.

/** The answers given on this phone, and what comes of them. */
private object Answers {
    /** Asks for the one approval Silicon Accounts may want before a silicon is made. */
    val maker by own { CreateModel(null, form = false) }
    /** Said yes to here, and where they were then: its chat opens when it is ready, unless they went on to something else. */
    private val said by own { mutableMapOf<String, Screen>() }

    /** Runs [what]; when Beetle refuses, says why. */
    suspend fun tried(what: suspend () -> Unit): Boolean = try { what(); true } catch (e: ApiError) { Told.say(e.saying); false }

    /** Yes. The silicon may have changed it after they saw it: then nothing is made, and [again] shows it as it is now. */
    suspend fun create(a: SiliconAsk, again: () -> Unit): Boolean = tried {
        try { maker.approved { SiliconAsks.create(a) } } catch (e: ApiError) { if (e.code == "changed") { SiliconAsks.load(); again() }; throw e }
        Feel.send()
        Told.say("Making ${a.wish.who.label}. Its chat opens when it is ready.")
    }

    /** The page it was said on has closed: where they are now is where they wait for it. */
    fun awaits(a: SiliconAsk, nav: Nav) { said[a.id] = nav.top; SiliconAsks.load() }

    fun finished(a: SiliconAsk, nav: Nav) {
        if (!a.over) return
        val from = said.remove(a.id) ?: return
        val h = a.made?.handle?.takeIf { it.isNotBlank() } ?: return
        if (a.stopped) { Told.say("${a.title}. ${a.says}", "Open") { nav.openSilicon("s:$h", unfinished = true) }; return }
        Beetle.scope.launch {
            Beetle.repo.loadRail()
            launch { Beetle.repo.loadSilicons() }
            val name = a.who.label
            if (Beetle.inFront && nav.top == from) { Feel.receive(); Told.say("$name is live. Say hello."); nav.openChat("s:$h") }
            else Told.say("$name is live.", "Open") { nav.openChat("s:$h") }
        }
    }

    /** The form people make silicons with, filled in with it. */
    suspend fun change(a: SiliconAsk, nav: Nav, whole: SiliconAskWhole? = null) = tried {
        val form = (whole ?: SiliconAsks.whole(a.id).second).form ?: return@tried SiliconAsks.load()
        val file = form.str("pfp")?.let { Beetle.api.fetch(it, File(Beetle.app.cacheDir, "asked-${a.id.filter(Char::isLetterOrDigit)}")) }
        val photo = file?.let { f -> withContext(Dispatchers.IO) { f.readBytes() } }
        CreateModel.fill(form, photo, file?.let(Uri::fromFile), a.id, a.silicon.label)
        nav.go(Screen.NewSilicon(visit = System.nanoTime()))
    }

    fun allow(who: Who) { Beetle.scope.launch { tried { SiliconAsks.allow(who); Told.say("${who.label} can ask you for silicons again.") } } }
}

/** Drawn once, over every page: what was said yes to opens from here, and the approval is asked for here. */
@Composable
fun SiliconAsksHost(nav: Nav) {
    val now by SiliconAsks.now.collectAsState()
    LaunchedEffect(now) { now.items.forEach { Answers.finished(it, nav) } }
    if (now.items.isNotEmpty()) Answers.maker.approval?.let { ApprovalSheet(it, onAgain = { Answers.maker.beginApproval() }, onClose = { Answers.maker.closeApproval() }) }
}

// ---------- in the list ----------

@Composable
internal fun SiliconAskRow(a: SiliconAsk, onOpen: () -> Unit) {
    Row(Modifier.fillMaxWidth().clickable(onClick = onOpen).padding(horizontal = 18.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
        Avatar(a.silicon, size = 44.dp)
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(a.silicon.label, style = Type.label, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f).padding(end = 10.dp))
                Text(When.short(a.at), style = Type.tiny, maxLines = 1)
            }
            Text("Asks to make ${a.wish.who.label}", style = Type.small, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}

/** A silicon that can't ask any more, with the way back. */
@Composable
internal fun SiliconAskBlocked(who: Who) {
    Column(Modifier.fillMaxWidth().padding(horizontal = 18.dp, vertical = 8.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Text("${who.label} can’t ask you for silicons.", style = Type.small, textAlign = TextAlign.Center)
        Button("Allow again", { Answers.allow(who) }, look = Look.Ghost)
    }
}

// ---------- on top of the chat ----------

/** The cards of the chat with the silicon [id], when it asked for something. */
@Composable
internal fun SiliconAskCards(id: String, nav: Nav) {
    val now by SiliconAsks.now.collectAsState()
    now.cards(id).forEach { a -> androidx.compose.runtime.key(a.id) { AskCard(a, nav) } }
}

@Composable
private fun AskCard(a: SiliconAsk, nav: Nav) {
    var busy by remember { mutableStateOf(false) }
    var declining by remember { mutableStateOf(false) }
    fun run(what: suspend () -> Unit) { if (busy) return; busy = true; Beetle.scope.launch { what(); busy = false } }
    Column(Modifier.fillMaxWidth().background(Ui.background)) {
        Column(Modifier.padding(horizontal = 14.dp, vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Row(
                    Modifier.weight(1f).clip(Shapes.control).then(if (a.waits) Modifier.clickable(onClickLabel = "See all") { nav.go(Screen.SiliconAsk(a.id)) } else Modifier),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Avatar(a.who, size = 38.dp)
                    Spacer(Modifier.width(12.dp))
                    Column(Modifier.weight(1f)) {
                        Text(a.title, style = Type.label, maxLines = 2, overflow = TextOverflow.Ellipsis)
                        if (a.says.isNotBlank()) Text(a.says, style = Type.small, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    }
                }
                if (a.making) { Spacer(Modifier.width(10.dp)); Dots() }
                else if (!a.waits) {
                    Spacer(Modifier.width(8.dp))
                    val h = a.made?.handle.orEmpty()
                    if (h.isNotBlank()) Button("Open", { nav.openSilicon("s:$h", unfinished = a.state != "made") }, look = if (a.state == "made") Look.Primary else Look.Secondary)
                    else if (a.blocked) Button("Allow again", { Answers.allow(a.silicon) }, look = Look.Secondary)
                    if (a.state != "making") IconButton(Ph.X, { run { Answers.tried { SiliconAsks.close(a) } } }, tint = Ui.textMuted, label = "Close")
                }
            }
            if (a.waits) Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button("Decline", { declining = true }, Modifier.weight(1f), look = Look.Secondary, enabled = !busy)
                Button("Change first", { run { Answers.change(a, nav) } }, Modifier.weight(1.3f), look = Look.Secondary, enabled = !busy)
                Button("Create", { run { if (Answers.create(a) { nav.go(Screen.SiliconAsk(a.id)) }) Answers.awaits(a, nav) } }, Modifier.weight(1f), look = Look.Primary, enabled = !busy)
            }
        }
        Box(Modifier.fillMaxWidth().height(1.dp).background(Ui.border))
    }
    if (declining) DeclineSheet(a) { declining = false }
}

// ---------- everything it would be ----------

@Composable
fun SiliconAskScreen(id: String, nav: Nav) {
    var read by remember(id) { mutableStateOf<Pair<SiliconAsk, SiliconAskWhole>?>(null) }
    var problem by remember(id) { mutableStateOf<String?>(null) }
    var tries by remember(id) { mutableIntStateOf(0) }
    var busy by remember(id) { mutableStateOf(false) }
    var declining by remember(id) { mutableStateOf(false) }
    fun leave() { if (nav.top == Screen.SiliconAsk(id)) nav.back() }

    LaunchedEffect(id, tries) {
        problem = null
        try {
            val (a, whole) = SiliconAsks.whole(id)
            if (a.waits) { read = a to whole; return@LaunchedEffect }
            // It was answered meanwhile: there is nothing left to answer.
            val h = a.made?.handle.orEmpty()
            leave()
            if (h.isNotBlank()) nav.openSilicon("s:$h", unfinished = a.state != "made") else Told.say("${a.title}. ${a.says}")
        } catch (e: ApiError) { problem = e.saying }
    }

    Column(Modifier.fillMaxSize().background(Ui.background)) {
        val got = read
        TopBar(got?.first?.title.orEmpty(), onBack = { nav.back() })
        when {
            got != null -> {
                val (a, whole) = got
                fun run(what: suspend () -> Unit) { if (busy) return; busy = true; Beetle.scope.launch { what(); busy = false } }
                Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(18.dp), verticalArrangement = Arrangement.spacedBy(20.dp)) { Whole(a, whole) }
                Box(Modifier.fillMaxWidth().height(1.dp).background(Ui.border))
                Row(Modifier.fillMaxWidth().navigationBarsPadding().padding(horizontal = 18.dp, vertical = 12.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button("Decline", { declining = true }, Modifier.weight(1f), look = Look.Secondary, big = true, enabled = !busy)
                    Button("Change first", { run { leave(); Answers.change(a, nav, whole) } }, Modifier.weight(1.3f), look = Look.Secondary, big = true, enabled = !busy)
                    Button("Create", { run { if (Answers.create(a) { tries++ }) { leave(); Answers.awaits(a, nav) } } }, Modifier.weight(1f), look = Look.Primary, big = true, busy = busy)
                }
                if (declining) DeclineSheet(a) { done -> declining = false; if (done) leave() }
            }
            problem != null -> Empty(Ph.WarningCircle, "It can’t be read right now", problem, Modifier.padding(top = 40.dp)) { Button("Try again", { tries++ }, look = Look.Secondary) }
            else -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { Dots() }
        }
    }
}

@Composable
private fun Whole(a: SiliconAsk, whole: SiliconAskWhole) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Avatar(a.silicon, size = 44.dp)
        Spacer(Modifier.width(12.dp))
        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(a.wish.why.ifBlank { "${a.silicon.label} would like to make this silicon for you." }, style = Type.body)
            Text(a.silicon.id, style = Type.mono.copy(color = Ui.textMuted))
        }
    }
    Card(padding = androidx.compose.foundation.layout.PaddingValues(14.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Avatar(a.wish.who, size = 76.dp)
            Spacer(Modifier.width(14.dp))
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(a.wish.who.label, style = Type.heading)
                Text(a.wish.id, style = Type.mono.copy(color = Ui.textMuted))
                if (a.wish.about.isNotBlank()) Text(a.wish.about, style = Type.body.copy(color = Ui.secondary), modifier = Modifier.padding(top = 2.dp))
            }
        }
    }
    whole.parts.forEach { p ->
        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(p.title, style = Type.title, modifier = Modifier.semantics { heading() })
            if (p.note.isNotBlank()) Text(p.note, style = Type.small)
            p.items.forEachIndexed { i, item ->
                if (item.text.isEmpty()) Column {
                    Text(item.title, style = Type.body)
                    if (item.note.isNotBlank()) Text(item.note, style = Type.small)
                } else AskText(item, "${p.id}:$i", open = p.id == "instructions")
            }
        }
    }
    if (whole.note.isNotBlank()) Text(whole.note, style = Type.small.copy(color = Ui.secondary), modifier = Modifier.fillMaxWidth().clip(Shapes.container).background(Ui.muted).padding(12.dp))
}

/** A text it would be given, as it is. */
@Composable
private fun AskText(item: SiliconAskWhole.Item, key: String, open: Boolean) {
    var shown by rememberSaveable(key) { mutableStateOf(open) }
    Column(Modifier.fillMaxWidth().clip(Shapes.container).border(1.dp, Ui.border, Shapes.container)) {
        Row(
            Modifier.fillMaxWidth().clickable(role = Role.Button, onClickLabel = if (shown) "Hide" else "Show") { shown = !shown }.padding(horizontal = 14.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(Modifier.weight(1f)) {
                Text(item.title, style = Type.label)
                if (item.note.isNotBlank()) Text(item.note, style = Type.small)
            }
            PhIcon(if (shown) Ph.CaretUp else Ph.CaretDown, size = 14.dp, tint = Ui.textMuted)
        }
        if (shown) {
            Box(Modifier.fillMaxWidth().height(1.dp).background(Ui.borderSubtle))
            SelectionContainer { Text(item.text, style = Type.mono, modifier = Modifier.fillMaxWidth().heightIn(max = 320.dp).verticalScroll(rememberScrollState()).padding(14.dp)) }
        }
    }
}

// ---------- no ----------

/** No, with a reason if they like, and a way not to be asked by it again. */
@Composable
private fun DeclineSheet(a: SiliconAsk, onDone: (Boolean) -> Unit) {
    var reason by rememberSaveable { mutableStateOf("") }
    var never by rememberSaveable { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    Sheet({ onDone(false) }, title = "Decline ${a.wish.who.label}?") {
        Column(Modifier.padding(horizontal = 20.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("Tell ${a.silicon.label} why, if you like", style = Type.small.copy(color = Ui.secondary))
                Field(reason, { reason = it.take(500) }, "I have one for that already.", singleLine = false, keyboard = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences))
            }
            Row(Modifier.fillMaxWidth().clickable(role = Role.Switch) { never = !never }, verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f).padding(end = 12.dp)) {
                    Text("Don’t let ${a.silicon.label} ask again", style = Type.body)
                    Text("Everything it asked you for is declined, and it can’t ask for more silicons.", style = Type.small)
                }
                Toggle(never, { never = it })
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button("Cancel", { onDone(false) }, Modifier.weight(1f), look = Look.Secondary, big = true)
                Button("Decline", {
                    busy = true
                    Beetle.scope.launch { val ok = Answers.tried { SiliconAsks.decline(a, reason, never) }; busy = false; if (ok) onDone(true) }
                }, Modifier.weight(1f), look = Look.Primary, big = true, busy = busy)
            }
        }
    }
}

/** On the create form: who asked for what is on it, and the way to an empty one. */
@Composable
internal fun SiliconAskedFor(by: String, onEmpty: () -> Unit) {
    Row(Modifier.fillMaxWidth().padding(top = 14.dp), verticalAlignment = Alignment.CenterVertically) {
        Text("$by asked for this one. Change what you like, then create it.", style = Type.small, modifier = Modifier.weight(1f))
        Text("Start an empty one", style = Type.small.copy(color = Ui.accent), modifier = Modifier.clip(Shapes.control).clickable(role = Role.Button, onClick = onEmpty).padding(horizontal = 10.dp, vertical = 8.dp))
    }
}
