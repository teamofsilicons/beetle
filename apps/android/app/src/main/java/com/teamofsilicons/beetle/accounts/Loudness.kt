package com.teamofsilicons.beetle.accounts

import android.app.TimePickerDialog
import android.text.format.DateFormat
import androidx.compose.foundation.background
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
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.data.AccountHere
import com.teamofsilicons.beetle.data.BeetleJson
import com.teamofsilicons.beetle.data.decode
import com.teamofsilicons.beetle.data.json
import com.teamofsilicons.beetle.feel.Feel
import com.teamofsilicons.beetle.net.ApiError
import com.teamofsilicons.beetle.org.PickOne
import com.teamofsilicons.beetle.org.Picked
import com.teamofsilicons.beetle.ui.AccountFace
import com.teamofsilicons.beetle.ui.Button
import com.teamofsilicons.beetle.ui.Card
import com.teamofsilicons.beetle.ui.ListRow
import com.teamofsilicons.beetle.ui.SectionLabel
import com.teamofsilicons.beetle.ui.Shapes
import com.teamofsilicons.beetle.ui.Sheet
import com.teamofsilicons.beetle.ui.Told
import com.teamofsilicons.beetle.ui.Toggle
import com.teamofsilicons.beetle.ui.Type
import com.teamofsilicons.beetle.ui.Ui
import com.teamofsilicons.beetle.ui.bare
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.format.TextStyle
import java.util.Date
import java.util.Locale
import java.time.ZonedDateTime

// How loud each account is: mute, and quiet hours. They belong to the account and hold on every device of it; what this phone is
// set to stays on top of them (docs/organizations.md, "Notifications, for each account"; web/loudness.js). Nobody with one
// account and no organization sees any of it.

/** Nothing shows or sounds [until] then, or until they turn it off; messages are only counted. */
@Serializable
data class Mute(val until: String? = null, val calls: Boolean = true) {
    fun holds(now: Instant = Instant.now()): Boolean = until == null || runCatching { Instant.parse(until) }.getOrNull()?.isAfter(now) == true
}

/** Messages show without a sound. 1 is Monday, and a night belongs to the day it begins on. */
@Serializable
data class QuietHours(val days: List<Int> = (1..7).toList(), val from: String = "22:00", val to: String = "07:00", val tz: String? = null, val calls: Boolean = false) {
    fun hold(at: Instant = Instant.now()): Boolean {
        val t: ZonedDateTime = at.atZone(runCatching { ZoneId.of(tz) }.getOrDefault(ZoneId.systemDefault()))
        val now = t.toLocalTime(); val a = parsed(from); val b = parsed(to)
        val today = t.dayOfWeek.value in days
        return if (a < b) today && now >= a && now < b else (today && now >= a) || (t.minusDays(1).dayOfWeek.value in days && now < b)
    }
}

@Serializable
data class Loud(val mute: Mute? = null, val quiet: QuietHours? = null) {
    val muted: Boolean get() = mute?.holds() == true
    val quietNow: Boolean get() = quiet?.hold() == true
}

/** What Beetle last said of one account, and changing it: shown at once, and put back when it couldn't be kept. */
class Loudness(private val seat: Seat) {
    // Kept on the phone: a look in the background goes by it, also before Beetle has answered anything.
    private val _now = MutableStateFlow(seat.prefs.loud?.let { runCatching { BeetleJson.decodeFromString(Loud.serializer(), it) }.getOrNull() })
    val now: StateFlow<Loud?> = _now
    /** Nothing of this account shows now; or it shows without a sound. Where Beetle pushes, it sees to both itself. */
    val muted: Boolean get() = _now.value?.muted == true
    val quiet: Boolean get() = _now.value?.quietNow == true

    fun heard(l: Loud) {
        if (l != _now.value) { _now.value = l; seat.prefs.loud = BeetleJson.encodeToString(Loud.serializer(), l) }
        Beetle.accounts.louder(seat, l)
    }
    suspend fun read() { try { heard(seat.api.get("/api/notify").decode<Loud>()) } catch (_: ApiError) { } }

    suspend fun mute(m: Mute?) = put(was().copy(mute = m), "mute" to (m?.let { json("until" to (it.until ?: JsonNull), "calls" to it.calls) } ?: JsonNull))
    suspend fun quiet(q: QuietHours?) = put(was().copy(quiet = q), "quiet" to (q?.let { BeetleJson.encodeToJsonElement(QuietHours.serializer(), it) } ?: JsonNull))

