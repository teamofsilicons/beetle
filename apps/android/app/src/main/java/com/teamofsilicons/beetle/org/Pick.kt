package com.teamofsilicons.beetle.org

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.teamofsilicons.beetle.data.SiliconSpec
import com.teamofsilicons.beetle.feel.Feel
import com.teamofsilicons.beetle.ui.Avatar
import com.teamofsilicons.beetle.ui.Button
import com.teamofsilicons.beetle.ui.Card
import com.teamofsilicons.beetle.ui.Field
import com.teamofsilicons.beetle.ui.Look
import com.teamofsilicons.beetle.ui.Ph
import com.teamofsilicons.beetle.ui.PhFill
import com.teamofsilicons.beetle.ui.PhIcon
import com.teamofsilicons.beetle.ui.Shapes
import com.teamofsilicons.beetle.ui.Sheet
import com.teamofsilicons.beetle.ui.Type
import com.teamofsilicons.beetle.ui.Ui

// Who something in an organization is for: teams and people together, in one choice (web/org-who.js). The same for who can use a
// silicon, who may see the Home and who is in a team.

@Composable
fun TeamFace(size: Dp = 38.dp) = Box(Modifier.size(size).clip(Shapes.avatar).background(Ui.muted), contentAlignment = Alignment.Center) { PhIcon(PhFill.UsersThree, size = size * 0.5f, tint = Ui.secondary, fill = true) }

/** Those of [value], by name: teams first. */
fun namesOf(value: Chosen, teams: List<Team>, people: List<Member>): List<String> =
    value.teams.mapNotNull { id -> teams.firstOrNull { it.id == id }?.name } + value.people.mapNotNull { id -> people.firstOrNull { it.uuid == id }?.title }

/** Whether every word of [q] begins one in [text] somewhere. */
internal fun found(q: String, vararg text: String?): Boolean = q.trim().lowercase().let { w -> w.isEmpty() || text.any { it?.lowercase()?.contains(w) == true } }

/** What the sheet for choosing shows: the teams and people that fit what is typed, whoever is always in first. */
class PickList(teams: List<Team>, people: List<Member>, always: (Member) -> String?, q: String) {
    val teams = teams.filter { !it.adminTeam && found(q, it.name) }
    val people = people.filter { found(q, it.title, it.handle, *it.teams.map { t -> t.name }.toTypedArray()) }.sortedWith(compareBy({ always(it) == null }, { it.title.lowercase() }))
}

/**
 * Teams and people to choose from. [always]: why somebody is in it whatever is chosen ("Owner, always"); they are shown, and
 * can't be taken out. [min]: how many there have to be. [one]: a single person.
 */
@Composable
fun PickWho(title: String, value: Chosen, teams: List<Team>, people: List<Member>, onDismiss: () -> Unit, text: String? = null, always: (Member) -> String? = { null }, done: String = "Done", min: Int = 0, one: Boolean = false, onDone: (Chosen) -> Unit) {
    val t = remember { mutableStateListOf<String>().apply { addAll(value.teams) } }
    val p = remember { mutableStateListOf<String>().apply { addAll(value.people) } }
    var q by remember { mutableStateOf("") }
    val shown = remember(teams, people, q) { PickList(teams, people, always, q) }
    Sheet(onDismiss, title = title, own = true) {
        if (text != null) Text(text, style = Type.small, modifier = Modifier.padding(horizontal = 20.dp).padding(bottom = 10.dp))
        if (teams.size + people.size > 7) Box(Modifier.padding(horizontal = 16.dp).padding(bottom = 6.dp)) { Field(q, { q = it }, if (teams.isEmpty()) "Find a person" else "Find a team or person", icon = Ph.MagnifyingGlass) }
        LazyColumn(Modifier.weight(1f, fill = false)) {
            if (shown.teams.isNotEmpty()) {
                if (people.isNotEmpty()) heading("Teams")
                items(shown.teams, key = { it.id }) { x -> PickRow({ TeamFace() }, x.name, plural(x.members.size, "person", "people"), x.id in t) { on -> if (on) t.add(x.id) else t.remove(x.id) } }
            }
            if (shown.people.isNotEmpty()) {
                if (teams.isNotEmpty()) heading("People")
                items(shown.people, key = { it.uuid }) { x ->
                    val fixed = always(x)
                    PickRow({ Avatar(x.who, size = 38.dp) }, x.title, fixed ?: x.teams.joinToString(", ") { it.name }, fixed != null || x.uuid in p, fixed == null, one) { on -> if (one) p.clear(); if (on || one) p.add(x.uuid) else p.remove(x.uuid) }
                }
            }
            if (shown.teams.isEmpty() && shown.people.isEmpty()) item { Text(if (q.isBlank()) "There is nobody to choose yet." else "Nobody by that name.", style = Type.small, modifier = Modifier.padding(20.dp)) }
        }
        PickEnd(onDismiss, done, t.size + p.size >= min) { onDone(Chosen("chosen", t.toList(), p.toList())) }
    }
}

