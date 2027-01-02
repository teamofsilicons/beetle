package com.teamofsilicons.beetle.ui

import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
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
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.computers.Did
import com.teamofsilicons.beetle.computers.TermRow
import com.teamofsilicons.beetle.computers.Watch
import com.teamofsilicons.beetle.computers.Work
import com.teamofsilicons.beetle.computers.allowedOn
import com.teamofsilicons.beetle.computers.asking
import com.teamofsilicons.beetle.computers.capsOn
import com.teamofsilicons.beetle.computers.choiceOn
import com.teamofsilicons.beetle.computers.choosableHere
import com.teamofsilicons.beetle.computers.deviceWords
import com.teamofsilicons.beetle.computers.didWhat
import com.teamofsilicons.beetle.computers.doing
import com.teamofsilicons.beetle.computers.eachOnce
import com.teamofsilicons.beetle.computers.ended
import com.teamofsilicons.beetle.computers.markOn
import com.teamofsilicons.beetle.computers.mayAnswer
import com.teamofsilicons.beetle.computers.onlyThere
import com.teamofsilicons.beetle.data.Device
import com.teamofsilicons.beetle.data.PhoneCap
import com.teamofsilicons.beetle.data.Who
import com.teamofsilicons.beetle.net.Api
import com.teamofsilicons.beetle.net.ApiError
import com.teamofsilicons.beetle.phone.DENY
import com.teamofsilicons.beetle.phone.choicesLine
import com.teamofsilicons.beetle.phone.listed
import kotlinx.coroutines.launch

// The carbon's phones and computers, as on the web (web/devices.js): the devices, and what is going on
// on them; one press further, what silicons may use on one, all of it off with one switch, its
// terminals live, and what was done. What a silicon may do on a Mac or PC is allowed there alone.

fun deviceIcon(d: Device): String = when {
    d.platform == "windows" -> Ph.Desktop
    d.computer -> Ph.Laptop
    Regex("iPad|tablet", RegexOption.IGNORE_CASE).containsMatchIn(d.kind) -> Ph.DeviceTablet
    else -> Ph.DeviceMobile
}

@Composable
private fun DevicesPage(nav: Nav, title: String, content: @Composable () -> Unit) {
    Column(Modifier.fillMaxSize().background(LocalGround.current)) {
        com.teamofsilicons.beetle.settings.SettingsBar(title, nav)
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 14.dp).navigationBarsPadding(), horizontalAlignment = Alignment.CenterHorizontally) {
            Column(Modifier.widthIn(max = 640.dp)) { content(); Spacer(Modifier.height(32.dp)) }
        }
    }
}

/** Reads the devices, and what is going on on the computers, each time the page opens. */
@Composable
private fun Fresh() = LaunchedEffect(Unit) { launch { Beetle.phone.sync() }; launch { Beetle.computers.load() } }

@Composable
fun DevicesScreen(nav: Nav) {
    val state by Beetle.phone.state.collectAsState()
    val work by Beetle.computers.state.collectAsState()
    Fresh()
    DevicesPage(nav, "Devices") {
        Spacer(Modifier.height(14.dp))
        if (state.devices.isEmpty()) {
            Card { ListRow("This phone", detail = "What your silicons can do with it", icon = Ph.DeviceMobile, chevron = true, divider = false) { nav.go(Screen.PhoneTools) } }
        } else Card {
            state.devices.forEachIndexed { i, d ->
                ListRow(d.name.ifBlank { d.kind }, detail = (if (d.here) "This phone · " else "") + deviceWords(d, state), icon = deviceIcon(d), chevron = true, divider = i < state.devices.size - 1) { nav.go(if (d.here) Screen.PhoneTools else Screen.Device(d.id)) }
            }
        }
        WorkList(work?.work.orEmpty(), nav, where = (work?.computers?.size ?: 0) > 1)
        if (!work?.computers.isNullOrEmpty()) {
            Spacer(Modifier.height(18.dp))
            Card { ListRow("History", detail = "What silicons did on your computers", icon = Ph.ClockCounterClockwise, chevron = true, divider = false) { nav.go(Screen.DeviceLog(null)) } }
        }
    }
}

