package com.teamofsilicons.beetle.ui.chat

import coil3.compose.AsyncImage
import android.content.ClipData
import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.ClipEntry
import androidx.compose.ui.platform.LocalClipboard
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.data.BeetleJson
import com.teamofsilicons.beetle.data.Entry
import com.teamofsilicons.beetle.data.arr
import com.teamofsilicons.beetle.data.decode
import com.teamofsilicons.beetle.data.long
import com.teamofsilicons.beetle.data.str
import com.teamofsilicons.beetle.net.Api
import com.teamofsilicons.beetle.net.ApiError
import com.teamofsilicons.beetle.ui.Avatar
import com.teamofsilicons.beetle.ui.Button
import com.teamofsilicons.beetle.ui.Dots
import com.teamofsilicons.beetle.ui.Field
import com.teamofsilicons.beetle.ui.IconButton
import com.teamofsilicons.beetle.ui.Look
import com.teamofsilicons.beetle.ui.Ph
import com.teamofsilicons.beetle.ui.PhIcon
import com.teamofsilicons.beetle.ui.Shapes
import com.teamofsilicons.beetle.ui.Sheet
import com.teamofsilicons.beetle.ui.Type
import com.teamofsilicons.beetle.ui.Ui
import com.teamofsilicons.beetle.ui.When
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import java.util.UUID

/** A hairline between the parts of a message's menu. */
@Composable
fun SheetLine() = Box(Modifier.padding(horizontal = 20.dp, vertical = 4.dp).fillMaxWidth().height(1.dp).background(Ui.borderSubtle))

/**
 * Forward: the chats to pass messages on to are picked here, then sent. The messages [codes] are of
 * the chat [handle] (a silicon's) or [cid]. [onDone] hears whether anything was sent.
 */
