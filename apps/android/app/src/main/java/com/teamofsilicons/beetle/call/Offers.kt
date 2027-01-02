package com.teamofsilicons.beetle.call

import androidx.activity.compose.LocalActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.notify.InFront
import com.teamofsilicons.beetle.ui.Avatar
import com.teamofsilicons.beetle.ui.Button
import com.teamofsilicons.beetle.ui.Look
import com.teamofsilicons.beetle.ui.Ph
import com.teamofsilicons.beetle.ui.Sheet
import com.teamofsilicons.beetle.ui.Type
import com.teamofsilicons.beetle.ui.Ui

/** A call of theirs, sent here from another of their devices: over whatever page is open, without ringing. It goes when that is over. */
@Composable
fun OfferPrompt() {
    val offers by Beetle.calls.offers.collectAsState()
    val now by Beetle.calls.now.collectAsState()
    val context = LocalContext.current
    // Asked on the screen, so not in the shade as well.
    InFront(Unit) { Beetle.calls.asksHere(it) }
    val activity = LocalActivity.current
    // Only the page in front takes it back: a call screen that closes behind the chats doesn't.
    DisposableEffect(activity) { onDispose { if (Beetle.front.window.value === activity) Beetle.calls.asksHere(false) } }
    val o = offers.lastOrNull() ?: return
    Sheet({ Beetle.calls.refuse(o.ringid) }, about = o.ringid) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 24.dp, vertical = 8.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Avatar(o.with, size = 64.dp, group = o.group)
            Spacer(Modifier.height(16.dp))
            Text("Take your call here?", style = Type.heading, textAlign = TextAlign.Center)
            Spacer(Modifier.height(6.dp))
            Text(listOfNotNull(callWith(o), offerFrom(o), Beetle.accounts.of(o.account)?.label).joinToString(" · "), style = Type.body.copy(color = Ui.secondary), textAlign = TextAlign.Center)
            if (now?.over == false) {
                Spacer(Modifier.height(6.dp))
                Text("This ends your call with ${now?.title?.ifBlank { null } ?: "someone else"}.", style = Type.small, textAlign = TextAlign.Center)
            }
            Spacer(Modifier.height(20.dp))
            Button("Take the call", { Beetle.calls.taking(o.ringid); context.startActivity(CallActivity.move(context, o.asCall())) }, Modifier.fillMaxWidth(), look = Look.Accent, icon = Ph.Phone, big = true)
            Spacer(Modifier.height(6.dp))
            Button("Not here", { Beetle.calls.refuse(o.ringid) }, Modifier.fillMaxWidth(), look = Look.Ghost)
        }
    }
}
