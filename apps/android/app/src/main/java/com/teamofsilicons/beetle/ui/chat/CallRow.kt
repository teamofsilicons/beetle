package com.teamofsilicons.beetle.ui.chat

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.teamofsilicons.beetle.data.CallCard
import com.teamofsilicons.beetle.ui.Ph
import com.teamofsilicons.beetle.ui.PhFill
import com.teamofsilicons.beetle.ui.PhIcon
import com.teamofsilicons.beetle.ui.Shapes
import com.teamofsilicons.beetle.ui.Type
import com.teamofsilicons.beetle.ui.Ui

/**
 * A call between the messages, where it happened: a small card in the middle, as the day over a stretch of them is.
 * It opens the call. One nobody talked on offers to call, and one that goes on to come onto it ([joins]: this Beetle
 * can). [ring] calls the chat, which is also how the one that goes on in it is joined; null where it can't be called.
 */
@Composable
fun CallRow(call: CallCard, joins: Boolean, ring: (() -> Unit)?, onOpen: () -> Unit) {
    val going = call.how == "going"
    val tone = if (call.how == "missed") Ui.coral else if (going) Ui.green else null
    Box(Modifier.fillMaxWidth().padding(vertical = 4.dp), contentAlignment = Alignment.Center) {
        Row(Modifier.widthIn(max = 420.dp).clip(Shapes.overlay).background(Ui.background).border(1.dp, Ui.border, Shapes.overlay), verticalAlignment = Alignment.CenterVertically) {
            Row(
                Modifier.weight(1f, fill = false).clickable(onClickLabel = "Open the call", role = Role.Button, onClick = onOpen).heightIn(min = 52.dp).padding(start = 8.dp, end = 14.dp, top = 6.dp, bottom = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(Modifier.size(34.dp).clip(CircleShape).background(tone?.tint ?: Ui.muted), contentAlignment = Alignment.Center) {
                    PhIcon(iconOf(call), size = 17.dp, tint = tone?.ink ?: Ui.textMuted, fill = going && !call.video)
                }
                Spacer(Modifier.width(10.dp))
                Column {
                    Text(call.text, style = Type.small.copy(color = Ui.ink, fontWeight = FontWeight(500)), maxLines = 1, overflow = TextOverflow.Ellipsis)
                    if (call.note.isNotBlank()) Text(call.note, style = Type.tiny.copy(fontSize = 12.sp, lineHeight = 16.sp), maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
            val offers = call.offers
            when {
                ring == null -> Unit
                going -> if (joins && call.join) Act("Join", "Join the call", Color.White, Ui.green.ink, ring)
                offers != null -> Act(offers, offers, Ui.ink, Ui.muted, ring)
            }
        }
    }
}

private fun iconOf(call: CallCard): String = when {
    call.how == "missed" || call.how == "declined" -> Ph.PhoneX
    call.video -> Ph.VideoCamera
    call.how == "going" -> PhFill.Phone
    else -> if (call.mine) Ph.PhoneOutgoing else Ph.PhoneIncoming
}

@Composable
private fun Act(words: String, says: String, ink: Color, ground: Color, onClick: () -> Unit) {
    // As tall to press as the card itself.
    Box(Modifier.clickable(role = Role.Button, onClick = onClick).heightIn(min = 52.dp).padding(end = 8.dp).semantics { contentDescription = says }, contentAlignment = Alignment.Center) {
        Box(Modifier.clip(Shapes.control).background(ground).heightIn(min = 34.dp).padding(horizontal = 12.dp), contentAlignment = Alignment.Center) {
            Text(words, style = Type.small.copy(color = ink, fontWeight = FontWeight(550)), maxLines = 1)
        }
    }
}