/** What waits for a yes, then what runs. */
@Composable
private fun WorkList(all: List<Work>, nav: Nav, where: Boolean, computer: Device? = null) {
    val context = LocalContext.current
    val asks = all.filter { it.asks && !it.stopping }
    val now = all.filter { it.running }
    var sure by remember { mutableStateOf(false) }
    if (asks.isNotEmpty()) {
        SectionLabel("Waiting for you")
        asks.forEach { CommandAsk(it, Modifier.padding(bottom = 8.dp)) }
    }
    if (now.isNotEmpty()) {
        Row(verticalAlignment = Alignment.Bottom) {
            SectionLabel("Running now", Modifier.weight(1f))
            if (now.size > 1 && computer != null) Button("Stop all", { sure = true }, look = Look.Ghost)
        }
        Card {
            now.forEachIndexed { i, x ->
                ListRow(
                    listOf(x.silicon.label, x.title).filter { it.isNotBlank() }.joinToString(" · "), detail = listOfNotNull(doing(x), if (where) x.computer.name else null, x.place).joinToString(" · "),
                    leading = { Avatar(x.silicon, size = 34.dp) }, divider = i < now.size - 1,
                    trailing = { Button("Stop", { stop(x, context) }, look = Look.Secondary) },
                    onClick = if (x.watched) ({ nav.go(Screen.Terminal(x.id)) }) else null,
                )
            }
        }
    }
    if (sure && computer != null) AskSheet(
        Ph.StopCircle, "Stop everything on ${computer.name}?", "Everything silicons are doing there ends right away. What isn’t finished may be lost.", "Stop all",
        onYes = { sure = false; Beetle.scope.launch { Beetle.computers.stopAll(computer.id)?.let { Toast.makeText(context, it, Toast.LENGTH_LONG).show() } } },
        onNo = { sure = false }, no = "Let them work",
    )
}

private fun stop(x: Work, context: android.content.Context) = Beetle.scope.launch { Beetle.computers.stop(x)?.let { Toast.makeText(context, it, Toast.LENGTH_LONG).show() } }

/** One command or terminal that waits: exactly what, where, and Allow when the computer lets this phone answer. */
@Composable
fun CommandAsk(x: Work, modifier: Modifier = Modifier) {
    val context = LocalContext.current
    val work by Beetle.computers.state.collectAsState()
    val may = mayAnswer(x, work?.computers.orEmpty())
    var busy by remember(x.id) { mutableStateOf(false) }
    fun answer(allow: Boolean) {
        busy = true
        Beetle.scope.launch { Beetle.computers.answer(x.id, allow)?.let { Toast.makeText(context, it, Toast.LENGTH_LONG).show() }; busy = false }
    }
    Column(modifier.fillMaxWidth().clip(Shapes.container).background(Ui.background).padding(14.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Avatar(x.silicon, size = 34.dp)
            Text(asking(x) + ".", style = Type.label, modifier = Modifier.padding(start = 12.dp))
        }
        if (!x.isTerminal) Text(x.what, style = Type.mono, modifier = Modifier.padding(top = 12.dp).fillMaxWidth().clip(Shapes.control).background(Ui.muted).padding(horizontal = 10.dp, vertical = 8.dp))
        else Text("Once it is open, it types in it without asking again.", style = Type.small, modifier = Modifier.padding(top = 8.dp))
        val more = listOfNotNull(x.place?.let { "In $it" }, x.why.trim().trimEnd('.').ifBlank { null }).joinToString(". ")
        if (more.isNotEmpty()) Text(more, style = Type.small, modifier = Modifier.padding(top = 8.dp))
        if (!may) Text("Allow it on ${x.computer.name}.", style = Type.small, modifier = Modifier.padding(top = 4.dp))
        Row(Modifier.fillMaxWidth().padding(top = 12.dp), horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End)) {
            Button("Don’t", { answer(false) }, look = Look.Secondary, enabled = !busy)
            if (may) Button("Allow", { answer(true) }, look = Look.Accent, busy = busy)
        }
    }
}

// ---------- one device ----------

