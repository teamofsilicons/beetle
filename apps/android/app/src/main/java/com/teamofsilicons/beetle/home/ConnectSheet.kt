package com.teamofsilicons.beetle.home

import androidx.compose.runtime.collectAsState
import com.teamofsilicons.beetle.Beetle
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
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
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.teamofsilicons.beetle.feel.Feel
import com.teamofsilicons.beetle.ui.Button
import com.teamofsilicons.beetle.ui.Card
import com.teamofsilicons.beetle.ui.Dots
import com.teamofsilicons.beetle.ui.IconButton
import com.teamofsilicons.beetle.ui.ListRow
import com.teamofsilicons.beetle.ui.Look
import com.teamofsilicons.beetle.ui.Ph
import com.teamofsilicons.beetle.ui.PhIcon
import com.teamofsilicons.beetle.ui.Shapes
import com.teamofsilicons.beetle.ui.Sheet
import com.teamofsilicons.beetle.ui.Type
import com.teamofsilicons.beetle.ui.Ui
import kotlinx.coroutines.delay

/**
 * Signing an AI account in from a phone. The steps are [ConnectSteps]'s; the provider's page opens over Beetle with
 * the browser's own sign-ins, and what was copied there is pasted here with one tap.
 */
@Composable
fun ConnectSheet(s: ConnectSteps, onDone: (ConnectSteps) -> Unit) {
    val context = LocalContext.current
    var stopping by remember(s) { mutableStateOf(false) }
    val waits = Connecting.opened && s.kind in listOf(ConnectSteps.Kind.Code, ConnectSteps.Kind.Paste)
    Sheet({ if (waits) stopping = true else if (!s.busy) Connecting.close() }, about = s) {
        var copied by remember { mutableStateOf(false) }
        // Back in front: what was copied meanwhile shows, and Beetle is asked at once whether it went through.
        val front = LocalWindowInfo.current.isWindowFocused
        LaunchedEffect(front) {
            s.away(!front)
            if (front) { delay(150); copied = Connecting.copied(context) }
        }
        LaunchedEffect(s.connected) { if (s.connected != null) { Feel.receive(context); Connecting.done()?.let(onDone) } }

        Column(Modifier.fillMaxWidth().imePadding().padding(horizontal = 20.dp)) {
            Row(Modifier.semantics(mergeDescendants = true) { heading() }, verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(44.dp).clip(Shapes.control).background(Ui.muted), contentAlignment = Alignment.Center) { ProviderMark(s.provider.id, 24.dp) }
                Column(Modifier.padding(start = 12.dp)) {
                    Text("Connect ${s.provider.name}", style = Type.title)
                    s.way?.let { Text(it.label, style = Type.small) }
                }
            }
            Spacer(Modifier.size(14.dp))
            if (stopping) Stopping(s, { stopping = false }) else when (s.kind) {
                ConnectSteps.Kind.Choose -> Ways(s)
                ConnectSteps.Kind.Starting -> Wait("Starting the sign-in…")
                ConnectSteps.Kind.Code -> CodeThere(s)
                ConnectSteps.Kind.Paste -> PasteHere(s, copied)
                ConnectSteps.Kind.Form -> Keys(s)
                ConnectSteps.Kind.Strange -> Text("${s.provider.name} asks for something this Beetle doesn’t know yet (${s.strange}). Update Beetle, or connect it on a computer.", style = Type.body)
                ConnectSteps.Kind.Failed -> {
                    Note(s.problem.orEmpty(), Ui.coral, Modifier.semantics { liveRegion = LiveRegionMode.Polite })
                    Button("Start again", { Feel.tap(context); copied = false; s.again() }, Modifier.fillMaxWidth().padding(top = 14.dp), big = true)
                }
                ConnectSteps.Kind.Done -> Wait("${s.provider.name} is connected.")
            }
            Spacer(Modifier.size(8.dp))
        }
    }
}

/** Over the sheet too, which is a window of its own. */
private fun toast(context: android.content.Context, text: String) = android.widget.Toast.makeText(context, text, android.widget.Toast.LENGTH_SHORT).show()

