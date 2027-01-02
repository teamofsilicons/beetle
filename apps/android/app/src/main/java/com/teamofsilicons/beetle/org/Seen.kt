package com.teamofsilicons.beetle.org

import com.teamofsilicons.beetle.ui.LocalGround
import android.content.ClipData
import android.content.Context
import android.content.Intent
import androidx.compose.foundation.background
import androidx.compose.foundation.focusable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.horizontalDrag
import androidx.compose.foundation.gestures.awaitHorizontalTouchSlopOrCancellation
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.setProgress
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.core.content.FileProvider
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.accounts.ownState
import com.teamofsilicons.beetle.feel.Feel
import com.teamofsilicons.beetle.home.PageBody
import com.teamofsilicons.beetle.net.Api
import com.teamofsilicons.beetle.ui.Avatar
import com.teamofsilicons.beetle.ui.Button
import com.teamofsilicons.beetle.ui.Card
import com.teamofsilicons.beetle.ui.ListRow
import com.teamofsilicons.beetle.ui.Look
import com.teamofsilicons.beetle.ui.Nav
import com.teamofsilicons.beetle.ui.Ph
import com.teamofsilicons.beetle.ui.Screen
import com.teamofsilicons.beetle.ui.Segmented
import com.teamofsilicons.beetle.ui.TopBar
import com.teamofsilicons.beetle.ui.Type
import com.teamofsilicons.beetle.ui.Ui
import com.teamofsilicons.beetle.ui.When
import com.teamofsilicons.beetle.ui.bare
import java.io.File
import java.time.LocalDate
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlin.math.roundToInt

// When an organization's people were in Beetle and how much, one of them, and the same with only oneself on it (Settings →
// Privacy). Never what was said. Below it, for who runs it, what changed and who did it (web/org-activity.js).

/** How far back, and which team: the same on each of these pages. */
private object Looking { var days by ownState { 30 }; var team by ownState { "" } }

private const val FOOT = "This shows when and how much, not what was said. What people did in other apps isn’t here."

fun minutes(seconds: Long): String = if (seconds < 60) "under a minute" else if (seconds < 5400) "${(seconds / 60.0).roundToInt()} min" else "${"%.1f".format(Locale.US, seconds / 3600.0).removeSuffix(".0")} h"
private fun calls(n: Int, seconds: Long): String? = if (n == 0) null else "${plural(n, "call")}, ${minutes(seconds)}"
private fun since(days: Int) = LocalDate.now(ZoneOffset.UTC).minusDays(days - 1L).toString()
private fun count(n: Int) = "%,d".format(n)

// ---------- messages by day ----------

/** One column of the chart: a day, or the days of a week. */
data class Col(val from: LocalDate, val to: LocalDate, val sent: Int, val calls: Int, val seconds: Long) {
    val name: String get() = if (from == to) from.format(DateTimeFormatter.ofPattern("EEEE, d MMMM", Locale.getDefault())) else "${from.format(SHORT)} to ${to.format(SHORT)}"
    val says: String get() = listOfNotNull("${count(sent)} ${if (sent == 1) "message" else "messages"}", calls(calls, seconds)).joinToString(", ")
}
private val SHORT get() = DateTimeFormatter.ofPattern("d MMM", Locale.getDefault())

/** A column for each day, or for each week, counted back from the last day, when there are many. */
fun columns(days: List<DayOf>): List<Col> {
    val parts = if (days.size > 45) days.reversed().chunked(7).map { it.reversed() }.reversed() else days.map { listOf(it) }
    return parts.mapNotNull { some ->
        val from = runCatching { LocalDate.parse(some.first().day) }.getOrNull() ?: return@mapNotNull null
        Col(from, runCatching { LocalDate.parse(some.last().day) }.getOrDefault(from), some.sumOf { it.sent }, some.sumOf { it.calls }, some.sumOf { it.seconds })
    }
}

/**
 * Messages by day. What a column stands for is said in the line above: under a finger that goes along them, and for TalkBack as
 * one control to go through. The same line says the whole when none is pointed at.
 */
