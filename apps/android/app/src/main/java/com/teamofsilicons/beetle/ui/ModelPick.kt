package com.teamofsilicons.beetle.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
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
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.data.Follower
import com.teamofsilicons.beetle.data.Followers
import com.teamofsilicons.beetle.data.HomeList
import com.teamofsilicons.beetle.data.HomeLists
import com.teamofsilicons.beetle.data.HomeModel
import com.teamofsilicons.beetle.data.HomeModels
import com.teamofsilicons.beetle.data.ModelOptions
import com.teamofsilicons.beetle.data.Thinking
import com.teamofsilicons.beetle.data.decode
import com.teamofsilicons.beetle.data.reach
import com.teamofsilicons.beetle.net.ApiError
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch

// Choosing what a mind runs on, how hard it thinks and how fast it answers, and whom that is for.
// The same in a silicon's settings and in the Advanced part of a new one.

data class Choice(val value: String, val label: String, val group: String)

/** A kind of work, which the Home decides, or one model of one account. [names]: each account's name on the Home page. */
fun modelChoices(got: HomeModels, names: Map<String, String>, value: String?, base: String?): List<Choice> {
    val kinds = got.categories.map { c -> Choice(c.id, listOfNotNull(c.title + if (c.id == base) " (default)" else "", c.first?.label).joinToString(" · "), "Let your Home pick") }
    val models = got.models.map { m -> Choice(m.address, m.title, m.account?.let { names[it] } ?: m.accountLabel ?: m.provider ?: "Models") }
    val known = (kinds + models).mapTo(HashSet()) { it.value }
    val gone = value?.takeIf { it.isNotBlank() && it !in known }?.let { listOf(Choice(it, "$it (no longer in your Home)", "")) }.orEmpty()
    return kinds + models + gone
}

