package com.teamofsilicons.beetle.ui

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import com.teamofsilicons.beetle.Beetle

/** One line about what was just done, with a way to take it back: a toast can't carry a button. */
object Told {
    class Note(val text: String, val action: String?, val secs: Int, val run: () -> Unit)
    var now by mutableStateOf<Note?>(null)
        private set

    /** What its button does is done for the account it was said in. */
    fun say(text: String, action: String? = null, secs: Int = if (action != null) 8 else 4, run: () -> Unit = {}) { val seat = Beetle.seat; now = Note(text, action, secs) { seat.inside(run) } }
    fun clear() { now = null }
}

/** Drawn once, over every page. */
@Composable
fun ToldBar(modifier: Modifier = Modifier) {
    val note = Told.now
    var shown by remember { mutableStateOf(note) }
    if (note != null) shown = note
    LaunchedEffect(note) { if (note != null) { delay(note.secs * 1000L); if (Told.now === note) Told.clear() } }
    AnimatedVisibility(note != null, modifier, enter = fadeIn() + slideInVertically { it / 2 }, exit = fadeOut() + slideOutVertically { it / 2 }) {
        val n = shown ?: return@AnimatedVisibility
        Row(
            Modifier.navigationBarsPadding().imePadding().padding(14.dp).fillMaxWidth().clip(Shapes.container).background(Ui.primary).heightIn(min = 48.dp).padding(start = 14.dp, end = 4.dp)
                .semantics { liveRegion = LiveRegionMode.Polite },
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(n.text, style = Type.small.copy(color = Color.White), modifier = Modifier.weight(1f).padding(vertical = 10.dp))
            if (n.action != null) Text(
                n.action, style = Type.label.copy(color = Color.White),
                modifier = Modifier.clip(Shapes.control).clickable(role = Role.Button) { Told.clear(); n.run() }.padding(horizontal = 14.dp, vertical = 14.dp),
            )
        }
    }
}
