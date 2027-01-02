package com.teamofsilicons.beetle.home

import androidx.compose.foundation.background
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
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import com.teamofsilicons.beetle.data.ModelOptions
import com.teamofsilicons.beetle.data.Thinking
import com.teamofsilicons.beetle.feel.Feel
import com.teamofsilicons.beetle.ui.Badge
import com.teamofsilicons.beetle.ui.Button
import com.teamofsilicons.beetle.ui.Card
import com.teamofsilicons.beetle.ui.Dots
import com.teamofsilicons.beetle.ui.Empty
import com.teamofsilicons.beetle.ui.Field
import com.teamofsilicons.beetle.ui.IconButton
import com.teamofsilicons.beetle.ui.ListRow
import com.teamofsilicons.beetle.ui.Look
import com.teamofsilicons.beetle.ui.Nav
import com.teamofsilicons.beetle.ui.Ph
import com.teamofsilicons.beetle.ui.PhIcon
import com.teamofsilicons.beetle.ui.ReorderColumn
import com.teamofsilicons.beetle.ui.Screen
import com.teamofsilicons.beetle.ui.SectionLabel
import com.teamofsilicons.beetle.ui.Shapes
import com.teamofsilicons.beetle.ui.Sheet
import com.teamofsilicons.beetle.ui.SheetItem
import com.teamofsilicons.beetle.ui.Toggle
import com.teamofsilicons.beetle.ui.TopBar
import com.teamofsilicons.beetle.ui.Tuning
import com.teamofsilicons.beetle.ui.Type
import com.teamofsilicons.beetle.ui.Ui
import kotlinx.coroutines.launch

// Which model does what, by touch. The computer shows all of it at once as a board; here every kind of work is a row
// that says what it tries, and opens a page of its own where a finger puts the models in order. What is changed is
// saved as it is made and can be undone (HomeLanes.kt).

/** The kinds of work, each with the models it tries. */
@Composable
fun HomeModelsScreen(nav: Nav) {
    val m = HomeLanes
    val scope = rememberCoroutineScope()
    LaunchedEffect(Unit) { m.read() }

    @Composable
    fun rows(lanes: List<Lane>) = Card {
        lanes.forEach { l ->
            ListRow(l.label, detail = HomeWords.tries(l.models.map { m.words(it).title }), icon = l.icon, chevron = true, divider = l != lanes.last(), trailing = if (l.custom) ({ Badge("Yours", Ui.blue) }) else null) { nav.go(Screen.HomeLane(l.id)) }
        }
    }

    Column(Modifier.fillMaxSize().background(Ui.canvas)) {
        TopBar("Which model does what", onBack = { nav.back() })
        PageBody {
            if (m.lanes.isEmpty()) {
                val p = m.problem
                if (p != null) Empty(Ph.WarningCircle, "Your lists can’t be read", p) { Button("Try again", { scope.launch { m.read() } }, look = Look.Secondary) }
                else Box(Modifier.fillMaxWidth().padding(60.dp), contentAlignment = Alignment.Center) { Dots() }
                return@PageBody
            }
            Text("Each kind of work tries its models from the top, and moves on when one runs out. Your silicons follow with their next message.", style = Type.small, modifier = Modifier.padding(start = 4.dp, end = 4.dp, top = 14.dp))
            m.newer?.let { n ->
                Column(Modifier.padding(top = 14.dp).fillMaxWidth().clip(Shapes.container).background(Ui.accentSubtle).padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text(if (n == 1) "Omni, which picks the models, has a newer list." else "Omni, which picks the models, has $n newer lists.", style = Type.body.copy(color = Ui.accentStrong))
                    Button("See what is new", { Feel.tap(); m.preview("latest") }, look = Look.Accent)
                }
            }
            if (m.models.isEmpty()) Note("Connect an account to add its models here.", Ui.amber, Modifier.padding(top = 14.dp))
            SectionLabel("Kinds of work")
            rows(m.lanes.filter { !it.family })
            val families = m.lanes.filter { it.family }
            if (families.isNotEmpty()) { SectionLabel("By maker, for silicons told to use one company’s models"); rows(families) }
            if (m.lanes.any { it.custom } || m.newer != null) {
                Spacer(Modifier.height(22.dp))
                Card { ListRow("Put every list back", detail = "Shows first what would change", icon = Ph.ArrowCounterClockwise, divider = false) { Feel.tap(); m.preview("defaults") } }
            }
        }
    }
    ResetSheet()
}