    private fun was() = _now.value ?: Loud()
    private suspend fun put(next: Loud, what: Pair<String, JsonElement>) {
        val was = _now.value
        heard(next)
        try { heard(seat.api.put("/api/notify", json(what)).decode<Loud>()) } catch (e: ApiError) { heard(was ?: Loud()); if (was == null) Beetle.accounts.read(); throw e }
    }
}

// ---------- in words ----------

object LoudWords {
    val every = (1..7).toList()
    fun day(d: Int, long: Boolean = false): String = DayOfWeek.of(d).getDisplayName(if (long) TextStyle.FULL else TextStyle.SHORT, Locale.getDefault())
    fun days(days: List<Int>): String = when (days.sorted()) { every -> "every day"; (1..5).toList() -> "on weekdays"; listOf(6, 7) -> "on weekends"; else -> "on ${days.sorted().joinToString(", ") { day(it) }}" }
    /** "Muted until tomorrow, 8:00", "Quiet from 22:00 to 7:00, every day". [time] says a time as this phone does. */
    fun of(l: Loud?, time: (String) -> String): String = when {
        l == null -> ""
        l.muted -> listOf("Muted", untilWords(l.mute?.until)).filter { it.isNotEmpty() }.joinToString(" ")
        l.quiet != null -> "Quiet from ${time(l.quiet.from)} to ${time(l.quiet.to)}, ${days(l.quiet.days)}"
        else -> "Tells you everything"
    }
}

private fun parsed(hhmm: String): LocalTime = runCatching { LocalTime.parse(hhmm) }.getOrDefault(LocalTime.of(22, 0))

@Composable
private fun rememberClock(): (String) -> String {
    val context = LocalContext.current
    val f = remember(context) { DateFormat.getTimeFormat(context) }
    return { hhmm -> f.format(Date.from(LocalDate.now().atTime(parsed(hhmm)).atZone(ZoneId.systemDefault()).toInstant())) }
}

// ---------- in Settings ----------