@Composable
private fun PickEnd(onDismiss: () -> Unit, done: String, can: Boolean, onDone: () -> Unit) = Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, top = 12.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
    Button("Cancel", onDismiss, Modifier.weight(1f), look = Look.Secondary, big = true)
    Button(done, onDone, Modifier.weight(1f), big = true, enabled = can)
}

/** Silicons to choose from, by handle. [fixed]: why one is in it whatever is chosen ("For everyone in Acme"). */
@Composable
fun PickSilicons(title: String, silicons: List<SiliconSpec>, value: List<String>, onDismiss: () -> Unit, fixed: (SiliconSpec) -> String? = { null }, done: String = "Done", min: Int = 0, onDone: (List<String>) -> Unit) {
    val p = remember { mutableStateListOf<String>().apply { addAll(value) } }
    var q by remember { mutableStateOf("") }
    val shown = remember(silicons, q) { silicons.filter { found(q, it.name, it.handle) } }
    Sheet(onDismiss, title = title, own = true) {
        if (silicons.size > 7) Box(Modifier.padding(horizontal = 16.dp).padding(bottom = 6.dp)) { Field(q, { q = it }, "Find a silicon", icon = Ph.MagnifyingGlass) }
        LazyColumn(Modifier.weight(1f, fill = false)) {
            items(shown, key = { it.handle }) { s ->
                val always = fixed(s)
                PickRow({ Avatar(s.who, size = 38.dp) }, s.name, always ?: s.description.orEmpty(), always != null || s.handle in p, always == null) { on -> if (on) p.add(s.handle) else p.remove(s.handle) }
            }
            if (shown.isEmpty()) item { Text(if (q.isBlank()) "There is nothing to choose yet." else "No silicon by that name.", style = Type.small, modifier = Modifier.padding(20.dp)) }
        }
        PickEnd(onDismiss, done, p.size >= min) { onDone(p.toList()) }
    }
}

private fun LazyListScope.heading(text: String) = item(key = text) { Text(text, style = Type.small, modifier = Modifier.padding(start = 20.dp, end = 20.dp, top = 10.dp, bottom = 4.dp).semantics { heading() }) }