/** One kind of work: its models in the order they are tried, put in order by their handle. */
@Composable
fun HomeLaneScreen(id: String, nav: Nav) {
    val m = HomeLanes
    val scope = rememberCoroutineScope()
    val lane = m.lane(id)
    var adding by remember { mutableStateOf(false) }
    var held by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(id) { if (m.lane(id) == null) m.read() }

    Column(Modifier.fillMaxSize().background(Ui.canvas)) {
        TopBar(lane?.label ?: "Models", onBack = { nav.back() })
        PageBody {
            if (lane == null) {
                val p = m.problem
                if (p != null) Empty(Ph.WarningCircle, "It can’t be read", p) { Button("Try again", { scope.launch { m.read() } }, look = Look.Secondary) }
                else Box(Modifier.fillMaxWidth().padding(60.dp), contentAlignment = Alignment.Center) { Dots() }
                return@PageBody
            }
            Column(Modifier.padding(start = 4.dp, end = 4.dp, top = 14.dp, bottom = 12.dp)) {
                if (lane.about.isNotBlank()) Text(lane.about, style = Type.body.copy(color = Ui.secondary))
                m.orders[lane.id]?.let { Text(HomeLanes.now(it), style = Type.small, modifier = Modifier.padding(top = 4.dp)) }
            }
            Card {
                if (lane.models.isEmpty()) ListRow("Picked for you, from every account", detail = "Add a model to choose yourself.")
                ReorderColumn(lane.models, { from, to -> m.move(lane.id, lane.models[from], lane.id, to) }) { i, a, handle -> ModelRow(lane, a, i, handle) { Feel.tap(); held = a } }
                ListRow("Add a model", icon = Ph.Plus, iconTint = Ui.accent, divider = false) { Feel.tap(); adding = true }
            }
            if (lane.models.size > 1) Text("Drag a model by its handle. The one on top is tried first.", style = Type.small, modifier = Modifier.padding(horizontal = 4.dp, vertical = 10.dp))
            Spacer(Modifier.height(12.dp))
            Card(padding = androidx.compose.foundation.layout.PaddingValues(horizontal = 14.dp, vertical = 4.dp)) {
                // Levels every model of the list may have; those of the one model when there is just one.
                val one = lane.models.singleOrNull()?.let { m.model(it) }?.asPicked
                Tuning(lane.label, lane.options, one, null) { m.save(mapOf(lane.id to LaneEdit(options = it)), "Saved for ${lane.label}.") }
                Text("For every model in this list that can. Fast mode can use more of your plan.", style = Type.small, modifier = Modifier.padding(bottom = 10.dp))
            }
            if (lane.custom && lane.resettable) {
                Spacer(Modifier.height(14.dp))
                Card { ListRow("Put this list back", icon = Ph.ArrowCounterClockwise, divider = false) { Feel.tap(); m.preview("defaults", only = lane.id) } }
            }
        }
    }
    ResetSheet()
    if (adding && lane != null) AddSheet(lane) { adding = false }
    held?.let { a ->
        if (lane == null || a !in lane.models) { held = null; return@let }
        ModelSheet(lane, a) { held = null }
    }
}