@Composable
private fun Wait(text: String) = Row(Modifier.padding(vertical = 16.dp).semantics { liveRegion = LiveRegionMode.Polite }, verticalAlignment = Alignment.CenterVertically) { Dots(dot = 5.dp); Spacer(Modifier.width(10.dp)); Text(text, style = Type.body) }

@Composable
private fun Stopping(s: ConnectSteps, onStay: () -> Unit) {
    Text("Stop signing in to ${s.site}? What you did there so far doesn’t count then.", style = Type.body)
    Button("Go on signing in", onStay, Modifier.fillMaxWidth().padding(top = 14.dp), look = Look.Accent, big = true)
    Button("Stop", { Connecting.close() }, Modifier.fillMaxWidth().padding(top = 6.dp), look = Look.Ghost)
}

@Composable
private fun Ways(s: ConnectSteps) {
    val all = s.provider.choices
    Text("What do you want to use it with?", style = Type.body.copy(color = Ui.secondary), modifier = Modifier.padding(bottom = 10.dp))
    Card { all.forEach { w -> ListRow(w.label, icon = when (w.method) { "api_key" -> Ph.Key; "local" -> Ph.Desktop; else -> Ph.UserCircle }, chevron = true, divider = w != all.last()) { Feel.tap(); s.choose(w) } } }
}

@Composable
private fun Safe(s: ConnectSteps) = Text("You sign in on ${s.site}’s own page. Beetle never sees your password. Your silicons then think with this account, and use up its limits. You can take it out any time.", style = Type.small, modifier = Modifier.padding(bottom = 10.dp))

/** For a browser of their own choosing, or one that has the address to copy in plain sight. */
@Composable
private fun InBrowser() {
    val context = LocalContext.current
    Text("Open it in the browser instead", style = Type.small.copy(color = Ui.accent), modifier = Modifier.clip(Shapes.control).clickable(role = Role.Button) { Connecting.open(context, browser = true) }.padding(vertical = 14.dp))
}

// ---------- a code to enter there ----------

@Composable
private fun CodeThere(s: ConnectSteps) {
    val context = LocalContext.current
    Safe(s)
    Text("Enter this code on ${s.site}’s page, and approve.", style = Type.body)
    Row(
        Modifier.padding(vertical = 12.dp).fillMaxWidth().clip(Shapes.container).background(Ui.muted).clickable(onClickLabel = "Copy the code") { Connecting.copy(context, s.code); Feel.tap(); toast(context, "Code copied") }.heightIn(min = 60.dp).padding(horizontal = 16.dp)
            .semantics(mergeDescendants = true) { contentDescription = "The code is ${s.code.toList().joinToString(" ")}" },
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(s.code, style = Type.mono.copy(fontSize = Type.heading.fontSize, lineHeight = Type.heading.lineHeight), modifier = Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
        PhIcon(Ph.Copy, tint = Ui.secondary)
    }
    Button("Copy it and open ${s.site}", { Feel.tap(); Connecting.open(context, copying = s.code) }, Modifier.fillMaxWidth(), look = Look.Accent, icon = Ph.ArrowSquareOut, big = true)
    Row(Modifier.padding(top = 12.dp).semantics { liveRegion = LiveRegionMode.Polite }, verticalAlignment = Alignment.CenterVertically) { Dots(dot = 4.dp); Spacer(Modifier.width(8.dp)); Text(s.waiting, style = Type.small) }
    InBrowser()
}

// ---------- something to bring back ----------

@Composable
private fun PasteHere(s: ConnectSteps, copied: Boolean) {
    val context = LocalContext.current
    Safe(s)
    StepOf(1, "Open ${s.site} and sign in") {
        Text("Pick your ${s.yours} and allow access.", style = Type.small)
        Button("Open ${s.site}", { Feel.tap(); Connecting.open(context) }, Modifier.fillMaxWidth().padding(top = 8.dp), look = if (copied) Look.Secondary else Look.Accent, icon = Ph.ArrowSquareOut, big = true)
    }
    StepOf(2, if (s.codeOnly) "Copy the code it shows" else "Copy the address you land on") {
        Text(if (s.codeOnly) "Copy all of it, then come back here." else "The page won’t load. That’s expected. Press and hold the address at the top to copy the whole of it, or copy the code if it shows one.", style = Type.small)
    }
    StepOf(3, "Paste it here") {
        if (copied) Text("You copied something while you were there.", style = Type.small.copy(color = Ui.success), modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite })
        Button("Paste and connect", {
            val got = Connecting.paste(context)
            if (got == null) toast(context, "Nothing is copied yet.") else { s.paste(got); s.submit() }
        }, Modifier.fillMaxWidth().padding(top = 8.dp), look = if (copied) Look.Accent else Look.Secondary, icon = Ph.ClipboardText, big = true, busy = s.busy)
        Typed(s.pasted, s::paste, if (s.codeOnly) "or type the code" else "or type it", Modifier.padding(top = 8.dp), onGo = s::submit)
        Refused(s)
        if (s.pasted.isNotBlank()) Button("Connect", s::submit, Modifier.fillMaxWidth().padding(top = 8.dp), busy = s.busy, big = true)
    }
    InBrowser()
}

