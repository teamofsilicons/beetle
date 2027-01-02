package com.teamofsilicons.beetle.ui.chat

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.data.str
import com.teamofsilicons.beetle.net.Api
import com.teamofsilicons.beetle.ui.PhFill
import com.teamofsilicons.beetle.ui.PhIcon
import com.teamofsilicons.beetle.ui.Shapes
import com.teamofsilicons.beetle.ui.Type
import com.teamofsilicons.beetle.ui.Ui
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject

/** What can be added to a message, from the plus: the same on every app, in the same order, each with its icon and its colour (web/tab/tab.js addItems). */
enum class Plus(val icon: String, val label: String, val tone: Ui.Tone) {
    Photos(PhFill.Image, "Photos", Ui.blue),
    File(PhFill.File, "File", Ui.blue),
    Camera(PhFill.Camera, "Camera", Ui.coral),
    Video(PhFill.VideoCamera, "Video", Ui.coral),
    Briefcase(PhFill.Briefcase, "Briefcase", Ui.amber),
    Document(PhFill.FileText, "New document", Ui.violet),
    Table(PhFill.Table, "New sheet", Ui.green),
    Gif(PhFill.Gif, "GIF", Ui.rose),
    Sticker(PhFill.Sticker, "Sticker", Ui.orange),
    Voice(PhFill.Microphone, "Voice note", Ui.blue),
    Emoji(PhFill.Smiley, "Emoji", Ui.amber),
}

@Composable
internal fun PlusGrid(all: List<Plus>, onPick: (Plus) -> Unit) = Column(Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 6.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
    all.chunked(4).forEach { row ->
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            row.forEach { p ->
                Column(Modifier.weight(1f).clip(Shapes.container).clickable(role = Role.Button) { onPick(p) }.padding(vertical = 10.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                    Box(Modifier.size(52.dp).clip(RoundedCornerShape(16.dp)).background(p.tone.tint), contentAlignment = Alignment.Center) { PhIcon(p.icon, size = 27.dp, tint = p.tone.ink, fill = true) }
                    Text(p.label, style = Type.small.copy(color = Ui.secondary, fontWeight = FontWeight(500)), textAlign = TextAlign.Center, maxLines = 2, modifier = Modifier.padding(top = 6.dp))
                }
            }
            repeat(4 - row.size) { Spacer(Modifier.weight(1f)) }
        }
    }
}

/** A new document or sheet of theirs (web/dock.js make): its link. */
internal suspend fun makeDoc(sheet: Boolean): String {
    val app = if (sheet) "calc" else "write"
    val got = Beetle.api.post("/api/open/suite/$app/v1/${if (sheet) "sheets" else "docs"}", buildJsonObject { put("title", JsonPrimitive("Untitled")) }).jsonObject
    val site = Beetle.api.get("/api/open/sites").jsonObject["sites"]?.jsonObject?.str(app) ?: "https://$app.teamofsilicons.com"
    return "$site/${if (sheet) "s" else "d"}/${Api.enc(got.str("id").orEmpty())}"
}