@Composable
fun DayChart(days: List<DayOf>) {
    val cols = remember(days) { columns(days) }
    if (cols.isEmpty()) return
    var lit by remember(cols) { mutableIntStateOf(-1) }
    val top = maxOf(1, cols.maxOf { it.sent })
    val c = cols.getOrNull(lit)
    Column(Modifier.fillMaxWidth().padding(14.dp)) {
        Column(Modifier.clearAndSetSemantics { }) {
            Text(count(c?.sent ?: cols.sumOf { it.sent }), style = Type.heading)
            Text(if (c == null) "messages to silicons" else listOfNotNull(if (c.sent == 1) "message" else "messages", calls(c.calls, c.seconds)).joinToString(", ") + " · ${c.name}", style = Type.small)
        }
        val bar = Ui.accent
        val faint = Ui.accent.copy(alpha = 0.35f)
        val line = Ui.border
        Box(
            Modifier.padding(top = 12.dp).fillMaxWidth().height(120.dp).focusable()
                .semantics {
                    contentDescription = if (days.size > 45) "Messages by week" else "Messages by day"
                    val at = if (lit < 0) cols.lastIndex else lit
                    stateDescription = "${cols[at].name}: ${cols[at].says}"
                    progressBarRangeInfo = ProgressBarRangeInfo(at.toFloat(), 0f..cols.lastIndex.toFloat().coerceAtLeast(1f), (cols.size - 2).coerceAtLeast(0))
                    setProgress { lit = it.roundToInt().coerceIn(0, cols.lastIndex); true }
                }
                // Along the columns it follows the finger; up and down the page scrolls as ever.
                .pointerInput(cols) {
                    fun at(x: Float) { val i = (x / size.width * cols.size).toInt().coerceIn(0, cols.lastIndex); if (i != lit) { lit = i; Feel.tick() } }
                    awaitEachGesture {
                        val down = awaitFirstDown(requireUnconsumed = false)
                        at(down.position.x)
                        val drag = awaitHorizontalTouchSlopOrCancellation(down.id) { change, _ -> change.consume() }
                        if (drag != null) { at(drag.position.x); horizontalDrag(drag.id) { at(it.position.x); it.consume() } }
                    }
                }
                .drawBehind {
                    val step = size.width / cols.size
                    val wide = minOf(step - 2.dp.toPx(), 24.dp.toPx()).coerceAtLeast(1f)
                    val round = CornerRadius(minOf(4.dp.toPx(), wide / 2))
                    drawLine(line, Offset(0f, size.height), Offset(size.width, size.height), 1.dp.toPx())
                    cols.forEachIndexed { i, d ->
                        if (d.sent == 0) return@forEachIndexed
                        val h = (d.sent.toFloat() / top * (size.height - 4.dp.toPx())).coerceAtLeast(3.dp.toPx())
                        val x = step * i + (step - wide) / 2
                        drawPath(Path().apply { addRoundRect(RoundRect(Rect(Offset(x, size.height - h), Size(wide, h)), topLeft = round, topRight = round)) }, if (lit < 0 || lit == i) bar else faint)
                    }
                },
        )
        Row(Modifier.fillMaxWidth().padding(top = 6.dp).clearAndSetSemantics { }, horizontalArrangement = Arrangement.SpaceBetween) {
            (if (cols.size > 4) listOf(cols.first(), cols[cols.lastIndex / 2], cols.last()) else listOf(cols.first(), cols.last())).distinct().forEach { Text(it.from.format(SHORT), style = Type.tiny.copy(color = Ui.textMuted)) }
        }
    }
}

// ---------- what changed ----------

/** The days a log goes over, newest first, each with what happened on it. */
fun logDays(items: List<Happened>): List<Pair<String, List<Happened>>> = items.groupBy { When.dayLine(it.at) }.toList()

