package com.teamofsilicons.beetle.ui

import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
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
import com.teamofsilicons.beetle.phone.asks
import com.teamofsilicons.beetle.phone.capWords
import com.teamofsilicons.beetle.phone.limits
import com.teamofsilicons.beetle.phone.lacking
import com.teamofsilicons.beetle.phone.markShown
import com.teamofsilicons.beetle.phone.modeWords
import com.teamofsilicons.beetle.phone.ordered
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
 * What a silicon asks to use, one request at a time, oldest first. Allow tells Beetle, then
 * [setup] asks Android for what those parts still need on this phone. Swiped away is "Not now".
 * [answering] is a request already answered from its notification, on its way to Beetle.
 */
@Composable
fun AccessPrompt(setup: PhoneSetup, answering: String? = null) {
    val context = LocalContext.current
    val state by Beetle.phone.state.collectAsState()
    // Answered here, with Beetle still to hear of it (or out of reach: it shows again next time).
    val aside = remember { mutableStateListOf<String>() }
    // One thing at a time: the next request waits for Android's questions about the last.
    if (setup.running || setup.asking != null) return
    val q = state.requests.firstOrNull { it.id !in aside && it.id != answering }
    if (q == null) { if (!CommandPrompt() && !ActionPrompt()) OwedPrompt(setup); return }
    val busy = remember(q.id) { mutableStateOf(false) }
    val who = q.silicon ?: state.silicons.firstOrNull { it.handle == q.handle }?.who ?: Who(id = q.handle, name = q.handle, kind = "silicon")
    // Asked here, in front of them, so not in the shade as well (under another window its notification stays).
    InFront(q.id) { if (it) Beetle.notifier.cancelAccess(q.id) }

    fun answer(a: String) {
        if (busy.value) { aside += q.id; return }
        if (a == "allow") busy.value = true else aside += q.id
        Beetle.scope.launch {
            val caps = Beetle.phone.answerRequest(q.id, a, q.caps) { said -> if (a == "allow") Toast.makeText(context, said, Toast.LENGTH_LONG).show() }
            busy.value = false
            if (!caps.isNullOrEmpty()) setup.run(caps)
        }
    }

    Sheet({ answer("later") }, about = q.id) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 24.dp, vertical = 8.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Avatar(who, size = 56.dp)
            Spacer(Modifier.height(16.dp))
            // One plain sentence: who, what, on which device and why.
            Text(q.says ?: asks(who.label, q.caps, q.why), style = Type.heading, textAlign = TextAlign.Center)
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
            else Button("Allow", { answer("allow") }, Modifier.fillMaxWidth(), look = Look.Accent, big = true, busy = busy.value)
            Spacer(Modifier.height(6.dp))
            Button("Not now", { answer("later") }, Modifier.fillMaxWidth(), look = Look.Ghost)
            Text(
                "Don’t ask again", style = Type.small, textAlign = TextAlign.Center,
                modifier = Modifier.clip(Shapes.control).clickable { answer("never") }.padding(horizontal = 12.dp, vertical = 8.dp),
            )
        }
    }
}

/** A command on one of their computers that waits for a yes, where that computer lets this phone give it. Put away, it waits on the computer and under Devices. */
@Composable
private fun CommandPrompt(): Boolean {
    val work by Beetle.computers.state.collectAsState()
    val aside = remember { mutableStateListOf<String>() }
    val x = work?.work?.firstOrNull { it.asks && it.id !in aside && com.teamofsilicons.beetle.computers.mayAnswer(it, work?.computers.orEmpty()) } ?: return false
    InFront(x.id) { if (it) Beetle.notifier.cancelCommand(x.id) }
    // A long one scrolls: all of it can be read, and the buttons reached.
    Sheet({ aside += x.id }, about = x.id) { Column(Modifier.weight(1f, fill = false).verticalScroll(rememberScrollState())) { CommandAsk(x, Modifier.padding(horizontal = 6.dp)) } }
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
        Segmented(MODES, cap.mode, Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 14.dp), stretch = true) { mode ->
            Beetle.scope.launch { Beetle.phone.setMode(cap.id, mode) }
            if (mode == "all") setup.run(listOf(cap.id))
        }
        Text(modeWords(cap.mode), style = Type.small.copy(color = Ui.textMuted), modifier = Modifier.padding(horizontal = 20.dp).padding(bottom = 10.dp))
        if (cap.mode != "off") Column(Modifier.fillMaxWidth().heightIn(max = 380.dp).verticalScroll(rememberScrollState())) {
            state.silicons.forEachIndexed { i, s ->
                val mark = s.access[cap.id] ?: "ask"
                ListRow(
                    s.name.ifBlank { s.handle }, modifier = Modifier.padding(horizontal = 6.dp),
                    leading = { Avatar(s.who, size = 34.dp) }, divider = i < state.silicons.size - 1,
                    trailing = {
                        // Open to everyone, a silicon is in unless it is blocked: asking first means nothing then.
                        Segmented(if (cap.mode == "all") MARKS.filter { it.first != "ask" } else MARKS, markShown(cap.mode, mark)) { v ->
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
 * One silicon: each part of the phone as allowed, asking first, or blocked. In a window that can't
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
                detail = when (cap.mode) { "off" -> "Off for everyone"; "all" -> "Open to everyone"; else -> null },
                icon = capIcon(cap.id), divider = i < state.caps.size - 1,
                trailing = {
                    // Open to everyone, it is in unless blocked: "Ask" is no choice there, and unmarked reads Allowed.
                    Segmented(if (cap.mode == "all") MARKS.filter { it.first != "ask" } else MARKS, markShown(cap.mode, mark)) { v ->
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
    Row(modifier.clip(Shapes.control).background(Ui.muted).padding(3.dp), verticalAlignment = Alignment.CenterVertically) {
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
                (if (stretch) Modifier.weight(1f) else Modifier)
                    .clip(Shapes.detail).background(if (on) Ui.background else Color.Transparent)
                    .clickable(enabled = !on) { onPick(value) }
                    .padding(horizontal = 9.dp, vertical = 6.dp),
                contentAlignment = Alignment.Center,
            ) {
                Text(label, style = Type.small.copy(color = ink, fontSize = 13.sp, fontWeight = FontWeight(500)), maxLines = 1)
            }
        }
    }
}