@Composable
fun DeviceScreen(id: String, nav: Nav) {
    val state by Beetle.phone.state.collectAsState()
    val work by Beetle.computers.state.collectAsState()
    Fresh()
    val d = state.devices.firstOrNull { it.id == id }
    if (d == null) { LaunchedEffect(Unit) { nav.back() }; return }
    DevicesPage(nav, d.name.ifBlank { d.kind }) {
        Spacer(Modifier.height(14.dp))
        DeviceSwitch(d)
        if (d.computer) WorkList(work?.work.orEmpty().filter { it.computer.id == d.id }, nav, where = false, computer = d)
        DeviceParts(d)
        val rules = state.rules.filter { r -> if (r.target != null) r.target == d.id else !d.computer }
        if (rules.isNotEmpty()) {
            SectionLabel("Triggers")
            Card { rules.forEachIndexed { i, r -> RuleRow(r, state, last = i == rules.size - 1) } }
        }
        if (d.computer) {
            Spacer(Modifier.height(18.dp))
            Card { ListRow("History", detail = "What silicons did here", icon = Ph.ClockCounterClockwise, chevron = true, divider = false) { nav.go(Screen.DeviceLog(d.id)) } }
        }
    }
}

/** Everything on one device, on or off with one press; a computer comes on again at the computer alone. */
@Composable
fun DeviceSwitch(d: Device) {
    val context = LocalContext.current
    val turnedOff = d.off && d.computer
    Card {
        ListRow(
            if (d.off) "Off" else "On", icon = deviceIcon(d), divider = false,
            detail = when {
                turnedOff -> "No silicon can use anything on it. Turn it on again in Beetle there."
                d.off -> "No silicon can use anything on it."
                else -> listOfNotNull(d.kind.ifBlank { null }?.takeIf { it != d.name }, if (d.computer && d.online) "Awake" else if (d.here) null else d.seenAt?.let { "Last seen ${When.short(it)}" }, d.battery?.let { "${Math.round(it * 100)}%" + if (d.charging == true) ", charging" else "" }).joinToString(" · ")
            },
            trailing = { Toggle(!d.off, { v -> Beetle.scope.launch { Beetle.phone.setDevice(d.id, v)?.let { Toast.makeText(context, it, Toast.LENGTH_LONG).show() } } }, enabled = !turnedOff) },
        )
    }
}

/** What silicons may use on one device: what somebody may, then the rest. A press opens one part, silicon by silicon. */
@Composable
fun DeviceParts(d: Device) {
    if (d.off) return
    val state by Beetle.phone.state.collectAsState()
    val setup = LocalPhoneSetup.current
    var cap by remember(d.id) { mutableStateOf<String?>(null) }
    var more by remember(d.id) { mutableStateOf(false) }
    // What reaches furthest comes first.
    val parts = remember(d, state.caps, state.allCaps) { capsOn(d, state).sortedByDescending { onlyThere(d, it.id) } }
    val on = parts.filter { allowedOn(d, it, state.silicons).isNotEmpty() }
    val rest = parts.filter { it !in on }
    if (on.isNotEmpty()) { SectionLabel("Allowed"); Parts(d, on) { cap = it } }
    if (rest.isNotEmpty()) {
        if (on.isEmpty() || more) { SectionLabel(if (on.isEmpty()) "Nothing is allowed yet" else "Not allowed"); Parts(d, rest) { cap = it } }
        else { Spacer(Modifier.height(18.dp)); Card { ListRow("Not allowed", detail = "${rest.size} more", icon = Ph.CaretDown, divider = false) { more = true } } }
    }
    parts.firstOrNull { it.id == cap }?.let { part -> PartSheet(d, part, setup) { cap = null } }
}

