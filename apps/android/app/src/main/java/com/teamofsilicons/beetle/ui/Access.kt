package com.teamofsilicons.beetle.ui

import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.border
import com.teamofsilicons.beetle.phone.capLabel
import com.teamofsilicons.beetle.data.PhoneCap
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.foundation.layout.Arrangement
import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.notify.InFront
import com.teamofsilicons.beetle.data.Who
import com.teamofsilicons.beetle.phone.ALWAYS
import com.teamofsilicons.beetle.phone.DENY
import com.teamofsilicons.beetle.phone.EACH
import com.teamofsilicons.beetle.phone.PermitAnswer
import com.teamofsilicons.beetle.phone.asks
import com.teamofsilicons.beetle.phone.capWords
import com.teamofsilicons.beetle.phone.choiceShown
import com.teamofsilicons.beetle.phone.choiceWords
import com.teamofsilicons.beetle.phone.choicesFor
import com.teamofsilicons.beetle.phone.limits
import com.teamofsilicons.beetle.phone.lacking
import com.teamofsilicons.beetle.phone.markShown
import com.teamofsilicons.beetle.phone.modeWords
import com.teamofsilicons.beetle.phone.ordered
import com.teamofsilicons.beetle.phone.permitAnswers
import com.teamofsilicons.beetle.phone.requestAnswers
import kotlinx.coroutines.launch

// Who may use what, as the carbon sees it: what a silicon asks for (a sheet over whatever is open),
// and each part's list in Phone tools.

fun capIcon(cap: String): String = when (cap) {
    "notify" -> Ph.Bell
    "location" -> Ph.MapPin
    "bluetooth" -> Ph.Bluetooth
    "wifi" -> Ph.WifiHigh
    "triggers" -> Ph.Lightning
    "widgets" -> Ph.SquaresFour
    "sensors" -> Ph.Pulse
    "apps" -> Ph.AppWindow
    "calendar", "reminders" -> Ph.CalendarBlank
    "contacts" -> Ph.AddressBook
    "health" -> Ph.Heartbeat
    "photos" -> Ph.Image
    "media" -> Ph.MusicNotes
    "device" -> Ph.SlidersHorizontal
    "clipboard" -> Ph.ClipboardText
    "terminal" -> Ph.TerminalWindow
    "files" -> Ph.File
    "control" -> Ph.CursorClick
    "screen" -> Ph.Desktop
    "automation" -> Ph.Lightning
    else -> Ph.DeviceMobile
}

/**
 * What a silicon wants now and what it asks to use, one at a time, oldest first. A yes tells Beetle, then
 * [setup] asks Android for what those parts still need on this phone. Swiped away is "Not now".
 * [answering] is one already answered from its notification, on its way to Beetle.
 */