// ---------- a key ----------

@Composable
private fun Keys(s: ConnectSteps) {
    val context = LocalContext.current
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        s.asked.forEach { f ->
            Column {
                Text(s.label(f), style = Type.small.copy(color = Ui.secondary), modifier = Modifier.padding(start = 2.dp, bottom = 6.dp))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Typed(s.fields[f.name].orEmpty(), { s.field(f.name, it) }, f.placeholder?.ifBlank { null } ?: "Paste it here", Modifier.weight(1f), secret = f.secret, name = s.label(f), onGo = s::submit)
                    IconButton(Ph.ClipboardText, { Connecting.paste(context)?.let { s.field(f.name, it) } ?: toast(context, "Nothing is copied yet.") }, size = 48.dp, tint = Ui.accent, label = "Paste ${s.label(f)}")
                }
            }
        }
        if (s.way?.method == "local") Text("Your Home has to reach it: an address only this phone or your own network knows won’t work.", style = Type.small)
        val org = Beetle.repo.me.collectAsState().value?.org?.title
        Text(if (org != null) "Kept in $org’s Home, used only by its silicons. ${s.site} may bill $org for what they use." else "Kept in your Home, used only by your silicons. ${s.site} may bill you for what they use.", style = Type.small)
        Refused(s)
        Button("Connect", s::submit, Modifier.fillMaxWidth(), look = Look.Accent, busy = s.busy, big = true, enabled = s.ready)
    }
}

@Composable
private fun Refused(s: ConnectSteps) { s.refused?.let { Text(it, style = Type.small.copy(color = Ui.danger), modifier = Modifier.padding(top = 6.dp).semantics { liveRegion = LiveRegionMode.Polite }) } }

/** A code, an address or a key: written as it is, and a secret one hidden. */
@Composable
fun Typed(value: String, onChange: (String) -> Unit, placeholder: String, modifier: Modifier = Modifier, secret: Boolean = false, name: String = placeholder, onGo: () -> Unit = {}) {
    Box(modifier.fillMaxWidth().clip(Shapes.control).background(Ui.muted).heightIn(min = 48.dp).padding(horizontal = 12.dp, vertical = 13.dp), contentAlignment = Alignment.CenterStart) {
        if (value.isEmpty()) Text(placeholder, style = Type.body.copy(color = Ui.textMuted), maxLines = 1, overflow = TextOverflow.Ellipsis)
        BasicTextField(
            value, onChange, singleLine = true, textStyle = Type.mono, cursorBrush = SolidColor(Ui.accent),
            visualTransformation = if (secret) PasswordVisualTransformation() else VisualTransformation.None,
            keyboardOptions = KeyboardOptions(KeyboardCapitalization.None, autoCorrectEnabled = false, keyboardType = if (secret) KeyboardType.Password else KeyboardType.Ascii, imeAction = ImeAction.Go),
            keyboardActions = KeyboardActions(onGo = { onGo() }), modifier = Modifier.fillMaxWidth().semantics { contentDescription = name },
        )
    }
}