@Composable
private fun Parts(d: Device, parts: List<PhoneCap>, onPick: (String) -> Unit) {
    val state by Beetle.phone.state.collectAsState()
    Card {
        parts.forEachIndexed { i, c ->
            val who = allowedOn(d, c, state.silicons)
            val names = if (who.isNotEmpty() && who.size == state.silicons.size && c.mode == "all" && !onlyThere(d, c.id)) "Everyone" else listed(who.map { it.name.ifBlank { it.handle } })
            // Allowed, and still off in the device's own settings.
            val owed = if (who.isEmpty()) null else when (d.caps[c.id]) { "ask" -> "not turned on there yet"; "denied" -> "off in its settings"; else -> null }
            val chosen = if (d.choices == null || c.mode == "off") null else choicesLine(state.silicons.map { it.who.label to choiceOn(d, it, c) })
            ListRow(c.label, detail = listOfNotNull(chosen ?: names.ifEmpty { c.about }, owed).joinToString(" · "), icon = capIcon(c.id), chevron = true, divider = i < parts.size - 1) { onPick(c.id) }
        }
    }
}

/**
 * One part of one device: the choice for each silicon (from an older Beetle: allowed, asking first, or blocked).
 * What is allowed at the computer can only be taken back here.
 */
@Composable
private fun PartSheet(d: Device, c: PhoneCap, setup: PhoneSetup?, onDismiss: () -> Unit) {
    val state by Beetle.phone.state.collectAsState()
    val there = onlyThere(d, c.id)
    val everyone = c.mode == "all" && !there
    Sheet(onDismiss, title = c.label) {
        Text(c.about, style = Type.small, modifier = Modifier.padding(horizontal = 20.dp))
        if (there) Text(if (d.choices != null) "Chosen on ${d.name} itself. Here you can only deny it." else "Allowed on ${d.name} itself. You can take it back here.", style = Type.small, modifier = Modifier.padding(horizontal = 20.dp).padding(top = 4.dp))
        if (d.here) com.teamofsilicons.beetle.phone.limits(c.id)?.let { Text(it, style = Type.small, modifier = Modifier.padding(horizontal = 20.dp).padding(top = 4.dp)) }
        if (d.here && c.id == "photos") PhotosRow()
        Spacer(Modifier.height(8.dp))
        if (c.mode == "off") {
            Text("Off on every device.", style = Type.small, modifier = Modifier.padding(horizontal = 20.dp))
            Button("Turn it on", { Beetle.scope.launch { Beetle.phone.setMode(c.id, "list", here = d.here) } }, Modifier.padding(20.dp).fillMaxWidth(), look = Look.Secondary)
        } else Column(Modifier.fillMaxWidth()) {
            state.silicons.forEachIndexed { i, s ->
                val mark = markOn(d, s, c.id)
                val options = when {
                    everyone -> listOf("yes" to "Allowed", "no" to "Blocked")
                    // An Allow that would do nothing is not offered.
                    there && mark != "yes" -> listOf("ask" to "Ask", "no" to "Blocked")
                    else -> listOf("yes" to "Allowed", "ask" to "Ask", "no" to "Blocked")
                }
                ListRow(s.name.ifBlank { s.handle }, modifier = Modifier.padding(horizontal = 6.dp), leading = { Avatar(s.who, size = 34.dp) }, divider = i < state.silicons.size - 1, trailing = {
                    if (d.choices != null) ChoiceMenu(c.id, choiceOn(d, s, c), choosableHere(d, c.id), d.name.ifBlank { d.kind }.takeIf { there }) { v ->
                        Beetle.scope.launch { Beetle.phone.setChoice(s.handle, c.id, v, here = d.here, target = d.id) }
                        if (d.here && v != DENY) setup?.run(listOf(c.id))
                    }
                    else Segmented(options, if (everyone && mark != "no") "yes" else mark) { v ->
                        Beetle.scope.launch { Beetle.phone.setAccess(s.handle, c.id, if (everyone && v == "yes") "ask" else v, here = d.here, target = d.id) }
                        if (d.here && v == "yes") setup?.run(listOf(c.id))
                    }
                })
            }
        }
    }
}

// ---------- a terminal, live ----------