@Composable
fun ForwardSheet(handle: String?, cid: String?, codes: List<String>, onDone: (Boolean) -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val rail by Beetle.repo.rail.collectAsState()
    var q by remember { mutableStateOf("") }
    var picked by remember { mutableStateOf(emptySet<String>()) }
    var busy by remember { mutableStateOf(false) }
    val stamp = remember { System.currentTimeMillis().toString(36) + "-" + UUID.randomUUID().toString().replace("-", "").take(8) }
    val all = forwardTargets(rail.items)
    val shown = forwardTargets(rail.items, q)

    // Sent at once: the sheet goes, the messages show in their chats as they land, and a refusal says so.
    fun send() {
        val to = all.filter { it.key in picked }
        if (to.isEmpty() || busy) return
        busy = true
        val app = context.applicationContext
        Beetle.scope.launch {
            try {
                val got = Beetle.api.post("/api/chat/forward", forwardBody(handle, cid, codes, to, stamp)).jsonObject
                val sent = got.long("sent")?.toInt() ?: to.size
                val problem = got.arr("failed")?.firstOrNull()?.let { (it as? JsonObject)?.str("message") }
                if (sent < to.size) Toast.makeText(app, forwardSaying(sent, to.size, problem), Toast.LENGTH_LONG).show()
            } catch (e: ApiError) {
                Toast.makeText(app, "Not forwarded. ${e.saying}", Toast.LENGTH_LONG).show()
            }
        }
        Toast.makeText(app, if (to.size == 1) "Forwarded to ${to.first().title}" else "Forwarded to ${to.size} chats", Toast.LENGTH_SHORT).show()
        onDone(true)
    }

    // Closed while it is being sent: it still goes, and says how it went.
    Sheet({ if (!busy) onDone(false) }, title = if (codes.size > 1) "Forward ${codes.size} messages" else "Forward", own = true) {
        if (all.size > 8) Field(q, { q = it }, "Search", icon = Ph.MagnifyingGlass, modifier = Modifier.padding(horizontal = 16.dp, vertical = 6.dp))
        if (shown.isEmpty()) Text(if (all.isEmpty()) "No chats yet." else "No chat by that name.", style = Type.small, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth().padding(24.dp))
        LazyColumn(Modifier.fillMaxWidth().weight(1f, fill = false).heightIn(max = 380.dp)) {
            items(shown, key = { it.key }) { item ->
                val on = item.key in picked
                Row(
                    Modifier.fillMaxWidth().clickable(onClickLabel = if (on) "Let go" else "Pick") { picked = if (on) picked - item.key else picked + item.key }.padding(horizontal = 20.dp, vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Avatar(item.who, size = 36.dp, group = item.isGroup)
                    Spacer(Modifier.width(12.dp))
                    Text(item.title.ifBlank { item.id.orEmpty() }, style = Type.label, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                    Box(Modifier.size(22.dp).clip(CircleShape).background(if (on) Ui.accent else Color.Transparent).border(1.5.dp, if (on) Ui.accent else Ui.borderStrong, CircleShape), contentAlignment = Alignment.Center) {
                        if (on) PhIcon(Ph.Check, size = 13.dp, tint = Color.White)
                    }
                }
            }
        }
        Button("Forward", { send() }, Modifier.fillMaxWidth().padding(start = 20.dp, end = 20.dp, top = 10.dp), look = Look.Accent, icon = Ph.ArrowBendUpRight, enabled = picked.isNotEmpty(), busy = busy, big = true)
    }
}

/**
 * Who gave a message what: each person with their face, their name and the emoji. The carbon's own
 * rows say "Take back", and a tap does it (web/tab/tab.js reactionsCard).
 */
@Composable
fun ReactionsSheet(e: Entry, onTakeBack: (Reactor) -> Unit, onDismiss: () -> Unit) {
    val rows = reactors(e)
    Sheet(onDismiss, title = "Reactions") {
        Column {
            rows.forEach { r ->
                Row(
                    Modifier.fillMaxWidth().then(if (r.me) Modifier.clickable(onClickLabel = "Take ${r.emoji} back") { onTakeBack(r) } else Modifier).padding(horizontal = 20.dp, vertical = 9.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Avatar(r.who, size = 34.dp)
                    Spacer(Modifier.width(12.dp))
                    Column(Modifier.weight(1f)) {
                        Text(r.name, style = Type.body, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        if (r.me) Text("Take back", style = Type.small.copy(color = Ui.accent))
                    }
                    if (r.image != null) AsyncImage(model = r.image, contentDescription = r.emoji, modifier = Modifier.size(24.dp))
                    else Text(r.emoji, style = Type.body.copy(fontSize = 22.sp, lineHeight = 26.sp))
                }
            }
        }
    }
}

/** "Info": when it was sent, and for one of the carbon's own whether it has arrived and been read. */
@Composable
fun InfoSheet(e: Entry, from: String, onDismiss: () -> Unit) {
    Sheet(onDismiss) {
        infoRows(e, from, When::exact).forEach { (k, v) ->
            Row(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 9.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(k, style = Type.body.copy(color = Ui.textMuted), modifier = Modifier.weight(1f))
                Text(v, style = Type.label, textAlign = TextAlign.End)
            }
        }
    }
}

/**
 * "Inspect": one message with everything Beetle and Silicon DM know of it, for finding out why
 * something went the way it did. [base] is the chat's own part of the API.
 */
@Composable
fun InspectSheet(base: String, e: Entry, onDismiss: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val clipboard = LocalClipboard.current
    val shown = remember(e) { BeetleJson.encodeToJsonElement(Entry.serializer(), e).jsonObject }
    val code = e.code?.takeIf { e.id.startsWith("dm-") && it.isNotBlank() }
    var got by remember { mutableStateOf<JsonObject?>(null) }
    var problem by remember { mutableStateOf<String?>(null) }
    var reading by remember { mutableStateOf(code != null) }
    LaunchedEffect(e.id) {
        if (code == null) return@LaunchedEffect
        try { got = Beetle.api.get("$base/chat/messages/${Api.enc(code)}").jsonObject } catch (err: ApiError) { problem = err.saying } catch (_: IllegalArgumentException) { problem = "It did not answer as expected." }
        reading = false
    }
    val text = remember(shown, got) { inspectJson(shown, got) }
    Sheet(onDismiss, title = "Inspect message", own = true) {
        Column(Modifier.fillMaxWidth().weight(1f, fill = false).heightIn(max = 460.dp).verticalScroll(rememberScrollState()).padding(horizontal = 20.dp)) {
            problem?.let { Text("Silicon DM did not hand this message over: $it", style = Type.small, modifier = Modifier.padding(bottom = 8.dp)) }
            SelectionContainer {
                Column {
                    inspectFacts(shown, got, When::stamp).forEach { (k, v) ->
                        Row(Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
                            Text(k, style = Type.small, modifier = Modifier.width(104.dp))
                            Text(v, style = Type.small.copy(color = Ui.ink), modifier = Modifier.weight(1f))
                        }
                    }
                    if (reading) Box(Modifier.padding(vertical = 8.dp)) { Dots() }
                    Text(text, style = Type.mono.copy(fontSize = 12.sp, lineHeight = 17.sp), modifier = Modifier.padding(top = 10.dp).fillMaxWidth().clip(Shapes.container).background(Ui.muted).padding(12.dp))
                }
            }
        }
        Button("Copy JSON", {
            scope.launch { clipboard.setClipEntry(ClipEntry(ClipData.newPlainText("Message", text))) }
            Toast.makeText(context, "Copied", Toast.LENGTH_SHORT).show()
        }, Modifier.fillMaxWidth().padding(start = 20.dp, end = 20.dp, top = 12.dp), look = Look.Secondary, icon = Ph.Copy)
    }
}

/** Asked before messages are deleted: it is for everyone in the chat, and can't be taken back. */
@Composable
fun DeleteSheet(count: Int, silicon: String?, onYes: () -> Unit, onNo: () -> Unit) {
    val many = count > 1
    Sheet(onNo) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 24.dp, vertical = 8.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Text(if (count > 1) "Delete $count messages?" else "Delete this message?", style = Type.heading, textAlign = TextAlign.Center)
            Spacer(Modifier.height(6.dp))
            Text(
                if (silicon != null) "${if (many) "They’re" else "It’s"} gone from the chat. $silicon has read ${if (many) "them" else "it"}, and may still remember ${if (many) "them" else "it"}."
                else "${if (many) "They’re" else "It’s"} gone for everyone in this chat. Somebody may have read ${if (many) "them" else "it"} already.", style = Type.body.copy(color = Ui.secondary), textAlign = TextAlign.Center)
            Spacer(Modifier.height(20.dp))
            Button(if (many) "Delete them" else "Delete it", onYes, Modifier.fillMaxWidth(), look = Look.Danger, icon = Ph.Trash, big = true)
            Spacer(Modifier.height(6.dp))
            Button(if (many) "Keep them" else "Keep it", onNo, Modifier.fillMaxWidth(), look = Look.Ghost)
        }
    }
}

/** Messages picked with "Select": what can be done with them all takes the composer's place. */
@Composable
fun SelectBar(count: Int, acts: PickedActs, onCancel: () -> Unit, onCopy: () -> Unit, onForward: () -> Unit, onDelete: () -> Unit) {
    Column(Modifier.fillMaxWidth().background(Ui.background).navigationBarsPadding()) {
        Box(Modifier.fillMaxWidth().height(1.dp).background(Ui.borderSubtle))
        Row(Modifier.fillMaxWidth().padding(horizontal = 6.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(Ph.X, onCancel, label = "Cancel")
            Text("$count selected", style = Type.label, modifier = Modifier.weight(1f).padding(start = 6.dp))
            IconButton(Ph.Copy, onCopy, enabled = acts.copy, label = "Copy")
            if (acts.forwards) IconButton(Ph.ArrowBendUpRight, onForward, enabled = acts.forward, label = "Forward")
            if (acts.deletes) IconButton(Ph.Trash, onDelete, tint = Ui.danger, enabled = acts.delete, label = "Delete")
        }
    }
}


// ---------- what a message said before it was edited ----------

@kotlinx.serialization.Serializable
data class Version(val text: String = "", val at: String? = null, val attachments: Int = 0) {
    /** How many files this wording carried, in words; null when none. */
    val files: String? get() = when { attachments <= 0 -> null; attachments == 1 -> "1 file"; else -> "$attachments files" }
}

@kotlinx.serialization.Serializable
data class Versions(val versions: List<Version> = emptyList())

/** Every wording of a message, oldest first, the one it has now last ([path]: the message's `…/edits`). */
@Composable
fun EditsSheet(path: String, onDismiss: () -> Unit) {
    var got by remember { mutableStateOf<List<Version>?>(null) }
    var problem by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(path) {
        try { got = Beetle.api.get(path).decode<Versions>().versions } catch (e: ApiError) { problem = e.saying }
        catch (e: kotlinx.serialization.SerializationException) { problem = "Beetle couldn’t read what it said before." }
    }
    Sheet(onDismiss, title = "Edits") {
        Column(Modifier.fillMaxWidth().padding(horizontal = 20.dp)) {
            val list = got
            when {
                problem != null -> Text(problem.orEmpty(), style = Type.small.copy(color = Ui.danger), modifier = Modifier.padding(vertical = 12.dp))
                list == null -> Box(Modifier.fillMaxWidth().padding(24.dp), contentAlignment = Alignment.Center) { Dots() }
                list.isEmpty() -> Text("Nothing is kept of what it said before.", style = Type.small, modifier = Modifier.padding(vertical = 12.dp))
                else -> SelectionContainer {
                    Column {
                        list.forEachIndexed { i, v ->
                            val now = i == list.size - 1
                            Text(
                                listOfNotNull(if (now) "Now" else if (i == 0) "First" else "Then", com.teamofsilicons.beetle.ui.When.exact(v.at)).joinToString(" · "),
                                style = Type.tiny.copy(color = Ui.textMuted), modifier = Modifier.padding(top = if (i == 0) 4.dp else 14.dp, bottom = 4.dp),
                            )
                            Column(Modifier.fillMaxWidth().clip(Shapes.container).background(if (now) Ui.accentSubtle else Ui.muted).padding(horizontal = 12.dp, vertical = 9.dp)) {
                                if (v.text.isNotBlank()) Text(v.text, style = Type.body)
                                v.files?.let { Text(it, style = Type.small, modifier = Modifier.padding(top = if (v.text.isBlank()) 0.dp else 4.dp)) }
                                if (v.text.isBlank() && v.files == null) Text("(nothing)", style = Type.small)
                            }
                        }
                    }
                }
            }
            Spacer(Modifier.height(16.dp))
        }
    }
}