/** A list to pick one from, in groups. */
@Composable
fun PickSheet(title: String, choices: List<Choice>, value: String, onDismiss: () -> Unit, more: @Composable ColumnScope.() -> Unit = {}, onPick: (String) -> Unit) {
    Sheet(onDismiss, title = title) {
        Column(Modifier.heightIn(max = 520.dp).verticalScroll(rememberScrollState())) {
            choices.forEachIndexed { i, c ->
                if (c.group.isNotEmpty() && c.group != choices.getOrNull(i - 1)?.group) Text(c.group, style = Type.small.copy(color = Ui.textMuted), modifier = Modifier.padding(start = 20.dp, top = 12.dp, bottom = 4.dp))
                val on = c.value == value
                Row(Modifier.fillMaxWidth().selectable(on, role = Role.RadioButton) { onDismiss(); if (!on) onPick(c.value) }.padding(horizontal = 20.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(c.label, style = Type.body.copy(fontWeight = FontWeight(if (on) 600 else 400)), modifier = Modifier.weight(1f))
                    if (on) PhIcon(Ph.Check, size = 18.dp, tint = Ui.accent)
                }
            }
            more()
            Spacer(Modifier.height(12.dp))
        }
    }
}

/**
 * "Thinking and speed", folded: for the few who want them, with what is set showing while it is shut.
 * [model]: the one it is pinned to; for a kind of work, [inherited] is what the Home gives it.
 */
@Composable
fun Tuning(mind: String, options: ModelOptions, model: HomeModel?, inherited: ModelOptions?, onChange: (ModelOptions) -> Unit) {
    var open by remember { mutableStateOf(false) }
    var picking by remember { mutableStateOf<String?>(null) }
    fun auto(current: String?) = if (inherited == null) "Default" else listOfNotNull("Home", current).joinToString(" · ")
    fun onOff(on: Boolean?) = on?.let { if (it) "On" else "Off" }
    val levels = Thinking.levels(model)
    val level = Choice("", auto(Thinking.LEVELS[inherited?.effort]), "")
    val speed = Choice("", auto(onOff(inherited?.fastMode)), "")

    Row(Modifier.fillMaxWidth().clickable(onClickLabel = if (open) "Hide" else "Show") { open = !open }.padding(vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        PhIcon(Ph.CaretRight, size = 14.dp, tint = Ui.textMuted, modifier = Modifier.graphicsLayer { rotationZ = if (open) 90f else 0f })
        Spacer(Modifier.width(6.dp))
        Text("Thinking and speed", style = Type.small)
        Thinking.summary(options, model).takeIf { it.isNotEmpty() }?.let { Spacer(Modifier.width(8.dp)); Badge(it, Ui.blue) }
    }
    if (open) Column(Modifier.padding(start = 20.dp)) {
        TuneRow("Thinking level", options.effort?.let { Thinking.LEVELS[it] ?: it } ?: if (levels.isEmpty()) "Unavailable" else level.label, levels.isNotEmpty() || options.effort != null) { picking = "level" }
        TuneRow("Fast mode", onOff(options.fastMode) ?: if (Thinking.fast(model)) speed.label else "Unavailable", Thinking.fast(model) || options.fastMode != null) { picking = "speed" }
    }
    when (picking) {
        "level" -> PickSheet("Thinking level · $mind", listOf(level) + levels.map { Choice(it, Thinking.LEVELS.getValue(it), "") }, options.effort.orEmpty(), { picking = null }) { onChange(options.copy(effort = it.ifEmpty { null })) }
        "speed" -> PickSheet("Fast mode · $mind", listOf(speed) + if (Thinking.fast(model)) listOf(Choice("true", "On", ""), Choice("false", "Off", "")) else emptyList(), options.fastMode?.toString().orEmpty(), { picking = null }) { onChange(options.copy(fastMode = it.toBooleanStrictOrNull())) }
    }
}

@Composable
private fun TuneRow(name: String, value: String, enabled: Boolean, onClick: () -> Unit) {
    Row(Modifier.fillMaxWidth().clickable(enabled = enabled, onClick = onClick).padding(vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(name, style = Type.body, modifier = Modifier.weight(1f))
        Text(value, style = Type.body.copy(color = if (enabled) Ui.accentStrong else Ui.textMuted))
        Spacer(Modifier.width(6.dp))
        PhIcon(Ph.CaretRight, size = 14.dp, tint = Ui.faint)
    }
}

/**
 * Whom a model change is for (web/model-scope.js). A change in one silicon's settings reaches that
 * silicon alone, which people don't expect, so this asks: only this one, or every silicon that lets
 * the Home pick. It shows who those are, and makes the Home's change right here.
 * [model]: the one picked, or null when only its thinking or speed changed.
 */
@Composable
fun ScopeSheet(handle: String, name: String, deployed: Boolean, kind: String, model: HomeModel?, options: ModelOptions, onDismiss: () -> Unit, onOne: () -> Unit, onAll: () -> Unit) {
    val scope = rememberCoroutineScope()
    var list by remember { mutableStateOf<HomeList?>(null) }
    var silicons by remember { mutableStateOf<List<Follower>>(emptyList()) }
    var problem by remember { mutableStateOf<String?>(null) }
    var all by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }

    LaunchedEffect(kind) {
        try {
            coroutineScope {
                val who = async { Beetle.api.get("/api/home/followers").decode<Followers>().silicons }
                val lists = async { Beetle.api.get("/api/home/routing").decode<HomeLists>().categories }
                silicons = who.await()
                list = lists.await().firstOrNull { it.id == kind }
                if (list == null) problem = "Your Home has no list for this kind of work."
            }
        } catch (e: ApiError) { problem = e.saying }
    }

    fun change() {
        val cat = list
        if (!all || cat == null) { onOne(); return }
        busy = true
        scope.launch {
            try {
                val saved = Beetle.api.put("/api/home/routing", cat.change(model?.address, options)).decode<HomeLists>().categories.first()
                val what = listOfNotNull(model?.title, Thinking.summary(options, model).ifEmpty { null }).joinToString(" · ").ifEmpty { "this" }
                Told.say("Your Home now uses $what for “${cat.title}” work, from each silicon’s next message.", "Undo") {
                    Beetle.scope.launch {
                        try { Beetle.api.put("/api/home/routing", cat.undo(saved)); Told.say("Your Home is as it was.") } catch (e: ApiError) { Told.say(e.saying) }
                    }
                }
                onAll()
            } catch (e: ApiError) { problem = e.saying }
            busy = false
        }
    }

    Sheet({ if (!busy) onDismiss() }, title = if (model != null) "Use ${model.title} for…" else "Change this for…") {
        Column(Modifier.heightIn(max = 520.dp).verticalScroll(rememberScrollState()).padding(horizontal = 20.dp)) {
            Whom(!all, "Only $name", if (deployed) "The others stay as they are. It changes when it restarts." else "The others stay as they are.") { all = false }
            Whom(all, "Every silicon in your Home", null, enabled = list != null) { all = true }
            Column(Modifier.padding(start = 34.dp, bottom = 8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                val cat = list
                when {
                    problem != null -> Text(problem.orEmpty(), style = Type.small.copy(color = Ui.danger))
                    cat == null -> Dots(dot = 5.dp)
                    else -> {
                        val (follow, own) = reach(silicons, kind, handle)
                        Text("Changes your Home’s “${cat.title}” list, which ${if (follow.size == 1) "only this one follows now" else "these follow"}. New silicons will too.", style = Type.small)
                        Faces(follow)
                        if (own.isNotEmpty()) {
                            Text("${if (own.size == 1) "Keeps its" else "Keep their"} own choice:", style = Type.small)
                            Faces(own)
                        }
                    }
                }
            }
        }
        Row(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Button("Cancel", onDismiss, Modifier.weight(1f), look = Look.Secondary, enabled = !busy)
            Button("Change", { change() }, Modifier.weight(1f), busy = busy)
        }
    }
}

@Composable
private fun Whom(on: Boolean, title: String, text: String?, enabled: Boolean = true, onClick: () -> Unit) {
    Row(Modifier.fillMaxWidth().selectable(on, enabled = enabled, role = Role.RadioButton, onClick = onClick).graphicsLayer { alpha = if (enabled) 1f else 0.5f }.padding(vertical = 10.dp)) {
        PhIcon(if (on) Ph.CheckCircle else Ph.Circle, size = 22.dp, tint = if (on) Ui.accent else Ui.track)
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text(title, style = Type.label)
            if (text != null) Text(text, style = Type.small)
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun Faces(list: List<Follower>) {
    FlowRow(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        list.forEach { s ->
            Row(verticalAlignment = Alignment.CenterVertically) {
                Avatar(s.who, size = 22.dp)
                Spacer(Modifier.width(6.dp))
                Text(s.who.name, style = Type.small.copy(color = Ui.ink))
            }
        }
    }
}