@Composable
private fun LogPart(read: Read<OrgLog>, query: String) {
    val context = LocalContext.current
    val first = read.value!!
    // What "Show more" brought, and where it goes on from.
    var older by remember(read.path) { mutableStateOf<OrgLog?>(null) }
    val items = first.items + older?.items.orEmpty().filter { x -> first.items.none { it.id == x.id } }
    val before = if (older != null) older?.before else first.before
    Heading("What changed", if (items.isEmpty()) null else ({ Act("Download", look = Look.Ghost, icon = Ph.DownloadSimple) { shareCsv(context, query) } }))
    if (first.missing != null) com.teamofsilicons.beetle.accounts.Note("What was changed at Silicon Organizations is missing here right now: it isn’t answering.", Modifier.padding(bottom = 10.dp))
    if (items.isEmpty()) Hint("Nothing yet.", first = true)
    else Card {
        logDays(items).forEach { (day, some) ->
            Text(day, style = Type.small.copy(color = Ui.textMuted), modifier = Modifier.padding(start = 14.dp, end = 14.dp, top = 12.dp, bottom = 2.dp).semantics { heading() })
            some.forEach { e ->
                Row(Modifier.fillMaxWidth().semantics(mergeDescendants = true) { }.padding(horizontal = 14.dp, vertical = 6.dp)) {
                    Text(e.text, style = Type.body, modifier = Modifier.weight(1f))
                    Text(When.clock(e.at), style = Type.small, modifier = Modifier.padding(start = 12.dp, top = 2.dp))
                }
            }
        }
        Spacer(Modifier.height(8.dp))
    }
    if (before != null) Act("Show more", Modifier.padding(top = 10.dp)) {
        // A page can be empty while there is more: it goes on until something came, or the log is over.
        var from: String? = before
        for (n in 1..8) {
            val got = Beetle.api.get("${read.path}&before=${Api.enc(from ?: break)}", OrgLog.serializer())
            older = OrgLog(older?.items.orEmpty() + got.items, got.before)
            if (got.items.isNotEmpty()) break
            from = got.before
        }
    }
}