@Composable
fun AccessPrompt(setup: PhoneSetup, answering: String? = null) {
    val context = LocalContext.current
    val state by Beetle.phone.state.collectAsState()
    // Answered here, with Beetle still to hear of it (or out of reach: it shows again next time).
    val aside = remember { mutableStateListOf<String>() }
    // One thing at a time: the next request waits for Android's questions about the last.
    if (setup.running || setup.asking != null) return
    // A silicon is waiting for this one right now.
    if (PermitPrompt(setup, answering)) return
    val q = state.requests.firstOrNull { it.id !in aside && it.id != answering }
    if (q == null) { if (!CommandPrompt() && !ActionPrompt()) OwedPrompt(setup); return }
    val busy = remember(q.id) { mutableStateOf(false) }
    val who = q.silicon ?: state.silicons.firstOrNull { it.handle == q.handle }?.who ?: Who(id = q.handle, name = q.handle, kind = "silicon")
    // Asked here, in front of them, so not in the shade as well (under another window its notification stays).
    InFront(q.id) { if (it) Beetle.notifier.cancelAccess(q.id) }

    fun answer(a: String) {
        if (busy.value) { aside += q.id; return }
        val yes = a == "allow" || PermitAnswer.of(a)?.yes == true
        if (yes) busy.value = true else aside += q.id
        Beetle.scope.launch {
            val caps = Beetle.phone.answerRequest(q.id, a, q.caps) { said -> if (yes) Toast.makeText(context, said, Toast.LENGTH_LONG).show() }
            busy.value = false
            if (!caps.isNullOrEmpty()) setup.run(caps)
        }
    }

    Sheet({ answer("later") }, about = q.id) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 24.dp, vertical = 8.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Avatar(who, size = 56.dp)
            Spacer(Modifier.height(16.dp))
            // Who would like to use what, and below it where and why: the reason is the silicon's own word.
            Text(q.title?.ifBlank { null } ?: q.says ?: asks(who.label, q.caps, q.why), style = Type.heading, textAlign = TextAlign.Center)
            q.text?.takeIf { it.isNotBlank() && !q.title.isNullOrBlank() }?.let { Spacer(Modifier.height(8.dp)); Text(it, style = Type.body.copy(color = Ui.secondary), textAlign = TextAlign.Center) }
            ownerOf(q.handle)?.let { Text("${who.label} belongs to $it.", style = Type.body.copy(color = Ui.secondary), textAlign = TextAlign.Center, modifier = Modifier.padding(top = 4.dp)) }
            Parts(q.caps, state.caps)
            // What Android leaves of it, where that is less than it sounds.
            val less = if (q.source == null || q.source.id == state.here) ordered(q.caps).mapNotNull(::limits).singleOrNull() else null
            if (less != null) {
                Spacer(Modifier.height(10.dp))
                Text(less, style = Type.small, textAlign = TextAlign.Center)
            }
            Spacer(Modifier.height(20.dp))
            // Some parts of a computer can only be allowed at it: an Allow here would do nothing.
            val there = q.caps.isNotEmpty() && q.caps.all { it in q.onlyThere }
            if (there) Text("Open Beetle on ${q.source?.name?.ifBlank { null } ?: "that computer"} to allow it.", style = Type.body.copy(color = Ui.secondary), textAlign = TextAlign.Center, modifier = Modifier.padding(bottom = 12.dp))
            else if (!state.choosing) Button("Allow", { answer("allow") }, Modifier.fillMaxWidth(), look = Look.Accent, big = true, busy = busy.value)
            if (state.choosing) {
                Answers(requestAnswers(q.caps).filter { !it.yes || !there }, busy.value) { a ->
                    answer(a.id)
                    val what = if (q.caps.size == 1) TO_USE[q.caps[0]] ?: "that" else "those"
                    Told.say(when (a) { PermitAnswer.Each -> "${who.label} asks you each time."; PermitAnswer.Deny -> "OK. ${who.label} can’t use $what. You can change that in Devices."; else -> "${who.label} can use $what now." })
                }
                Spacer(Modifier.height(6.dp))
                Button("Decide later", { answer("later"); Told.say("It waits for you in Devices.") }, Modifier.fillMaxWidth(), look = Look.Ghost)
                WhatHappens(who.label)
                return@Column
            }
            Spacer(Modifier.height(6.dp))
            Button("Not now", { answer("later") }, Modifier.fillMaxWidth(), look = Look.Ghost)
            Text(
                "Don’t ask again", style = Type.small, textAlign = TextAlign.Center,
                modifier = Modifier.clip(Shapes.control).clickable { answer("never") }.padding(horizontal = 12.dp, vertical = 8.dp),
            )
        }
    }
}

/** What each part lets it do, as whole sentences: what it sees, all of it. */
@Composable
private fun Parts(caps: List<String>, all: List<PhoneCap>) = Column(Modifier.fillMaxWidth().padding(top = 14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
    ordered(caps).forEach { id ->
        val about = all.firstOrNull { it.id == id }?.about.orEmpty()
        Row(Modifier.fillMaxWidth().clip(Shapes.container).background(Ui.muted).padding(12.dp).semantics(mergeDescendants = true) {}, verticalAlignment = Alignment.CenterVertically) {
            PhIcon(capIcon(id), size = 20.dp, tint = Ui.secondary)
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text(capLabel(id, all), style = Type.label)
                if (about.isNotBlank()) Text(if (about.endsWith(".")) about else "$about.", style = Type.small)
            }
        }
    }
}

/** What becomes of what it sees, in the same place once it is asked for. */
@Composable
private fun WhatHappens(name: String) {
    var open by remember { mutableStateOf(false) }
    Text("Your yes is for $name only. You can change it any time in Devices.", style = Type.small, textAlign = TextAlign.Center, modifier = Modifier.padding(top = 6.dp))
    Text(
        "What happens with it?", style = Type.small.copy(color = Ui.accent), textAlign = TextAlign.Center,
        modifier = Modifier.clip(Shapes.control).clickable(role = androidx.compose.ui.semantics.Role.Button) { open = !open }.padding(horizontal = 12.dp, vertical = 12.dp),
    )
    if (open) Text(
        "$name looks at it when it needs it, and thinks about it with its AI company, just as with your messages. It may write down what matters in its files, and your other silicons can read those. Your yes itself counts for $name alone.",
        style = Type.small, modifier = Modifier.padding(bottom = 8.dp).semantics { liveRegion = androidx.compose.ui.semantics.LiveRegionMode.Polite },
    )
}

