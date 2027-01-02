package com.teamofsilicons.beetle.ui.chat

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.data.FileRefusal
import com.teamofsilicons.beetle.data.FileShut
import com.teamofsilicons.beetle.ui.Ph
import com.teamofsilicons.beetle.ui.PhIcon
import com.teamofsilicons.beetle.ui.Shapes
import com.teamofsilicons.beetle.ui.Told
import com.teamofsilicons.beetle.ui.Type
import com.teamofsilicons.beetle.ui.Ui
import kotlinx.coroutines.launch

// A file that can't be opened says why where it would be, instead of a picture that never comes (data/FileShut.kt).

/** In the place of a picture: a lock, its name and why. What holds it asks again when it is pressed. */
@Composable
internal fun ShutPicture(why: FileRefusal, name: String, modifier: Modifier) {
    Box(modifier.widthIn(min = 200.dp).heightIn(min = 130.dp).background(Ui.muted).padding(12.dp), contentAlignment = Alignment.Center) { Why(why, name, Ui.ink, Ui.secondary, Ui.background) }
}

/** Over the viewer's black, where a picture or a video would be: why it isn't. Pressed, it is asked for again. */
@Composable
internal fun ShutOver(why: FileRefusal, url: String, name: String, modifier: Modifier) {
    Box(modifier.clip(Shapes.overlay).clickable(enabled = !why.over, onClickLabel = "Try again") { FileShut.again(url) }.padding(24.dp)) { Why(why, name, Color.White, Color.White.copy(alpha = 0.75f), Color.White.copy(alpha = 0.14f)) }
}

@Composable
private fun Why(why: FileRefusal, name: String, ink: Color, soft: Color, disc: Color) {
    Column(horizontalAlignment = Alignment.CenterHorizontally) {
        Box(Modifier.size(40.dp).clip(CircleShape).background(disc), contentAlignment = Alignment.Center) { PhIcon(if (why.over) Ph.FileX else Ph.LockSimple, size = 20.dp, tint = soft) }
        Spacer(Modifier.height(8.dp))
        if (name.isNotBlank()) Text(name, style = Type.label.copy(color = ink), maxLines = 1, overflow = TextOverflow.MiddleEllipsis)
        Text(why.words, style = Type.small.copy(color = soft, textAlign = TextAlign.Center), modifier = Modifier.widthIn(max = 260.dp))
    }
}

/** Android could not play it and doesn't say why: Beetle is asked, and what shows it says so. */
internal fun cantPlay(url: String, what: String) {
    Beetle.scope.launch { if (!FileShut.ask(url)) Told.say("This $what can’t be played here.") }
}
