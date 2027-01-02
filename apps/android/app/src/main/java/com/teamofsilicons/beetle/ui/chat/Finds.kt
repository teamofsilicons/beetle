package com.teamofsilicons.beetle.ui.chat

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import coil3.compose.AsyncImage
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.data.Attachment
import com.teamofsilicons.beetle.data.Entry
import com.teamofsilicons.beetle.data.Found
import com.teamofsilicons.beetle.data.Shared
import com.teamofsilicons.beetle.data.decode
import com.teamofsilicons.beetle.data.sharedIn
import com.teamofsilicons.beetle.net.Api
import com.teamofsilicons.beetle.net.ApiError
import com.teamofsilicons.beetle.notify.Arrivals
import com.teamofsilicons.beetle.ui.Button
import com.teamofsilicons.beetle.ui.Dots
import com.teamofsilicons.beetle.ui.Field
import com.teamofsilicons.beetle.ui.IconButton
import com.teamofsilicons.beetle.ui.Look
import com.teamofsilicons.beetle.ui.Ph
import com.teamofsilicons.beetle.ui.PhIcon
import com.teamofsilicons.beetle.ui.Segmented
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import com.teamofsilicons.beetle.ui.Shapes
import com.teamofsilicons.beetle.ui.Sheet
import com.teamofsilicons.beetle.ui.Type
import com.teamofsilicons.beetle.ui.Ui
import com.teamofsilicons.beetle.ui.When
import com.teamofsilicons.beetle.ui.bytes
import kotlinx.coroutines.delay

// Finding things again in a chat (web/chat-finds.js): what was shared in it, what was said, what is
// pinned. Each is a sheet, and picking something in it goes to that message.

/** A list Beetle answers a page at a time, newest first; the next page is read as its end nears. */
class Paged(private val path: (before: String?) -> String) {
    var items by mutableStateOf<List<Entry>>(emptyList())
    var older by mutableStateOf<String?>(null)
        private set
    var loading by mutableStateOf(false)
        private set
    var loaded by mutableStateOf(false)
        private set
    var problem by mutableStateOf<String?>(null)
        private set

    /** The newest page again, in place of what is held: someone pinned or unpinned something. */
    suspend fun again() {
        try {
            val got = Beetle.api.get(path(null)).decode<Found>()
            items = got.items
            older = got.older
            loaded = true
            problem = null
        } catch (e: ApiError) { if (!loaded) problem = e.saying }
    }

    suspend fun more() {
        if (loading || (loaded && older == null)) return
        loading = true
        problem = null
        try {
            val got = Beetle.api.get(path(older)).decode<Found>()
            items = (items + got.items).distinctBy { it.id }
            older = got.older
            loaded = true
        } catch (e: ApiError) { problem = e.saying } finally { loading = false }
    }
}

private fun who(e: Entry, title: String) = if (e.mine) "You" else e.from?.label?.takeIf { it.isNotBlank() } ?: title