/** Whose it is, when it is somebody else's. */
private fun ownerOf(handle: String): String? = Beetle.repo.silicons.value.firstOrNull { it.handle == handle && it.role == "guest" }?.let { it.org?.title ?: it.owner?.ifBlank { null } }

/** What was asked for, as it is called in the line after the answer. */
private val TO_USE = mapOf(
    "location" to "your location", "calendar" to "your calendar", "reminders" to "your reminders", "contacts" to "your contacts", "health" to "your health data", "photos" to "the photos you pick",
    "clipboard" to "your clipboard", "sensors" to "the sensors", "bluetooth" to "Bluetooth", "wifi" to "your Wi-Fi", "terminal" to "the terminal", "files" to "your files", "control" to "your apps", "screen" to "your screen",
)

/** The buttons under what a silicon wants. They look alike: no colour pulls to one of them. */
@Composable
private fun Answers(answers: List<PermitAnswer>, busy: Boolean, onPick: (PermitAnswer) -> Unit) {
    var picked by remember { mutableStateOf<PermitAnswer?>(null) }
    answers.forEachIndexed { i, a ->
        if (i > 0) Spacer(Modifier.height(6.dp))
        Button(
            a.words, { picked = a; onPick(a) }, Modifier.fillMaxWidth(), big = true, enabled = !busy || picked == a, busy = busy && picked == a,
            look = Look.Secondary,
        )
    }
}

/**
 * One thing a silicon wants to do with this phone now: what exactly, why, and the answer. The first time the
 * answer is the choice for all that comes. Put away, it waits, and shows again when Beetle is next started.
 */
@Composable
private fun PermitPrompt(setup: PhoneSetup, answering: String?): Boolean {
    val context = LocalContext.current
    val permits by Beetle.phone.permits.collectAsState()
    val aside = remember { mutableStateListOf<String>() }
    val p = permits.firstOrNull { it.id !in aside && it.id != answering } ?: return false
    var busy by remember(p.id) { mutableStateOf(false) }
    val who = p.silicon ?: Who(id = p.handle.orEmpty(), name = p.handle ?: "Your silicon", kind = "silicon")
    InFront(p.id) { if (it) Beetle.notifier.cancelPermit(p.id) }
    Sheet({ if (!busy) aside += p.id }, about = p.id) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 24.dp, vertical = 8.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Avatar(who, size = 56.dp)
            Spacer(Modifier.height(16.dp))
            Text(p.title.ifBlank { asks(who.label, listOfNotNull(p.part), "") }, style = Type.heading, textAlign = TextAlign.Center)
            if (p.text.isNotBlank()) {
                Spacer(Modifier.height(10.dp))
                Text(p.text, style = Type.body.copy(color = Ui.secondary), textAlign = TextAlign.Center)
            }
            Spacer(Modifier.height(20.dp))
            Answers(permitAnswers(p.part, p.choice), busy) { a ->
                busy = true
                Beetle.scope.launch {
                    val caps = Beetle.phone.answerPermit(p.id, a) { said -> Toast.makeText(context, said, Toast.LENGTH_LONG).show() }
                    busy = false
                    if (!caps.isNullOrEmpty()) setup.run(caps)
                }
            }
        }
    }
    return true
}

/** A command on one of their computers that waits for a yes, where that computer lets this phone give it. Put away, it waits on the computer and under Devices. */
@Composable
private fun CommandPrompt(): Boolean {
    val work by Beetle.computers.state.collectAsState()
    val aside = remember { mutableStateListOf<String>() }
    val x = work?.work?.firstOrNull { it.asks && it.id !in aside && com.teamofsilicons.beetle.computers.mayAnswer(it, work?.computers.orEmpty()) } ?: return false
    InFront(x.id) { if (it) Beetle.notifier.cancelCommand(x.id) }
    Sheet({ aside += x.id }, about = x.id) { CommandAsk(x, Modifier.padding(horizontal = 6.dp)) }
    return true
}

/**
 * Allowed on the web or another phone, or asked for by a silicon that has the part already: this
 * phone's own setting is still off. Turn on goes to Android's steps; either answer ends the asking.
 */