@Composable
private fun ModelRow(lane: Lane, a: String, i: Int, handle: Modifier, onMore: () -> Unit) {
    val m = HomeLanes
    val w = m.words(a)
    fun to(at: Int): Boolean { m.move(lane.id, a, lane.id, at); return true }
    Column(Modifier.background(Ui.background)) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = 60.dp).padding(start = 14.dp, end = 2.dp).semantics(mergeDescendants = true) {
                contentDescription = "${w.title}, ${w.detail}, number ${i + 1} for ${lane.label}"
                customActions = listOfNotNull(
                    if (i > 0) CustomAccessibilityAction("Use first") { to(0) } else null, if (i > 0) CustomAccessibilityAction("Move up") { to(i - 1) } else null,
                    if (i < lane.models.size - 1) CustomAccessibilityAction("Move down") { to(i + 1) } else null, CustomAccessibilityAction("Take out") { m.remove(lane.id, a); true },
                )
            },
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text("${i + 1}", style = Type.small.copy(color = if (i == 0) Ui.accentStrong else Ui.textMuted, fontWeight = FontWeight(600)), modifier = Modifier.width(20.dp).clearAndSetSemantics { })
            Box(Modifier.width(26.dp)) { ProviderMark(w.provider, 20.dp) }
            Column(Modifier.weight(1f).padding(start = 8.dp, top = 8.dp, bottom = 8.dp).clearAndSetSemantics { }) { Text(w.title, style = Type.label, maxLines = 2); Text(w.detail, style = Type.small, maxLines = 2) }
            IconButton(Ph.DotsThree, onMore, size = 44.dp, tint = Ui.textMuted, label = "More for ${w.title}")
            if (lane.models.size > 1) Box(handle.size(44.dp, 52.dp).clearAndSetSemantics { }, contentAlignment = Alignment.Center) { PhIcon(Ph.DotsSixVertical, size = 22.dp, tint = Ui.faint) }
        }
        Box(Modifier.padding(start = 14.dp).fillMaxWidth().height(1.dp).background(Ui.borderSubtle))
    }
}

/** What can be done with one model of a list. */
@Composable
private fun ModelSheet(lane: Lane, a: String, onDismiss: () -> Unit) {
    val m = HomeLanes
    var copy by remember { mutableStateOf<Boolean?>(null) }
    val free = m.lanes.filter { it.id != lane.id && it.family == lane.family && a !in it.models }
    val picked = copy
    Sheet(onDismiss, title = when (picked) { null -> m.words(a).title; true -> "Also use it for"; false -> "Move it to" }) {
        Column(Modifier.heightIn(max = 480.dp).verticalScroll(rememberScrollState())) {
            if (picked != null) free.forEach { l -> SheetItem(l.icon, l.label) { onDismiss(); m.move(lane.id, a, l.id, l.models.size, copy = picked) } }
            else {
                if (lane.models.firstOrNull() != a) SheetItem(Ph.ArrowUp, "Use first") { onDismiss(); m.move(lane.id, a, lane.id, 0) }
                if (free.isNotEmpty()) {
                    SheetItem(Ph.ArrowBendUpRight, "Move to another kind of work") { copy = false }
                    SheetItem(Ph.Copy, "Also use for another kind of work") { copy = true }
                }
                SheetItem(Ph.Trash, "Take out", danger = true) { onDismiss(); m.remove(lane.id, a) }
            }
        }
    }
}

/** The models a list has not got yet, by account. */
@Composable
private fun AddSheet(lane: Lane, onDismiss: () -> Unit) {
    val m = HomeLanes
    var q by remember { mutableStateOf("") }
    val groups = m.addable(lane.id, q)
    Sheet(onDismiss, title = "Add to ${lane.label}") {
        Field(q, { q = it }, "Search models", Modifier.padding(horizontal = 20.dp), icon = Ph.MagnifyingGlass)
        Column(Modifier.heightIn(max = 480.dp).verticalScroll(rememberScrollState()).padding(horizontal = 6.dp)) {
            groups.forEach { (name, list) ->
                SectionLabel(name, Modifier.padding(start = 10.dp))
                list.forEach { a -> val w = m.words(a); ListRow(w.title, detail = w.detail, leading = { ProviderMark(w.provider, 20.dp) }, divider = false) { Feel.tick(); onDismiss(); m.add(lane.id, a) } }
            }
            if (groups.isEmpty()) Text(if (q.isBlank()) "It has every model your Home knows." else "No model matches that.", style = Type.small, modifier = Modifier.padding(16.dp))
        }
    }
}

