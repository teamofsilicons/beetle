package com.teamofsilicons.beetle.trust

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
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
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.net.Api
import com.teamofsilicons.beetle.org.Act
import com.teamofsilicons.beetle.org.Confirm
import com.teamofsilicons.beetle.org.FaceRow
import com.teamofsilicons.beetle.org.Hint
import com.teamofsilicons.beetle.org.Lines
import com.teamofsilicons.beetle.org.doing
import com.teamofsilicons.beetle.ui.Avatar
import com.teamofsilicons.beetle.ui.Button
import com.teamofsilicons.beetle.ui.Card
import com.teamofsilicons.beetle.ui.Look
import com.teamofsilicons.beetle.ui.Shapes
import com.teamofsilicons.beetle.ui.Sheet
import com.teamofsilicons.beetle.ui.Told
import com.teamofsilicons.beetle.ui.Type
import com.teamofsilicons.beetle.ui.Ui
import com.teamofsilicons.beetle.ui.bare

// Blocking somebody, and letting them write again (docs/trust.md, "Blocking"). The words are Beetle's; names are filled in here.

private fun String.named(name: String, silicon: String = "") = replace("{name}", name).replace("{silicon}", silicon)

/** Asked first; then it is said, with the way back, and silicons of theirs the other still has are offered. */
@Composable
fun BlockSheet(id: String, name: String, onDone: () -> Unit) {
    val trust = Trust.now
    var busy by remember { mutableStateOf(false) }
    var still by remember { mutableStateOf<List<StillIn>>(emptyList()) }
    LaunchedEffect(Unit) { if (trust.blocks == null) trust.readBlocks() }
    val w = trust.blocks?.words
    if (still.isNotEmpty() && w != null) {
        Sheet(onDone, title = w.done.named(name)) {
            Column(Modifier.padding(horizontal = 20.dp).padding(bottom = 14.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                still.forEach { s ->
                    Text(w.still.text.named(name, s.name), style = Type.body)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        fun off() { still = still - s; if (still.isEmpty()) onDone() }
                        Button(w.still.leave.named(name, s.name), ::off, Modifier.weight(1f), look = Look.Secondary)
                        Act(w.still.out.named(name, s.name), Modifier.weight(1f)) { Beetle.api.delete("/api/silicons/${Api.enc(s.handle)}/share/guests/${Api.enc(id)}"); off() }
                    }
                }
            }
        }
        return
    }
    if (w == null) { Sheet(onDone, title = name) { Column(Modifier.padding(20.dp)) { Lines(2) } }; return }
    Confirm(w.ask.title.named(name), w.ask.text.named(name), w.ask.button.named(name), onDone, no = w.ask.cancel, danger = true, busy = busy, more = w.ask.more?.let { { Text(it.named(name), style = Type.small, modifier = Modifier.padding(top = 8.dp)) } }) {
        busy = true
        doing({ busy = false }) {
            val got = trust.block(id)
            Told.say((if (got.block.calls) w.done else w.calls).named(name), w.undo) { doing { trust.unblock(id) } }
            if (got.still.guests.isEmpty()) onDone() else still = got.still.guests
        }
    }
}

@Composable
fun UnblockSheet(id: String, name: String, onDone: () -> Unit) {
    val trust = Trust.now
    var busy by remember { mutableStateOf(false) }
    val w = trust.blocks?.words?.unblock ?: return
    Confirm(w.title.named(name), w.text.named(name), w.button, onDone, no = w.cancel, busy = busy) { busy = true; doing({ busy = false }) { trust.unblock(id); onDone() } }
}

/** In Settings: who is blocked. */
@Composable
fun BlockedPart() {
    val trust = Trust.now
    var out by remember { mutableStateOf<BlockedOne?>(null) }
    LaunchedEffect(Unit) { trust.readBlocks() }
    val now = trust.blocks ?: return Lines(3)
    Spacer(Modifier.height(16.dp))
    if (now.items.isEmpty()) Hint(now.words.none, first = true)
    else Card { now.items.forEach { b -> FaceRow({ Avatar(b.who, size = 38.dp) }, b.name, bare(b.id), b != now.items.last()) { Button(now.words.unblock.button, { out = b }, Modifier.semantics { contentDescription = now.words.unblock.title.named(b.name) }, look = Look.Secondary) } } }
    out?.let { b -> UnblockSheet(b.id, b.name) { out = null } }
}

/** In place of the field in a chat with somebody who is blocked. */
@Composable
fun BlockedBar(id: String, name: String) {
    val trust = Trust.now
    var out by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { if (trust.blocks == null) trust.readBlocks() }
    val w = trust.blocks?.words ?: return
    Row(Modifier.fillMaxWidth().padding(12.dp).clip(Shapes.container).background(Ui.muted).padding(start = 14.dp, end = 8.dp, top = 8.dp, bottom = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(w.done.named(name), style = Type.body, modifier = Modifier.weight(1f).padding(end = 10.dp))
        Button(w.unblock.button, { out = true }, look = Look.Secondary)
    }
    if (out) UnblockSheet(id, name) { out = false }
}