/** What is set for one account. [name]: how it is called in a sentence. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun LoudRows(seat: Seat, name: String) {
    val loud = seat.loudness
    val now = loud.now.collectAsState().value
    val clock = rememberClock()
    val context = LocalContext.current
    fun doing(run: suspend () -> Unit) { seat.scope.launch { try { run() } catch (e: ApiError) { Told.say(e.saying) } } }
    LaunchedEffect(seat) { loud.read() }

    val mute = now?.mute?.takeIf { it.holds() }
    val tomorrow = remember { LocalDate.now().plusDays(1).atTime(8, 0).atZone(ZoneId.systemDefault()).toInstant() }
    val choices = buildList {
        add("" to "Off")
        if (mute?.until != null) add("is" to untilWords(mute.until).replaceFirstChar { it.uppercase() })
        add("hour" to "For 1 hour"); add("tomorrow" to "Until tomorrow, ${clock("08:00")}"); add("on" to "Until I turn it off")
    }
    Card {
        Below("Mute $name", "Nothing shows and nothing sounds. Messages are only counted.", divider = true) {
            PickOne("Mute $name", choices, if (mute == null) "" else if (mute.until != null) "is" else "on") { v ->
                val calls = mute?.calls != false
                when (v) { "" -> doing { loud.mute(null) }; "is" -> {}; "on" -> doing { loud.mute(Mute(null, calls)) }; else -> doing { loud.mute(Mute((if (v == "hour") Instant.now().plusSeconds(3600) else tomorrow).toString(), calls)) } }
            }
        }
        if (mute != null) Switch("Calls still ring", "While it’s muted.", mute.calls) { doing { loud.mute(mute.copy(calls = it)) } }
        val quiet = now?.quiet
        // The clock they see while they choose is the one it goes by.
        fun keep(q: QuietHours) = doing { loud.quiet(q.copy(tz = ZoneId.systemDefault().id)) }
        Switch("Quiet hours", "Messages show without a sound.", quiet != null, divider = quiet != null) { on -> if (on) keep(QuietHours()) else doing { loud.quiet(null) } }
        if (quiet != null) {
            fun pick(at: String, other: String, set: (String) -> Unit) {
                val t = parsed(at)
                TimePickerDialog(context, { _, h, m -> "%02d:%02d".format(Locale.US, h, m).let { if (it == other) Told.say("From and to can’t be the same time.") else if (it != at) set(it) } }, t.hour, t.minute, DateFormat.is24HourFormat(context)).show()
            }
            Below("From and to", null, divider = true) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Picked(clock(quiet.from), "time it starts") { pick(quiet.from, quiet.to) { keep(quiet.copy(from = it)) } }
                    Text("to", style = Type.body.copy(color = Ui.secondary))
                    Picked(clock(quiet.to), "time it ends") { pick(quiet.to, quiet.from) { keep(quiet.copy(to = it)) } }
                }
            }
            Below("Days", if (quiet.from > quiet.to) "A night belongs to the day it begins on." else null, divider = true) {
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    LoudWords.every.forEach { d ->
                        val on = d in quiet.days
                        Box(
                            Modifier.clip(Shapes.control).background(if (on) Ui.accentSubtle else Ui.muted)
                                .toggleable(on, role = Role.Checkbox) { want ->
                                    val days = if (want) (quiet.days + d).sorted() else quiet.days - d
                                    Feel.tick()
                                    if (days.isEmpty()) Told.say("Quiet hours need at least one day. Turn them off instead.") else keep(quiet.copy(days = days))
                                }.heightIn(min = 40.dp).widthIn(min = 44.dp).padding(horizontal = 8.dp).semantics { contentDescription = LoudWords.day(d, long = true) },
                            contentAlignment = Alignment.Center,
                        ) { Text(LoudWords.day(d), style = Type.label.copy(color = if (on) Ui.accentStrong else Ui.secondary), modifier = Modifier.clearAndSetSemantics { }) }
                    }
                }
            }
            Switch("Calls still ring", "In quiet hours.", quiet.calls, divider = false) { keep(quiet.copy(calls = it)) }
        }
    }
}

@Composable
private fun Switch(title: String, about: String, on: Boolean, divider: Boolean = true, set: (Boolean) -> Unit) =
    ListRow(title, detail = about, divider = divider, trailing = { Box(Modifier.semantics(mergeDescendants = true) { contentDescription = "$title. $about" }) { Toggle(on, { Feel.tick(); set(it) }) } })

/** A row whose control needs the width: it is under its words. */
@Composable
private fun Below(title: String, about: String?, divider: Boolean, control: @Composable () -> Unit) {
    Column(Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 12.dp)) {
        Text(title, style = Type.label)
        if (about != null) Text(about, style = Type.small, modifier = Modifier.padding(top = 2.dp))
        Spacer(Modifier.height(10.dp))
        control()
    }
    if (divider) Box(Modifier.padding(start = 14.dp).fillMaxWidth().height(1.dp).background(Ui.borderSubtle))
}

/** The part about accounts of Settings → Notifications: the one on screen, and the others under it, each with the same in a sheet. */
@Composable
fun AccountsLoud() {
    val rows = rememberAccounts()
    val seat = Beetle.seat
    val me = seat.repo.me.collectAsState().value
    if (rows.size < 2 && me?.org == null) return
    SectionLabel(me?.org?.let { "${it.title}, on all your devices" } ?: "This account, on all your devices")
    LoudRows(seat, me?.org?.title ?: "your individual account")
    val others = rows.drop(1).filter { it.state == "ok" }.mapNotNull { a -> Beetle.accounts.byKey(a.id)?.let { a to it } }
    if (others.isEmpty()) return
    var open by remember { mutableStateOf<Pair<AccountHere, Seat>?>(null) }
    val clock = rememberClock()
    SectionLabel("Your other accounts")
    Card {
        others.forEach { (a, s) ->
            LaunchedEffect(s) { s.loudness.read() }
            val loud = s.loudness.now.collectAsState().value
            ListRow(a.title, detail = LoudWords.of(loud, clock).ifEmpty { null }, leading = { AccountFace(a.who, a.org, size = 36.dp) }, chevron = true, divider = a !== others.last().first) { open = a to s }
        }
    }
    open?.let { (a, s) ->
        Sheet({ open = null }, title = a.title) {
            // (The sheet scrolls by itself.)
            Column(Modifier.padding(horizontal = 14.dp)) {
                Text("${bare(a.who.id)}, on every device you use it on.", style = Type.small, modifier = Modifier.padding(start = 6.dp, bottom = 12.dp))
                LoudRows(s, a.org?.name ?: "your individual account")
                Button("Done", { open = null }, Modifier.fillMaxWidth().padding(top = 16.dp), big = true)
            }
        }
    }
}