@Composable
private fun PickRow(face: @Composable () -> Unit, name: String, about: String, on: Boolean, can: Boolean = true, one: Boolean = false, onChange: (Boolean) -> Unit) = Row(
    Modifier.fillMaxWidth().toggleable(on, enabled = can, role = if (one) Role.RadioButton else Role.Checkbox) { Feel.tap(); onChange(it) }.heightIn(min = 56.dp).padding(horizontal = 20.dp, vertical = 8.dp),
    verticalAlignment = Alignment.CenterVertically,
) {
    face()
    Spacer(Modifier.width(12.dp))
    Column(Modifier.weight(1f)) {
        Text(name, style = Type.body, maxLines = 1, overflow = TextOverflow.Ellipsis)
        if (about.isNotBlank()) Text(about, style = Type.small, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
    Mark(on, if (can) Ui.accent else Ui.faint, square = !one)
}

/** The mark of a choice: a filled one with a tick, or an empty one. */
@Composable
private fun Mark(on: Boolean, tint: Color = Ui.accent, square: Boolean = false) {
    val shape = if (square) Shapes.control else CircleShape
    Box(Modifier.padding(start = 10.dp).size(22.dp).clip(shape).background(if (on) tint else Ui.background).border(1.5.dp, if (on) tint else Ui.borderStrong, shape), contentAlignment = Alignment.Center) {
        if (on) { if (square) PhIcon(Ph.Check, size = 14.dp, tint = Color.White) else Box(Modifier.size(8.dp).clip(CircleShape).background(Color.White)) }
    }
}

/** What is chosen, each to be taken away by itself, and the button that opens the choice. */
@Composable
fun ChosenChips(value: Chosen, teams: List<Team>, people: List<Member>, modifier: Modifier = Modifier, add: String = "Add", onAdd: () -> Unit, onChange: (Chosen) -> Unit) {
    val away = LocalAway.current
    FlowRow(modifier, horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp), itemVerticalAlignment = Alignment.CenterVertically) {
        value.teams.forEach { id -> teams.firstOrNull { it.id == id }?.let { t -> ChosenChip({ TeamFace(24.dp) }, t.name, !away) { onChange(value.copy(teams = value.teams - id)) } } }
        value.people.forEach { id -> people.firstOrNull { it.uuid == id }?.let { m -> ChosenChip({ Avatar(m.who, size = 24.dp) }, m.title, !away) { onChange(value.copy(people = value.people - id)) } } }
        Button(add, onAdd, look = Look.Secondary, icon = Ph.Plus, enabled = !away)
    }
}

@Composable
private fun ChosenChip(face: @Composable () -> Unit, name: String, can: Boolean, off: () -> Unit) = Row(
    Modifier.clip(Shapes.control).background(Ui.muted).heightIn(min = 40.dp).padding(start = 8.dp), verticalAlignment = Alignment.CenterVertically,
) {
    face()
    Text(name, style = Type.label, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(start = 8.dp).weight(1f, fill = false))
    Box(Modifier.size(40.dp).clip(Shapes.control).clickable(enabled = can, role = Role.Button, onClick = off).semantics { contentDescription = "Take $name away" }, contentAlignment = Alignment.Center) { PhIcon(Ph.X, size = 14.dp, tint = Ui.textMuted) }
}

/** One question with a few answers, one below the other. */
@Composable
fun Ways(content: @Composable ColumnScope.() -> Unit) = Card { Column(Modifier.selectableGroup(), content = content) }

/** One of them: what it is, a word on it, and below it what more there is to say when it is the one. */
@Composable
fun Way(title: String, about: String? = null, on: Boolean, divider: Boolean = true, more: (@Composable ColumnScope.() -> Unit)? = null, onPick: () -> Unit) {
    Row(Modifier.fillMaxWidth().selectable(on, enabled = !LocalAway.current, role = Role.RadioButton) { Feel.tap(); onPick() }.heightIn(min = 52.dp).padding(start = 4.dp, end = 14.dp, top = 10.dp, bottom = 10.dp), verticalAlignment = Alignment.CenterVertically) {
        Mark(on)
        Column(Modifier.weight(1f).padding(start = 12.dp)) {
            Text(title, style = Type.body)
            if (about != null) Text(about, style = Type.small)
        }
    }
    if (on && more != null) Column(Modifier.padding(start = 48.dp, end = 14.dp, bottom = 14.dp), content = more)
    if (divider) Box(Modifier.padding(start = 14.dp).fillMaxWidth().heightIn(min = 1.dp, max = 1.dp).background(Ui.borderSubtle))
}