@Composable
private fun OwedPrompt(setup: PhoneSetup) {
    val owed by Beetle.phone.owed.collectAsState()
    val state by Beetle.phone.state.collectAsState()
    val o = owed ?: return
    val off = remember(o, setup.tick) { lacking(o.caps, Beetle.phone.can()) }
    if (off.isEmpty()) return
    val them = if (off.size > 1) "them" else "it"
    AskSheet(
        capIcon(off.first()), "Turn on ${capWords(off, state.caps)}?",
        "${o.silicon?.label ?: "Your silicons"} can use $them once this phone has $them on.",
        "Turn on",
        onYes = { Beetle.phone.owedDone(); setup.run(off) },
        onNo = { Beetle.phone.owedDone() },
    )
}

/**
 * The choice for one silicon and one part, as a menu. What can't be chosen from here ([may] leaves it out) says
 * where it can: on [there], the computer.
 */
@Composable
fun ChoiceMenu(cap: String, picked: String?, may: List<String> = choicesFor(cap), there: String? = null, onPick: (String) -> Unit) {
    var open by remember { mutableStateOf(false) }
    // Free in some folders is a computer's own extra.
    val shown = choicesFor(cap).let { if (there != null && cap in setOf("terminal", "files")) listOf(ALWAYS, "folders", EACH, DENY) else it }
    Box {
        Row(
            Modifier.clip(Shapes.control).background(Ui.muted).clickable { open = true }.padding(start = 10.dp, end = 8.dp, top = 7.dp, bottom = 7.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            val ink = when (picked) { ALWAYS, "folders" -> Ui.accent; DENY -> Ui.secondary; EACH -> Ui.ink; else -> Ui.textMuted }
            Text(choiceWords(picked), style = Type.small.copy(color = ink, fontSize = 13.sp, fontWeight = FontWeight(500)), maxLines = 1)
            Spacer(Modifier.width(4.dp))
            PhIcon(Ph.CaretDown, size = 12.dp, tint = Ui.textMuted)
        }
        Menu(open, { open = false }) {
            shown.forEach { c ->
                val can = c in may
                DropdownMenuItem(
                    text = {
                        Column {
                            Text(choiceWords(c), style = Type.body.copy(color = if (can || c == picked) Ui.ink else Ui.textMuted))
                            if (!can && c != picked) Text("Choose this on ${there ?: "that computer"}", style = Type.tiny)
                        }
                    },
                    trailingIcon = if (c == picked) ({ PhIcon(Ph.Check, size = 18.dp, tint = Ui.accent) }) else null,
                    enabled = can || c == picked,
                    onClick = { open = false; if (c != picked) onPick(c) },
                )
            }
        }
    }
}

private val MODES = listOf("list" to "Allow list", "all" to "Everyone", "off" to "Off")
private val MARKS = listOf("yes" to "Allowed", "ask" to "Ask", "no" to "Blocked")

/**
 * One part of the phone: who it is open to (its allow list, everyone, or off), and each silicon
 * as allowed, asking first, or blocked. Allowing here goes on to Android's steps for the part.
 */
@Composable
fun CapSheet(id: String, setup: PhoneSetup, onDismiss: () -> Unit) {
    val state by Beetle.phone.state.collectAsState()
    val cap = state.caps.firstOrNull { it.id == id } ?: return
    Sheet(onDismiss, title = cap.label) {
        if (cap.about.isNotBlank()) Text(cap.about, style = Type.small, modifier = Modifier.padding(horizontal = 20.dp))
        limits(cap.id)?.let { Text(it, style = Type.small.copy(color = Ui.textMuted), modifier = Modifier.padding(horizontal = 20.dp).padding(top = 4.dp)) }
        if (cap.id == "photos") PhotosRow()
        if (state.choosing && cap.mode != "off") Spacer(Modifier.height(10.dp))
        else Segmented(MODES.filter { !state.choosing || it.first != "all" }, cap.mode, Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 14.dp), stretch = true) { mode ->
            Beetle.scope.launch { Beetle.phone.setMode(cap.id, mode) }
            if (mode == "all") setup.run(listOf(cap.id))
        }
        if (!state.choosing || cap.mode == "off") Text(modeWords(cap.mode), style = Type.small.copy(color = Ui.textMuted), modifier = Modifier.padding(horizontal = 20.dp).padding(bottom = 10.dp))
        if (cap.mode != "off") Column(Modifier.fillMaxWidth()) {
            state.silicons.forEachIndexed { i, s ->
                val mark = s.access[cap.id] ?: "ask"
                ListRow(
                    s.name.ifBlank { s.handle }, modifier = Modifier.padding(horizontal = 6.dp),
                    leading = { Avatar(s.who, size = 34.dp) }, divider = i < state.silicons.size - 1,
                    trailing = {
                        if (state.choosing) ChoiceMenu(cap.id, choiceShown(cap.mode, s.choices?.get(cap.id))) { v ->
                            Beetle.scope.launch { Beetle.phone.setChoice(s.handle, cap.id, v) }
                            if (v != DENY) setup.run(listOf(cap.id))
                        }
                        // Open to everyone, a silicon is in unless it is blocked: asking first means nothing then.
                        else Segmented(if (cap.mode == "all") MARKS.filter { it.first != "ask" } else MARKS, markShown(cap.mode, mark)) { v ->
                            Beetle.scope.launch { Beetle.phone.setAccess(s.handle, cap.id, v) }
                            if (v == "yes") setup.run(listOf(cap.id))
                        }
                    },
                )
            }
        }
    }
}

