package com.teamofsilicons.beetle.count

import android.content.Context
import android.content.Intent
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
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
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.clickable
import androidx.core.content.FileProvider
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.data.decode
import com.teamofsilicons.beetle.data.json
import com.teamofsilicons.beetle.net.ApiError
import com.teamofsilicons.beetle.org.Confirm
import com.teamofsilicons.beetle.org.Hint
import com.teamofsilicons.beetle.org.Act
import com.teamofsilicons.beetle.org.doing
import com.teamofsilicons.beetle.ui.Button
import com.teamofsilicons.beetle.ui.Card
import com.teamofsilicons.beetle.ui.ListRow
import com.teamofsilicons.beetle.ui.Look
import com.teamofsilicons.beetle.ui.SectionLabel
import com.teamofsilicons.beetle.ui.Shapes
import com.teamofsilicons.beetle.ui.Toggle
import com.teamofsilicons.beetle.ui.Told
import com.teamofsilicons.beetle.ui.Type
import com.teamofsilicons.beetle.ui.Ui
import com.teamofsilicons.beetle.ui.chat.Links
import kotlinx.coroutines.delay
import java.io.File

private fun Context.web(link: String) = Links.open(this, if (link.startsWith("http")) link else Beetle.api.base.trimEnd('/') + link)

/** A word that opens something, in a text or under it. */
@Composable
private fun More(words: Said, spoken: String? = null, modifier: Modifier = Modifier) {
    val context = LocalContext.current
    if (words.text.isNotEmpty()) Text(words.text, style = Type.small.copy(color = Ui.accent), modifier = modifier.clip(Shapes.control).clickable(role = Role.Button) { context.web(words.link) }.semantics { if (!spoken.isNullOrEmpty()) contentDescription = spoken }.padding(vertical = 6.dp))
}

/**
 * The card about counting, at the foot of the list of chats: part of the page, over nothing. Both answers look the same. After one
 * a line says what it did, in its place, for a few seconds. [seen]: the list is really in front of them.
 */
@Composable
fun CountCard(seen: Boolean) {
    val c = Count.now
    val now = c.now
    val words = now?.text?.card
    val said = c.said
    LaunchedEffect(said) { if (said != null) { delay(7000); c.said = null } }
    if (said != null) { Text(said, style = Type.small, modifier = Modifier.fillMaxWidth().padding(horizontal = 18.dp, vertical = 14.dp).semantics { liveRegion = LiveRegionMode.Polite }); return }
    if (words == null || now.card == null) return
    // The card that tells counts from when it was in front of them for four seconds.
    if (now.card == "tell" && !now.counting) LaunchedEffect(now.words, seen) {
        var n = 0
        while (seen && n < 4) { delay(1000); if (Beetle.inFront && !Beetle.calls.busy) n++ }
        if (n >= 4) runCatching { c.shown() }
    }
    var busy by remember { mutableStateOf<Boolean?>(null) }
    fun answer(yes: Boolean) {
        if (busy != null) return
        busy = yes
        // When it can't be sent the card stays. A yes to words that have changed meanwhile is none: then the new card is up.
        doing({ busy = null }) { c.answer(yes); if (!yes || c.now?.on == true) c.said = if (yes) words.said.yes else words.said.no }
    }
    Column(Modifier.padding(horizontal = 14.dp, vertical = 8.dp).fillMaxWidth().clip(Shapes.container).background(Ui.muted).padding(14.dp)) {
        Text(words.title, style = Type.label, modifier = Modifier.semantics { heading() })
        Text(words.text, style = Type.small.copy(color = Ui.secondary), modifier = Modifier.padding(top = 4.dp))
        Row(Modifier.fillMaxWidth().padding(top = 10.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            listOf(false to (words.no to words.spoken.no), true to (words.yes to words.spoken.yes)).forEach { (yes, say) ->
                Button(say.first, { answer(yes) }, Modifier.weight(1f).clearAndSetSemantics { contentDescription = say.second.ifEmpty { say.first }; role = Role.Button; onClick { answer(yes); true } }, look = Look.Secondary, busy = busy == yes)
            }
        }
        More(words.more, words.spoken.more, Modifier.padding(top = 4.dp))
    }
}

/** In Settings → Privacy: the switch, a copy, and taking it all away. Nothing where this Beetle counts nothing. */
@Composable
fun CountRows() {
    val context = LocalContext.current
    val c = Count.now
    LaunchedEffect(Unit) { c.look() }
    val now = c.now ?: return
    val words = now.text.settings ?: return
    if (now.settled == "not_here" || now.settled == "age") return
    var asking by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var sending by remember { mutableStateOf<Boolean?>(null) }
    Spacer(Modifier.height(14.dp))
    Card {
        ListRow(words.title, detail = words.about, trailing = {
            Box(Modifier.semantics(mergeDescendants = true) { contentDescription = words.title }) {
                Toggle(sending ?: now.on, { on -> sending = on; doing({ sending = null }) { c.answer(on); Told.say(if (on) words.on else words.off) } }, enabled = now.settled == null && sending == null)
            }
        })
        ListRow(words.copy.title, detail = words.copy.about, trailing = { Act("Get it") { copy(context) } })
        ListRow(words.remove.title, detail = if (now.on) null else words.remove.about, danger = true, divider = false) { asking = true }
    }
    if (now.settled == "organization") words.organization?.let { Hint(it) }
    More(words.more, modifier = Modifier.padding(start = 4.dp, top = 2.dp))
    if (asking) Confirm(words.remove.title, words.remove.ask, words.remove.yes, { asking = false }, no = words.remove.no, danger = true, busy = busy) {
        busy = true
        doing({ busy = false }) { c.remove(); asking = false; Told.say(words.remove.done) }
    }
}

/** The file with what was counted, handed to whatever they want to keep it with. */
private suspend fun copy(context: Context) {
    val f = Beetle.api.fetch("/api/measure/copy", File(context.cacheDir, "shared/copies/what-beetle-counted.json"))
    shareFile(context, f, "application/json")
}
fun shareFile(context: Context, f: File, mime: String) {
    val uri = FileProvider.getUriForFile(context, "${context.packageName}.files", f)
    runCatching { context.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType(mime).putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION), f.name).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
}

/** For an organization's owner: counting on or off for everyone in it. */
@Composable
fun OrgCounting() {
    var now by remember { mutableStateOf<OrgCounts?>(null) }
    LaunchedEffect(Unit) { now = try { Beetle.api.get("/api/measure/organization").decode<OrgCounts>() } catch (e: ApiError) { null } }
    val it = now?.takeIf { n -> n.here } ?: return
    SectionLabel("How Beetle is used")
    Card {
        ListRow(it.text.title, detail = it.text.about, divider = false, trailing = {
            Box(Modifier.semantics(mergeDescendants = true) { contentDescription = it.text.title }) {
                Toggle(it.on, { on -> now = it.copy(on = on); doing { try { now = Beetle.api.put("/api/measure/organization", json("on" to on)).decode<OrgCounts>(); Told.say(if (on) it.text.on else it.text.off) } catch (e: ApiError) { now = it; throw e } } })
            }
        })
    }
    More(it.text.more, modifier = Modifier.padding(start = 4.dp, top = 2.dp))
}
