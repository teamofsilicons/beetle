package com.teamofsilicons.beetle.today

import android.text.format.DateFormat
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.data.decode
import com.teamofsilicons.beetle.data.json
import com.teamofsilicons.beetle.net.ApiError
import com.teamofsilicons.beetle.trust.Linked
import com.teamofsilicons.beetle.trust.dayAndMonth
import com.teamofsilicons.beetle.ui.Button
import com.teamofsilicons.beetle.ui.Card
import com.teamofsilicons.beetle.ui.Choice
import com.teamofsilicons.beetle.ui.Labeled
import com.teamofsilicons.beetle.ui.ListRow
import com.teamofsilicons.beetle.ui.Look
import com.teamofsilicons.beetle.ui.Ph
import com.teamofsilicons.beetle.ui.PhIcon
import com.teamofsilicons.beetle.ui.PickSheet
import com.teamofsilicons.beetle.ui.SectionLabel
import com.teamofsilicons.beetle.ui.Segmented
import com.teamofsilicons.beetle.ui.Shapes
import com.teamofsilicons.beetle.ui.Toggle
import com.teamofsilicons.beetle.ui.Told
import com.teamofsilicons.beetle.ui.Type
import com.teamofsilicons.beetle.ui.Ui
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject
import java.time.LocalDate
import java.time.YearMonth
import java.time.format.DateTimeFormatter
import java.util.Locale

// Settings, General: what Beetle celebrates with them, and their birthday. The words come with the answer, the same as
// everywhere. Only the day is written here, as their language writes a day and a month, and never with a year: Beetle doesn't
// know it, and doesn't ask. Nothing of this page is counted.

@Serializable
data class ShowChoice(val id: String, val title: String = "", val text: String = "")
@Serializable
data class ChangeDay(val text: String = "", val url: String = "")
@Serializable
data class AddDay(val text: String = "", val button: String = "", val day: String = "", val month: String = "", val save: String = "")
@Serializable
data class Birthday(val title: String = "", val on: Boolean = false, val day: String? = null, val text: String = "", val change: ChangeDay? = null, val add: AddDay? = null)
@Serializable
data class CelebrationsView(val title: String = "", val show: String = "", val choices: List<ShowChoice> = emptyList(), val birthday: Birthday? = null, val said: String? = null)

// (A year that has a 29 February, only to write a day with.)
private const val LEAP = 2000
private fun written(d: LocalDate, pattern: String): String = Locale.getDefault().let { l -> DateTimeFormatter.ofPattern(DateFormat.getBestDateTimePattern(l, pattern), l).format(d) }
internal fun daysIn(month: Int): Int = YearMonth.of(LEAP, month).lengthOfMonth()

@Composable
fun CelebrationRows() {
    val api = Beetle.api
    val scope = Beetle.seat.scope
    var state by remember { mutableStateOf<CelebrationsView?>(null) }
    var busy by remember { mutableStateOf(false) }
    var adding by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { try { state = api.get("/api/celebrations").decode() } catch (_: ApiError) { /* the next time the page opens */ } }
    val s = state ?: return
    fun put(body: JsonObject) {
        if (busy) return
        busy = true
        scope.launch {
            try {
                val got = api.put("/api/celebrations", body).decode<CelebrationsView>()
                state = got; adding = false
                got.said?.let { Told.say(it.replace("{date}", got.birthday?.day?.let(::dayAndMonth).orEmpty())) }
            } catch (e: ApiError) { Told.say(e.saying) }
            busy = false
        }
    }
    SectionLabel(s.title)
    Card {
        Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Segmented(s.choices.map { it.id to it.title }, s.show, Modifier.fillMaxWidth(), stretch = true, plain = true) { put(json("show" to it)) }
            s.choices.firstOrNull { it.id == s.show }?.text?.takeIf { it.isNotBlank() }?.let { Text(it, style = Type.small) }
        }
        val b = s.birthday ?: return@Card
        Box(Modifier.padding(start = 14.dp).fillMaxWidth().heightIn(min = 1.dp, max = 1.dp).background(Ui.borderSubtle))
        ListRow(b.title, divider = false, trailing = {
            Box(Modifier.semantics(mergeDescendants = true) { contentDescription = b.title }) { Toggle(b.on, { put(json("birthday" to it)) }, enabled = !busy) }
        })
        val under = Modifier.padding(start = 14.dp, end = 14.dp, bottom = 12.dp)
        if (b.day != null) Column(under, verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(b.text.replace("{date}", dayAndMonth(b.day)), style = Type.small)
            b.change?.let { c -> Linked(c.text, Regex("\\[([^\\]]+)]").findAll(c.text).associate { it.groupValues[1] to c.url }, style = Type.small) }
        }
        b.add?.let { a ->
            Column(under, verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(a.text, style = Type.small)
                if (!adding) Button(a.button, { adding = true }, look = Look.Secondary)
                else Chooser(a, busy) { put(json("day" to it)) }
            }
        }
    }
}

/** The day and the month of it. */
@Composable
private fun Chooser(a: AddDay, busy: Boolean, save: (String) -> Unit) {
    var month by remember { mutableStateOf(1) }
    var day by remember { mutableStateOf(1) }
    var picking by remember { mutableStateOf<String?>(null) }
    val name = { m: Int -> written(LocalDate.of(LEAP, m, 1), "LLLL") }
    @Composable fun Pick(label: String, now: String, modifier: Modifier) = Box(modifier) {
        Labeled(label) {
            Row(
                Modifier.fillMaxWidth().clip(Shapes.control).background(Ui.muted).clickable(role = Role.DropdownList) { picking = label }.heightIn(min = 44.dp).padding(horizontal = 12.dp).semantics(mergeDescendants = true) { contentDescription = label },
                verticalAlignment = Alignment.CenterVertically,
            ) { Text(now, style = Type.body, maxLines = 1, modifier = Modifier.weight(1f)); PhIcon(Ph.CaretDown, size = 14.dp, tint = Ui.textMuted) }
        }
    }
    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Pick(a.day, day.toString(), Modifier.weight(1f))
        Pick(a.month, name(month), Modifier.weight(2f))
    }
    Button(a.save, { save("%02d-%02d".format(Locale.ROOT, month, day)) }, busy = busy)
    when (picking) {
        a.day -> PickSheet(a.day, (1..daysIn(month)).map { Choice(it.toString(), it.toString(), "") }, day.toString(), { picking = null }) { day = it.toInt() }
        a.month -> PickSheet(a.month, (1..12).map { Choice(it.toString(), name(it), "") }, month.toString(), { picking = null }) { month = it.toInt(); day = day.coerceAtMost(daysIn(month)) }
    }
}