/**
 * One silicon: the choice for each part of this phone (from an older Beetle: allowed, asking first, or blocked). In a window that can't
 * ask Android ([setup] is null), Beetle sends the phone a notice for what is still off.
 */
@Composable
fun SiliconAccessSheet(handle: String, setup: PhoneSetup?, onDismiss: () -> Unit) {
    val state by Beetle.phone.state.collectAsState()
    val s = state.silicons.firstOrNull { it.handle == handle } ?: return
    Sheet(onDismiss, title = "On your devices") {
        state.caps.forEachIndexed { i, cap ->
            val mark = s.access[cap.id] ?: "ask"
            ListRow(
                cap.label, modifier = Modifier.padding(horizontal = 6.dp),
                detail = when (cap.mode) { "off" -> "Off for everyone"; "all" -> if (state.choosing) null else "Open to everyone"; else -> null },
                icon = capIcon(cap.id), divider = i < state.caps.size - 1,
                trailing = {
                    if (state.choosing) ChoiceMenu(cap.id, choiceShown(cap.mode, s.choices?.get(cap.id))) { v ->
                        Beetle.scope.launch { Beetle.phone.setChoice(s.handle, cap.id, v, here = setup != null) }
                        if (v != DENY && cap.mode != "off") setup?.run(listOf(cap.id))
                    }
                    // Open to everyone, it is in unless blocked: "Ask" is no choice there, and unmarked reads Allowed.
                    else Segmented(if (cap.mode == "all") MARKS.filter { it.first != "ask" } else MARKS, markShown(cap.mode, mark)) { v ->
                        Beetle.scope.launch { Beetle.phone.setAccess(s.handle, cap.id, v, here = setup != null) }
                        if (v == "yes" && cap.mode != "off") setup?.run(listOf(cap.id))
                    }
                },
            )
        }
    }
}

/** A few choices side by side, one of them picked: a muted squircle, the pick in white. */
@Composable
fun Segmented(options: List<Pair<String, String>>, picked: String, modifier: Modifier = Modifier, stretch: Boolean = false, plain: Boolean = false, onPick: (String) -> Unit) {
    Row(modifier.clip(Shapes.control).background(Ui.muted).padding(3.dp).height(androidx.compose.foundation.layout.IntrinsicSize.Min), verticalAlignment = Alignment.CenterVertically) {
        options.forEach { (value, label) ->
            val on = value == picked
            val ink = when {
                !on -> Ui.textMuted
                plain -> Ui.ink
                value == "no" || value == "off" -> Ui.danger
                value == "yes" || value == "all" -> Ui.accent
                else -> Ui.ink
            }
            Box(
                (if (stretch) Modifier.weight(1f) else Modifier).fillMaxHeight()
                    .clip(Shapes.detail).background(if (on) Ui.background else Color.Transparent).then(if (on) Modifier.border(1.dp, Ui.edge, Shapes.detail) else Modifier)
                    .clickable(enabled = !on) { onPick(value) }
                    .padding(horizontal = 9.dp, vertical = 6.dp),
                contentAlignment = Alignment.Center,
            ) {
                Text(label, style = Type.small.copy(color = ink, fontSize = 13.sp, fontWeight = FontWeight(500), textAlign = androidx.compose.ui.text.style.TextAlign.Center), maxLines = if (stretch) 3 else 1)
            }
        }
    }
}