/** The whole log as a table, to keep or to send on. */
private suspend fun shareCsv(context: Context, query: String) {
    val org = Beetle.repo.me.value?.org?.orgId ?: "organization"
    val f = Beetle.api.fetch("/api/org/log.csv${query.replaceFirst('&', '?')}", File(context.cacheDir, "shared/logs/$org-changes.csv"))
    val uri = FileProvider.getUriForFile(context, context.packageName + ".files", f)
    val send = Intent(Intent.ACTION_SEND).setType("text/csv").putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    send.clipData = ClipData.newRawUri(f.name, uri)
    runCatching { context.startActivity(Intent.createChooser(send, f.name).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
}

// ---------- the pages ----------

@Composable
private fun Days() = Segmented(listOf("7" to "7 days", "30" to "30 days", "90" to "90 days"), Looking.days.toString(), Modifier.padding(top = 16.dp, bottom = 14.dp).fillMaxWidth(), stretch = true) { Looking.days = it.toInt() }

/** Everybody somebody may see, or one of their teams. */
@Composable
fun ActivityPart(nav: Nav) {
    val me = Beetle.repo.me.collectAsState().value ?: return
    val org = me.org ?: return
    val book = Orgs.book
    val teams = book.teams.value?.teams.orEmpty()
    val team = Looking.team.takeIf { t -> teams.any { it.id == t } }.orEmpty()
    val query = if (team.isEmpty()) "" else "&team=${Api.enc(team)}"
    val seen = book.activity("?from=${since(Looking.days)}$query")
    val log = book.log(query)
    Days()
    if (teams.isNotEmpty()) PickOne("Team", listOf("" to if (me.can.activity == "all") "Everybody" else "All your teams") + teams.map { it.id to it.name }, team) { Looking.team = it }
    Live(seen, log, book.teams, book.members) {
        val all = seen.value!!
        val members = book.members.value!!
        val people = all.people.sortedByDescending { it.lastSeen.orEmpty() }
        Card(Modifier.padding(top = 14.dp)) { DayChart(all.byDay) }
        Heading(plural(people.size, "person was here", "people were here"))
        if (people.isEmpty()) Hint("Nobody in these days.", first = true)
        else Card {
            people.forEach { p ->
                val m = members.members.firstOrNull { it.uuid == p.uuid }
                val here = if (m != null) lastHere(m.here, m.lastSeen) else if (members.all) "Not in ${org.title} any more" else if (p.lastSeen != null) "Last here ${When.short(p.lastSeen)}" else null
                ListRow(p.title, detail = listOfNotNull(here, plural(p.days, "day")).joinToString(" · "), leading = { Avatar(p.who, size = 38.dp) }, chevron = true, divider = p != people.last(), trailing = {
                    Column(horizontalAlignment = Alignment.End) { Text("${count(p.sent)} ${if (p.sent == 1) "message" else "messages"}", style = Type.small); calls(p.calls, p.seconds)?.let { Text(it, style = Type.small) } }
                }) { nav.go(Screen.OrgSeen(p.uuid)) }
            }
        }
        LogPart(log, query)
        Hint(FOOT)
        Spacer(Modifier.height(24.dp))
    }
}

/** What one person did: how much by day, how often, on what, and with whom. */
@Composable
private fun OnePerson(all: ActivityOf, p: Active?) {
    Card { DayChart(all.byDay) }
    Spacer(Modifier.height(10.dp))
    Card {
        Row(Modifier.fillMaxWidth().padding(vertical = 14.dp)) {
            Number(count(p?.days ?: 0), if (p?.days == 1) "day here" else "days here", Modifier.weight(1f))
            Number(count(p?.calls ?: 0), if (p?.calls == 1) "call" else "calls", Modifier.weight(1f))
        }
        ListRow("Used on", divider = false, trailing = { Text(p?.devices?.takeIf { it.isNotEmpty() }?.joinToString(", ") { kindName(it) } ?: "–", style = Type.small, textAlign = TextAlign.End) })
    }
    val silicons = p?.silicons.orEmpty()
    if (silicons.isNotEmpty()) {
        Heading("By silicon")
        Card { silicons.forEach { s -> ListRow(s.name, leading = { Avatar(faceOf(Uses(s.handle, s.name)), size = 34.dp) }, divider = s != silicons.last(), trailing = { Column(horizontalAlignment = Alignment.End) { Text("${count(s.sent)} ${if (s.sent == 1) "message" else "messages"}", style = Type.small); calls(s.calls, s.seconds)?.let { Text(it, style = Type.small) } } }) } }
    }
}

@Composable
fun SeenScreen(uuid: String, nav: Nav) {
    val org = Beetle.repo.me.collectAsState().value?.org
    val book = Orgs.book
    val query = "&person=${Api.enc(uuid)}"
    val seen = book.activity("?from=${since(Looking.days)}$query")
    val log = book.log(query)
    val still = book.members.value?.members?.firstOrNull { it.uuid == uuid }
    val one = seen.value?.people?.firstOrNull { it.uuid == uuid }
    Column(Modifier.fillMaxSize().background(LocalGround.current)) {
        TopBar(still?.title ?: one?.title ?: if (seen.value != null) "Somebody" else "", onBack = { nav.back() })
        PageBody {
            if (org == null) return@PageBody
            Days()
            Live(seen, log, book.members) {
                val who = still?.who ?: one?.who
                if (who != null) Row(Modifier.fillMaxWidth().padding(bottom = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                    Avatar(who, size = 34.dp)
                    Column(Modifier.weight(1f).padding(horizontal = 12.dp)) {
                        Text(who.name, style = Type.label)
                        Text(if (still != null) lastHere(still.here, still.lastSeen) else if (book.members.value!!.all) "Not in ${org.title} any more" else bare(who.id), style = Type.small)
                    }
                    if (still != null) Button("Their page", { nav.go(Screen.OrgMember(uuid)) }, look = Look.Ghost)
                }
                OnePerson(seen.value!!, one)
                LogPart(log, query)
                Hint(FOOT)
                Spacer(Modifier.height(24.dp))
            }
        }
    }
}

/** In Settings → Privacy: what the admins see about them, on the very page they see. */
@Composable
fun SeenOfMe() {
    val me = Beetle.repo.me.collectAsState().value ?: return
    val org = me.org ?: return
    val uuid = me.account?.uuid ?: return
    val seen = Orgs.book.activity("?from=${since(Looking.days)}&person=${Api.enc(uuid)}")
    val query = "&person=${Api.enc(uuid)}"
    val log = Orgs.book.log(query)
    Heading("What ${org.title}’s admins see about you")
    LaunchedEffect(log) { log.read() }
    Hint("${if (log.value != null) "The same page they see, with only you on it." else "The same numbers they see, only yours."} We keep it for 90 days.", first = true)
    Days()
    Live(seen) {
        OnePerson(seen.value!!, seen.value!!.people.firstOrNull())
        if (log.value != null) LogPart(log, query) else Hint("They also have a list of what was changed in ${org.title}, by you or about you.")
        Hint("They don’t see your messages. A silicon keeps a log of its work, and what you wrote to it can be in there: whoever looks after that silicon can open it, and that is noted.")
        Spacer(Modifier.height(24.dp))
    }
}
