package com.teamofsilicons.beetle.trust

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.data.Who
import com.teamofsilicons.beetle.ui.Card
import com.teamofsilicons.beetle.ui.ListRow
import com.teamofsilicons.beetle.ui.Ph
import com.teamofsilicons.beetle.ui.Shapes
import com.teamofsilicons.beetle.ui.Type
import com.teamofsilicons.beetle.ui.Ui
import kotlinx.serialization.json.JsonObject

/** One that isn't their own: made by somebody else, or an organization's that they didn't make. Whoever made one knows what it is. */
@Composable
fun aiOf(who: Who?): Boolean {
    if (who == null || !who.isSilicon) return false
    val mine by Beetle.repo.silicons.collectAsState()
    val me = Beetle.repo.me.collectAsState().value?.account?.id
    val s = mine.firstOrNull { (who.uuid != null && it.uuid == who.uuid) || it.id == who.id } ?: return true
    return if (s.org != null) s.maker?.id != me else s.role == "guest"
}

/** "AI", beside the name of a silicon where somebody may not know yet (docs/trust.md, "The mark"). */
@Composable
fun AiMark(modifier: Modifier = Modifier, onDark: Boolean = false) = Text(
    "AI", style = Type.tiny.copy(color = if (onDark) Color.White else Ui.secondary, fontWeight = FontWeight(600)), maxLines = 1,
    modifier = modifier.clip(Shapes.control).background(if (onDark) Color.White.copy(alpha = 0.22f) else Ui.muted).padding(horizontal = 6.dp, vertical = 2.dp),
)

/** A person's or a silicon's page: say that something is wrong, and not hear from them any more. */
@Composable
fun SayRows(who: Who) {
    if (who.id.isBlank() || who.me || who.deleted) return
    val trust = Trust.now
    var report by remember { mutableStateOf(false) }
    var block by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { if (trust.blocks == null) trust.readBlocks() }
    val blocked = trust.blocked(who.id)
    Spacer(Modifier.height(22.dp))
    Card {
        ListRow(if (blocked) "Unblock" else "Block", icon = Ph.Prohibit, danger = !blocked) { block = true }
        ListRow("Report", icon = Ph.Flag, danger = true, divider = false) { report = true }
    }
    if (report) ReportSheet(About.one(who.id)) { report = false }
    if (block) { if (blocked) UnblockSheet(who.id, who.label) { block = false } else BlockSheet(who.id, who.label) { block = false } }
}

/** Under what somebody new wrote: the same two, in few words. */
@Composable
fun SayLine(who: Who?, modifier: Modifier = Modifier) {
    if (who == null || who.id.isBlank()) return
    var report by remember { mutableStateOf(false) }
    var block by remember { mutableStateOf(false) }
    Row(modifier) { Quiet("Block") { block = true }; Quiet("Report") { report = true } }
    if (report) ReportSheet(About.one(who.id)) { report = false }
    if (block) BlockSheet(who.id, who.label) { block = false }
}

/** On an invitation that isn't accepted yet. */
@Composable
fun ReportLink(about: JsonObject, modifier: Modifier = Modifier) {
    var open by remember { mutableStateOf(false) }
    Quiet("Report", modifier) { open = true }
    if (open) ReportSheet(about) { open = false }
}

@Composable
private fun Quiet(words: String, modifier: Modifier = Modifier, onClick: () -> Unit) = Row(
    modifier.clip(Shapes.control).clickable(role = Role.Button, onClick = onClick).heightIn(min = 44.dp).padding(horizontal = 12.dp), verticalAlignment = Alignment.CenterVertically,
) { Text(words, style = Type.small.copy(color = Ui.secondary)) }

/** In a group, what somebody blocked wrote: one line, until it is opened. */
@Composable
fun Folded(name: String, onOpen: () -> Unit) = Column(Modifier.fillMaxWidth().padding(vertical = 2.dp)) {
    Row(Modifier.clip(Shapes.container).clickable(role = Role.Button, onClickLabel = "Show it", onClick = onOpen).background(Ui.muted).heightIn(min = 44.dp).padding(horizontal = 12.dp), verticalAlignment = Alignment.CenterVertically) {
        Text("A message from $name, who you blocked", style = Type.small)
    }
}