/** Now, then after, list by list, before anything is put back. */
@Composable
private fun ResetSheet() {
    val m = HomeLanes
    val r = m.reset ?: return
    val scope = rememberCoroutineScope()
    var on by remember(r) { mutableStateOf(r.changes.filter { !(r.latest && it.yours) }.map { it.id }.toSet()) }
    var busy by remember(r) { mutableStateOf(false) }
    Sheet({ if (!busy) m.reset = null }, title = if (r.latest) "The latest lists" else if (r.only != null) "Put it back" else "Put the lists back") {
        Column(Modifier.weight(1f, fill = false).heightIn(max = 480.dp).verticalScroll(rememberScrollState()).padding(horizontal = 20.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            Text(
                if (r.latest) "Omni, which picks the models, changed what it suggests." + if (r.changes.any { it.yours }) " Lists you changed stay as they are unless you turn them on here." else ""
                else "This puts back what Omni suggests${if (r.newer) ", in its newest version" else ""}, and the usual thinking and speed.",
                style = Type.body.copy(color = Ui.secondary),
            )
            r.changes.forEach { c ->
                Column(Modifier.fillMaxWidth().clip(Shapes.container).background(Ui.canvas).padding(14.dp).alpha(if (c.id in on) 1f else 0.55f), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(c.label, style = Type.label)
                        if (c.yours) Badge("Changed by you", Ui.blue)
                        if (c.added) Badge("New", Ui.green)
                        Spacer(Modifier.weight(1f))
                        if (r.changes.size > 1) Box(Modifier.semantics(mergeDescendants = true) { contentDescription = "Change ${c.label}" }) { Toggle(c.id in on, { Feel.tick(); on = if (it) on + c.id else on - c.id }) }
                    }
                    Side("Now", c.now, c.after, gone = true)
                    Side("After", c.after, c.now, gone = false)
                }
            }
        }
        Row(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 10.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Button("Cancel", { m.reset = null }, Modifier.weight(1f), look = Look.Secondary, big = true, enabled = !busy)
            Button(if (r.latest) "Switch" else "Put back", { busy = true; scope.launch { m.apply(r, on); busy = false } }, Modifier.weight(1f), big = true, busy = busy, enabled = on.isNotEmpty())
        }
    }
}

@Composable
private fun Side(title: String, side: LaneSide, other: LaneSide, gone: Boolean) {
    Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
        Text(title, style = Type.tiny)
        if (side.models.isEmpty()) Text("Picked for you", style = Type.small)
        side.models.forEach { a ->
            val w = HomeLanes.words(a)
            val differs = a !in other.models
            Row(Modifier.semantics(mergeDescendants = true) { if (differs) contentDescription = "${w.title}, ${if (gone) "goes" else "new"}" }, verticalAlignment = Alignment.CenterVertically) {
                ProviderMark(w.provider, 15.dp)
                Text(w.title, style = Type.small.copy(color = if (!differs) Ui.ink else if (gone) Ui.danger else Ui.green.ink, textDecoration = if (differs && gone) TextDecoration.LineThrough else null), modifier = Modifier.padding(start = 8.dp))
            }
        }
        if (side.options != ModelOptions() || other.options != ModelOptions()) Text(Thinking.summary(side.options).ifEmpty { "Usual thinking and speed" }, style = Type.tiny)
    }
}