@Composable
fun TerminalScreen(id: String, nav: Nav) {
    val context = LocalContext.current
    val work by Beetle.computers.state.collectAsState()
    val watch = remember(id) { Watch(id) }
    // Drawn at most once a frame, however fast it prints.
    var drawn by remember(id) { mutableIntStateOf(0) }
    var live by remember(id) { mutableStateOf<Work?>(null) }
    LaunchedEffect(id) {
        val kind = if (id.startsWith("t_")) "terminals" else "jobs"
        var pending = false
        launch { while (true) { withFrameNanos { }; if (pending) { pending = false; drawn++ } } }
        Beetle.api.streamFrom { "/api/computers/$kind/${Api.enc(id)}/stream?since=${watch.from}" }.collect { ev ->
            if (watch.take(ev)) { live = watch.work ?: live; pending = true }
        }
    }
    LaunchedEffect(Unit) { if (work == null) Beetle.computers.load() }
    val x = live ?: work?.work?.firstOrNull { it.id == id }
    Column(Modifier.fillMaxSize().background(Ui.background)) {
        TopBar(
            x?.title?.ifBlank { "Terminal" } ?: "Terminal", onBack = { nav.back() },
            subtitle = x?.let { listOfNotNull(it.silicon.label.ifBlank { null }, if (it.over) ended(it) else if (it.stopping) "Stopping…" else doing(it), it.computer.name.ifBlank { null }).joinToString(" · ") },
        ) {
            if (x != null && !x.over) Button("Stop", { stop(x, context) }, Modifier.padding(end = 8.dp), look = Look.Danger, busy = x.stopping)
        }
        Rows(watch, drawn, live = x?.over != true, Modifier.weight(1f))
        // Said once, quietly: nothing here is typed into.
        Text(if (x?.isTerminal == false) x.place.orEmpty() else "You can watch and stop it here. To type, use ${x?.computer?.name?.ifBlank { null } ?: "the computer"}.", style = Type.tiny, modifier = Modifier.fillMaxWidth().navigationBarsPadding().padding(horizontal = 14.dp, vertical = 8.dp))
    }
}

@Composable
private fun Rows(watch: Watch, drawn: Int, live: Boolean, modifier: Modifier = Modifier) {
    val screen = watch.screen
    val list = rememberLazyListState()
    val count = remember(drawn) { screen.lines.size }
    val cols = remember(drawn) { screen.cols }
    // At its end, it stays there as more comes.
    val atEnd = !list.canScrollForward
    LaunchedEffect(drawn) { if (atEnd && count > 0) list.scrollToItem(count - 1) }
    BoxWithConstraints(modifier.fillMaxWidth().background(Ui.canvas)) {
        // Its lines fit where they can: smaller letters down to a size that still reads, then it scrolls sideways.
        val fit = with(LocalDensity.current) { ((maxWidth - 24.dp).toPx() / cols / 0.602f).toSp() }
        val size = fit.value.coerceIn(9.5f, 12.5f).sp
        val wide = fit < size
        SelectionContainer {
            LazyColumn(
                (if (wide) Modifier.horizontalScroll(rememberScrollState()) else Modifier).fillMaxSize(), state = list, contentPadding = PaddingValues(12.dp),
            ) {
                items(count, key = { it + screen.dropped }) { i ->
                    val row = screen.lines.getOrNull(i)
                    val cursor = if (live && screen.cursor && i == screen.cursorRow) screen.cursorCol else -1
                    val changes = row?.changes ?: 0
                    val line = remember(row, changes, cursor, drawn.takeIf { cursor >= 0 }) { lineOf(row, cursor) }
                    Text(line, style = Type.mono.copy(fontSize = size, lineHeight = size * 1.4f), softWrap = false, maxLines = 1)
                }
            }
        }
        if (count == 0) Text(if (live) "Nothing printed yet" else "It printed nothing", style = Type.small, modifier = Modifier.align(Alignment.Center))
    }
}

private fun ink(c: Int) = Color(0xFF000000 or c.toLong())
private fun bright(c: Int) = 0.2126 * (c shr 16 and 255) + 0.7152 * (c shr 8 and 255) + 0.0722 * (c and 255)