@Composable
private fun End(p: Paged, none: String, retry: () -> Unit) {
    when {
        p.problem != null -> Column(Modifier.fillMaxWidth().padding(20.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Text(p.problem.orEmpty(), style = Type.small)
            Spacer(Modifier.height(10.dp))
            Button("Try again", retry, look = Look.Secondary)
        }
        p.loading || !p.loaded -> Box(Modifier.fillMaxWidth().padding(24.dp), contentAlignment = Alignment.Center) { Dots() }
        p.items.isEmpty() -> Text(none, style = Type.small, modifier = Modifier.padding(horizontal = 20.dp, vertical = 24.dp))
        else -> Spacer(Modifier.height(12.dp))
    }
}

/** Everything shared in the chat: pictures and videos side by side, files, sound and links in rows, by month. */
@Composable
fun SharedSheet(base: String, title: String, onOpen: (Entry, Shared) -> Unit, onJump: (Entry) -> Unit, from: String = "all", onDismiss: () -> Unit) {
    var kind by remember { mutableStateOf(from) }
    var again by remember { mutableIntStateOf(0) }
    val list = remember(kind) { Paged { before -> "$base/chat/shared?kind=$kind${before?.let { "&before=${Api.enc(it)}" }.orEmpty()}" } }
    val scroll = rememberLazyListState()
    val near by remember(list) { derivedStateOf { (scroll.layoutInfo.visibleItemsInfo.lastOrNull()?.index ?: 0) >= scroll.layoutInfo.totalItemsCount - 4 } }
    LaunchedEffect(list) { scroll.scrollToItem(0) }
    LaunchedEffect(list, near, list.older, again) { if (near || !list.loaded) list.more() }
    val rows = remember(list.items, kind) { sharedIn(list.items, kind) }
    Sheet(onDismiss, title = "Shared", own = true) {
        Segmented(listOf("all" to "All", "files" to "Files", "links" to "Links", "audio" to "Audio"), kind, Modifier.padding(horizontal = 20.dp).fillMaxWidth(), stretch = true, plain = true) { kind = it }
        LazyColumn(Modifier.fillMaxWidth().fillMaxHeight(0.8f).padding(top = 10.dp), state = scroll) {
            var month: String? = null
            rows.forEach { row ->
                val name = When.month(row.first().first.at)
                if (name != month) { month = name; if (name.isNotEmpty()) item("month:$name:${row.first().first.id}") { Text(name, style = Type.small, modifier = Modifier.padding(start = 20.dp, top = 14.dp, bottom = 6.dp)) } }
                item("row:" + row.joinToString("|") { "${it.first.id}:${it.second.key}" }) {
                    if (row.first().second.picture) Row(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 3.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        row.forEach { (e, s) -> Tile(e, s.file!!, title, Modifier.weight(1f), { onOpen(e, s) }) { onJump(e) } }
                        if (row.size == 1) Spacer(Modifier.weight(1f))
                    } else row.forEach { (e, s) -> SharedRow(e, s, title, { onOpen(e, s) }) { onJump(e) } }
                }
            }
            item("end") { End(list, when (kind) { "files" -> "No files yet"; "links" -> "No links yet"; "audio" -> "No audio yet"; else -> "Nothing shared yet" }) { again++ } }
        }
    }
}

@Composable
private fun Tile(e: Entry, a: Attachment, title: String, modifier: Modifier, onOpen: () -> Unit, onJump: () -> Unit) {
    Box(modifier.aspectRatio(1f).clip(Shapes.control).background(Ui.muted).clickable(onClickLabel = "Open", onClick = onOpen), contentAlignment = Alignment.Center) {
        PhIcon(if (a.kind == "video") Ph.VideoCamera else Ph.Image, size = 26.dp, tint = Ui.textMuted)
        val src = if (a.kind == "video") a.preview else a.preview ?: a.url
        if (!src.isNullOrBlank()) AsyncImage(model = Beetle.api.url(src), contentDescription = "${a.name.ifBlank { "Picture" }}, from ${who(e, title)}", contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
        if (a.kind == "video") PhIcon(Ph.PlayCircle, size = 34.dp, tint = Ui.accent, modifier = Modifier.align(Alignment.BottomStart).padding(6.dp))
        IconButton(Ph.ChatCircleDots, onJump, Modifier.align(Alignment.TopEnd).padding(4.dp), size = 40.dp, tint = Ui.soft, background = Ui.background, label = "Show in chat")
    }
}

@Composable
private fun SharedRow(e: Entry, s: Shared, title: String, onOpen: () -> Unit, onJump: () -> Unit) {
    val a = s.file
    Row(Modifier.fillMaxWidth().clickable(onClickLabel = "Open", onClick = onOpen).padding(start = 20.dp, end = 12.dp, top = 8.dp, bottom = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(44.dp).clip(Shapes.control).background(Ui.muted), contentAlignment = Alignment.Center) {
            PhIcon(when { s.link != null -> Ph.LinkSimple; a?.kind == "audio" -> Ph.Play; else -> Ph.FileText }, size = 20.dp, tint = if (a?.kind == "audio") Ui.accent else Ui.secondary)
        }
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text(s.title, style = Type.label, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(listOfNotNull(who(e, title), When.ago(e.at), a?.size?.takeIf { it > 0 }?.let(::bytes)).joinToString(" · "), style = Type.small, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        IconButton(Ph.ChatCircleDots, onJump, tint = Ui.textMuted, label = "Show in chat")
    }
}

/** Words looked for in this chat's messages. */
@Composable
fun SearchSheet(base: String, title: String, onJump: (Entry) -> Unit, onDismiss: () -> Unit) {
    var q by remember { mutableStateOf("") }
    var asked by remember { mutableStateOf("") }
    var again by remember { mutableIntStateOf(0) }
    LaunchedEffect(q) { delay(220); asked = q.trim() }
    val list = remember(asked) { Paged { before -> "$base/chat/search?q=${Api.enc(asked)}${before?.let { "&before=${Api.enc(it)}" }.orEmpty()}" } }
    val scroll = rememberLazyListState()
    val near by remember(list) { derivedStateOf { (scroll.layoutInfo.visibleItemsInfo.lastOrNull()?.index ?: 0) >= scroll.layoutInfo.totalItemsCount - 4 } }
    LaunchedEffect(list, near, list.older, again) { if (asked.isNotEmpty() && (near || !list.loaded)) list.more() }
    Sheet(onDismiss, title = "Search $title", own = true) {
        // Ready to type in: the sheet has its own window, which takes the keyboard once it is there.
        val focus = remember { FocusRequester() }
        LaunchedEffect(Unit) { delay(300); runCatching { focus.requestFocus() } }
        Field(q, { q = it.take(200) }, "Words from a message", Modifier.padding(horizontal = 20.dp).focusRequester(focus), icon = Ph.MagnifyingGlass)
        LazyColumn(Modifier.fillMaxWidth().fillMaxHeight(0.8f).padding(top = 8.dp), state = scroll) {
            if (asked.isNotEmpty()) {
                list.items.forEach { e -> item(e.id) { Said(e, title, foundIn(Arrivals.words(e), asked)) { onJump(e) } } }
                item("end") { End(list, "Nothing with “$asked”") { again++ } }
            }
        }
    }
}

/** What is pinned, newest pin first. [onUnpin] takes one off for everyone. */
@Composable
fun PinsSheet(pins: Paged, items: List<Entry>, title: String, onJump: (Entry) -> Unit, onUnpin: (Entry) -> Unit, onDismiss: () -> Unit) {
    var again by remember { mutableIntStateOf(0) }
    LaunchedEffect(pins, pins.older, again) { pins.more() }
    Sheet(onDismiss, title = "Pinned messages", own = true) {
        LazyColumn(Modifier.fillMaxWidth().heightIn(max = 520.dp)) {
            items.forEach { e ->
                item(e.id) {
                    Row(Modifier.fillMaxWidth().padding(end = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                        Box(Modifier.weight(1f)) { Said(e, title, AnnotatedString(Arrivals.words(e))) { onJump(e) } }
                        IconButton(Ph.PushPinSlash, { onUnpin(e) }, tint = Ui.textMuted, label = "Unpin for everyone")
                    }
                }
            }
            item("end") { if (items.isEmpty() || pins.loading || pins.problem != null) End(pins, "Nothing pinned") { again++ } }
        }
    }
}

@Composable
private fun Said(e: Entry, title: String, words: AnnotatedString, onClick: () -> Unit) {
    Column(Modifier.fillMaxWidth().clickable(onClickLabel = "Show in chat", onClick = onClick).padding(horizontal = 20.dp, vertical = 10.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(who(e, title), style = Type.label, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
            Text(When.ago(e.at), style = Type.tiny)
        }
        Text(words, style = Type.body.copy(color = Ui.secondary), maxLines = 3, overflow = TextOverflow.Ellipsis)
    }
}

/** [words] begun near where [q] was first found, with every place it is marked. */
fun foundIn(words: String, q: String): AnnotatedString {
    val flat = words.replace(Regex("\\s+"), " ").trim()
    val need = q.trim().split(Regex("\\s+")).filter { it.isNotEmpty() }
    val first = need.map { flat.indexOf(it, ignoreCase = true) }.filter { it >= 0 }.minOrNull() ?: 0
    val from = if (first > 36) flat.lastIndexOf(' ', first - 20) + 1 else 0
    val shown = (if (from > 0) "… " else "") + flat.substring(from).take(220)
    if (need.isEmpty()) return AnnotatedString(shown)
    val at = Regex(need.joinToString("|") { Regex.escape(it) }, RegexOption.IGNORE_CASE)
    return buildAnnotatedString {
        append(shown)
        at.findAll(shown).forEach { addStyle(SpanStyle(fontWeight = FontWeight(600), color = Ui.accentStrong), it.range.first, it.range.last + 1) }
    }
}

/** Under the header, while something is pinned: a tap goes to that message, and the next tap to the next pin. */
@Composable
fun PinnedBar(pins: List<Entry>, at: Int, onGo: (Entry) -> Unit, onAll: () -> Unit) {
    val e = pins.getOrNull(at.mod(pins.size.coerceAtLeast(1))) ?: return
    Column(Modifier.fillMaxWidth().background(Ui.background)) {
        Row(Modifier.fillMaxWidth().clickable(onClickLabel = "Go to it") { onGo(e) }.padding(start = 14.dp, end = 6.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.height(34.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                pins.take(4).forEachIndexed { i, _ -> Box(Modifier.width(3.dp).weight(1f).background(if (i == at.mod(pins.size).coerceAtMost(3)) Ui.accent else Ui.accentSubtle)) }
            }
            Spacer(Modifier.width(10.dp))
            Column(Modifier.weight(1f).padding(vertical = 6.dp)) {
                Text(if (pins.size > 1) "Pinned · ${at.mod(pins.size) + 1} of ${pins.size}" else "Pinned", style = Type.tiny.copy(color = Ui.accent))
                Text(Arrivals.words(e).replace('\n', ' '), style = Type.small.copy(color = Ui.ink), maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            IconButton(Ph.ListBullets, onAll, tint = Ui.textMuted, label = "All pinned messages")
        }
        Box(Modifier.fillMaxWidth().height(1.dp).background(Ui.borderSubtle))
    }
}
