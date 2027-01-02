package com.teamofsilicons.beetle.ui.chat

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.teamofsilicons.beetle.accounts.own
import com.teamofsilicons.beetle.data.Entry
import com.teamofsilicons.beetle.data.Live
import com.teamofsilicons.beetle.data.Who
import com.teamofsilicons.beetle.data.WorkRuns
import com.teamofsilicons.beetle.ui.Ph
import com.teamofsilicons.beetle.ui.PhIcon
import com.teamofsilicons.beetle.ui.Shapes
import com.teamofsilicons.beetle.ui.Type
import com.teamofsilicons.beetle.ui.Ui
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * The lines of work that are open, by turn: a line that gets another turn, or comes back into sight, is as it was left.
 * Kept while the app runs.
 */
private object WorkOpen {
    private val ids by own { mutableStateMapOf<String, Boolean>() }
    private fun name(e: Entry, inside: Boolean) = if (inside) "in:${e.id}" else e.id

    fun has(turns: List<Entry>, inside: Boolean): Boolean = turns.any { ids.containsKey(name(it, inside)) }
    fun turn(turns: List<Entry>, inside: Boolean) {
        // One turn that is open to its steps is open to them too once it is among several.
        val both = turns.size == 1 && !inside
        if (has(turns, inside)) turns.forEach { ids.remove(name(it, inside)); if (both) ids.remove(name(it, true)) }
        else turns.firstOrNull()?.let { ids[name(it, inside)] = true; if (both) ids[name(it, true)] = true }
    }
}

/**
 * What a silicon's turns did when their words went over DM, or when they said nothing: a quiet line. Opened, one turn
 * shows its steps, several show a line each.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun WorkLine(turns: List<Entry>, inside: Boolean = false, again: (() -> Unit)? = null) {
    val one = turns.singleOrNull()
    val err = one?.errorText
    val opens = turns.any { it.steps.isNotEmpty() }
    val open = opens && WorkOpen.has(turns, inside)
    val line = remember { BringIntoViewRequester() }
    val scope = rememberCoroutineScope()
    Column(Modifier.fillMaxWidth().padding(vertical = if (inside) 0.dp else 4.dp).then(if (inside) Modifier else Modifier.animateContentSize())) {
        Row(
            Modifier.bringIntoViewRequester(line).clip(Shapes.control).clickable(enabled = opens, onClickLabel = if (open) "Close" else "Open") {
                WorkOpen.turn(turns, inside)
                // The thread grows upwards: however much came under it, the line itself stays in sight.
                if (!open) scope.launch { delay(350); line.bringIntoView() }
            }.padding(horizontal = 6.dp, vertical = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (!inside || err != null) {
                PhIcon(if (err != null) Ph.Warning else Ph.Sparkle, size = 14.dp, tint = if (err != null) Ui.warning else Ui.textMuted)
                Spacer(Modifier.width(6.dp))
            }
            Text(err ?: WorkRuns.words(turns), style = Type.tiny.copy(fontSize = 12.sp, color = Ui.textMuted), maxLines = if (err != null) 4 else 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
            if (opens) PhIcon(if (open) Ph.CaretUp else Ph.CaretDown, size = 12.dp, tint = Ui.faint, modifier = Modifier.padding(start = 4.dp))
        }
        if (err != null && !inside) {
            var told by remember(one.id) { mutableStateOf(false) }
            val detail = one.detail?.takeIf { one.cause == "start" && it.isNotBlank() }
            Row(Modifier.padding(start = 20.dp)) {
                if (again != null) com.teamofsilicons.beetle.ui.Button("Ask again", again, look = com.teamofsilicons.beetle.ui.Look.Ghost)
                if (detail != null) com.teamofsilicons.beetle.ui.Button("What happened", { told = !told }, look = com.teamofsilicons.beetle.ui.Look.Ghost)
            }
            if (told && detail != null) androidx.compose.foundation.text.selection.SelectionContainer { Text(detail, style = Type.small, modifier = Modifier.padding(start = 26.dp, bottom = 4.dp)) }
        }
        if (open) {
            if (one != null) Steps(one, inside)
            else Row(Modifier.fillMaxWidth().padding(start = 12.dp, top = 2.dp).height(IntrinsicSize.Min)) {
                Box(Modifier.width(1.dp).fillMaxHeight().background(Ui.border))
                Column(Modifier.weight(1f).padding(start = 2.dp)) { turns.forEach { WorkLine(listOf(it), inside = true) } }
            }
        }
    }
}

@Composable
private fun Steps(e: Entry, inside: Boolean) {
    Column(Modifier.padding(start = if (inside) 6.dp else 26.dp, top = 2.dp, bottom = if (inside) 4.dp else 0.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        e.steps.forEach { s ->
            Text(s.label.ifBlank { s.kind }, style = Type.small.copy(color = Ui.secondary), maxLines = 1)
            if (s.detail.isNotBlank() && s.kind != "think") Text(s.detail, style = Type.tiny, maxLines = 3, overflow = TextOverflow.Ellipsis)
        }
    }
}

/**
 * A turn that only worked is over: its row at the end closes in a moment instead of being gone, so that what is above
 * comes down to its place without a jump. Its time and steps are in the line of work by then.
 */
class LeavingLive {
    /** What the row showed last; null when it is gone. */
    var last by mutableStateOf<Live?>(null)
        private set

    @Composable
    fun Follow(live: Live?) {
        LaunchedEffect(live) { if (live != null) last = live else if (last != null) { delay(TIME + 60L); last = null } }
    }

    @Composable
    fun Row(live: Live?, who: Who) {
        AnimatedVisibility(visible = live != null, enter = EnterTransition.None, exit = shrinkVertically(tween(TIME)) + fadeOut(tween(TIME / 2))) {
            (live ?: last)?.let { LiveRow(it, who) }
        }
    }

    private companion object { const val TIME = 220 }
}