private fun lineOf(row: TermRow?, cursor: Int): AnnotatedString = buildAnnotatedString {
    val cells = row?.cells.orEmpty()
    var i = 0
    while (i < maxOf(cells.size, cursor + 1)) {
        val cell = cells.getOrNull(i)
        if (i == cursor) {
            withStyle(SpanStyle(color = Color.White, background = Ui.ink)) { append(cell?.c?.ifEmpty { " " } ?: " ") }
            i++
            continue
        }
        if (cell == null) { append(" "); i++; continue }
        var end = i + 1
        while (end < cells.size && end != cursor && cells[end].look == cell.look) end++
        val text = buildString { for (k in i until end) append(cells[k].c) }
        val a = cell.look
        val (fg, bg) = if (a.inverse) (a.bg ?: 0xffffff) to (a.fg ?: 0x1b1b1b) else a.fg to a.bg
        withStyle(
            SpanStyle(
                color = when { fg != null -> ink(fg); bg != null && bright(bg) < 120 -> Color.White; else -> Color.Unspecified }.let { if (a.dim) (if (it == Color.Unspecified) Ui.ink else it).copy(alpha = 0.65f) else it },
                background = bg?.let(::ink) ?: Color.Unspecified,
                fontWeight = if (a.bold) FontWeight.Bold else null, fontStyle = if (a.italic) FontStyle.Italic else null,
                textDecoration = listOfNotNull(TextDecoration.Underline.takeIf { a.under }, TextDecoration.LineThrough.takeIf { a.strike }).takeIf { it.isNotEmpty() }?.let { TextDecoration.combine(it) },
            ),
        ) { append(text) }
        i = end
    }
}

// ---------- what was done ----------

@Composable
fun DeviceLogScreen(id: String?, nav: Nav) {
    val state by Beetle.phone.state.collectAsState()
    val work by Beetle.computers.state.collectAsState()
    var entries by remember { mutableStateOf<List<Did>?>(null) }
    var problem by remember { mutableStateOf<String?>(null) }
    // Read again as something changes there: what is shown stays meanwhile.
    LaunchedEffect(work) { try { entries = Beetle.computers.log(); problem = null } catch (e: ApiError) { if (entries == null) problem = e.saying } }
    val lines = remember(entries, id) { eachOnce(entries.orEmpty(), id) }
    Column(Modifier.fillMaxSize().background(LocalGround.current)) {
        TopBar(state.devices.firstOrNull { it.id == id }?.name?.let { "History of $it" } ?: "History", onBack = { nav.back() })
        when {
            problem != null -> Empty(Ph.WifiSlash, problem.orEmpty())
            entries == null -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { Dots() }
            lines.isEmpty() -> Empty(Ph.ClockCounterClockwise, "Nothing yet", "What silicons do on your computers is listed here.")
            else -> LazyColumn(Modifier.fillMaxSize().navigationBarsPadding(), contentPadding = PaddingValues(horizontal = 14.dp, vertical = 8.dp)) {
                lines.groupBy { When.dayLine(it.at) }.forEach { (day, list) ->
                    item(day) { SectionLabel(day) }
                    items(list, key = { it.id }) { e ->
                        val who = state.silicons.firstOrNull { it.id == e.silicon || it.handle == e.handle }?.who ?: Who(id = e.silicon, name = e.handle.ifBlank { e.silicon }, kind = "silicon")
                        val opens = e.kind in setOf("terminal", "run") && e.what !in setOf("asked", "refused", "expired")
                        Row(Modifier.fillMaxWidth().padding(vertical = 3.dp).clip(Shapes.container).background(Ui.background).then(if (opens) Modifier.clickable { nav.go(Screen.Terminal(e.id)) } else Modifier).padding(12.dp)) {
                            Avatar(who, size = 30.dp)
                            Column(Modifier.weight(1f).padding(start = 12.dp)) {
                                Text("${who.label} ${didWhat(e)}", style = Type.body)
                                if (e.about.isNotBlank()) Text(e.about, style = if (e.kind == "terminal") Type.small else Type.mono.copy(fontSize = 12.sp), maxLines = 3, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 3.dp))
                                Text(listOfNotNull(When.clock(e.at), e.computer.ifBlank { null }?.takeIf { id == null }).joinToString(" · "), style = Type.tiny, modifier = Modifier.padding(top = 4.dp))
                            }
                        }
                    }
                }
            }
        }
    }
}
