package com.teamofsilicons.beetle.conv

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.text.Html
import android.util.Log
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.core.content.pm.ShortcutManagerCompat
import coil3.compose.AsyncImage
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.accounts.AccountPick
import com.teamofsilicons.beetle.accounts.Seat
import com.teamofsilicons.beetle.data.Attachment
import com.teamofsilicons.beetle.data.Locals
import com.teamofsilicons.beetle.data.LocalError
import com.teamofsilicons.beetle.ui.Avatar
import com.teamofsilicons.beetle.ui.ChatRow
import com.teamofsilicons.beetle.ui.Empty
import com.teamofsilicons.beetle.ui.Field
import com.teamofsilicons.beetle.ui.Nav
import com.teamofsilicons.beetle.ui.Ph
import com.teamofsilicons.beetle.ui.PhIcon
import com.teamofsilicons.beetle.ui.Shapes
import com.teamofsilicons.beetle.ui.TopBar
import com.teamofsilicons.beetle.ui.Type
import com.teamofsilicons.beetle.ui.Ui
import com.teamofsilicons.beetle.ui.bytes
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import java.io.File

/**
 * Something shared with Beetle, on its way to a chat's composer: words, and files. The files are
 * copied into Beetle's own storage the moment they arrive ([coming] counts the ones still being
 * copied), so nothing depends on the app they came from by the time a chat is picked. Never sent by
 * itself: the carbon can add a word or take something out first.
 */
class Shared(val text: String?, key: String?, coming: Int = 0) {
    /** The chat it is for; null until the carbon picks one. */
    var key by mutableStateOf(key)
        internal set
    /** The account whose chat that is. */
    internal var seat: Seat? = null
    val files = mutableStateListOf<Attachment>()
    var coming by mutableIntStateOf(coming)
        internal set
    /** What could not be brought in, in words for the carbon. */
    val problems = mutableStateListOf<String>()
    internal var job: Job? = null
    val ready: Boolean get() = coming == 0
    val empty: Boolean get() = ready && text.isNullOrBlank() && files.isEmpty()
}

/**
 * What the share sheet hands Beetle, until it is in a chat's composer. Each share is kept on its own
 * and leaves only when a chat takes it or the carbon turns it down, so a newer one never wipes an
 * older one and taking one never clears another.
 */
object Sharing {
    val waiting = mutableStateListOf<Shared>()

    /** Goes up each time a share is ready for a chat (copied in, or just aimed at one): a chat on screen looks again. */
    var arrivals by mutableIntStateOf(0)
        private set

    private fun mine(s: Shared, key: String) = s.key == key && s.seat === Beetle.seat

    /** The share still waiting for the carbon to pick its chat (the newest, when another app shared again meanwhile). */
    val unaimed: Shared? get() = waiting.lastOrNull { it.key == null }

    /** An Intent in plain values ([ShareIntake] reads those). */
    @Suppress("DEPRECATION")
    fun describe(intent: Intent): ShareAsk {
        val clip = intent.clipData
        val items = (0 until (clip?.itemCount ?: 0)).mapNotNull { clip?.getItemAt(it) }
        // Senders use both single values and lists for each action, including captions on SEND_MULTIPLE.
        val extras = intent.extras
        fun values(key: String): List<*> = when (val v = extras?.get(key)) {
            is List<*> -> v
            is Array<*> -> v.toList()
            else -> listOfNotNull(v)
        }
        val streams = values(Intent.EXTRA_STREAM).filterIsInstance<Uri>().ifEmpty { listOfNotNull(intent.data) }
        val text = values(Intent.EXTRA_TEXT).filterIsInstance<CharSequence>().map { it.toString() }.distinct().joinToString("\n")
        return ShareAsk(
            action = intent.action,
            type = intent.type,
            text = text.takeIf { it.isNotBlank() } ?: intent.getStringExtra(Intent.EXTRA_HTML_TEXT)?.let {
                Html.fromHtml(it.take(ShareIntake.MAX_TEXT), Html.FROM_HTML_MODE_COMPACT).toString()
            },
            subject = intent.getCharSequenceExtra(Intent.EXTRA_SUBJECT)?.toString(),
            title = intent.getCharSequenceExtra(Intent.EXTRA_TITLE)?.toString(),
            streams = streams.map { it.toString() },
            clip = items.mapNotNull { it.uri?.toString() },
            clipText = items.mapNotNull { it.text?.toString() },
            shortcut = intent.getStringExtra(ShortcutManagerCompat.EXTRA_SHORTCUT_ID),
            fromHistory = intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0,
        )
    }

    /**
     * Takes what [intent] shares: null when it shares nothing (or was dealt with before). The files
     * start being copied in at once, while the window that was handed them is still there.
     */
    fun receive(context: Context, intent: Intent): Shared? {
        val read = runCatching { ShareIntake.read(describe(intent)) }.getOrNull() ?: return null
        val s = Shared(read.text, read.key, coming = read.files.size).aimed()
        // Shared again before a chat was picked for the last one: the newest is what is meant.
        if (s.key == null) left()
        waiting.add(s)
        if (read.files.isNotEmpty()) s.job = Beetle.always.launch { bringIn(context.applicationContext, s, read.files.map(Uri::parse), intent.type) }
        else arrivals++
        return s
    }

    private suspend fun bringIn(context: Context, s: Shared, uris: List<Uri>, hint: String?) {
        val max = Beetle.repo.features.value.maxBytes
        for (uri in uris) {
            try {
                val about = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) { Locals.about(context, uri, hint) }
                val file = Locals.copyIn(context, uri, about, max)
                val a = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) { Locals.attachment(file, about) }
                if (s in waiting) s.files.add(a) else Locals.forget(file)
            } catch (e: CancellationException) {
                throw e
            } catch (e: LocalError) {
                s.problems.add(e.message ?: "A file couldn’t be read.")
            } catch (e: Exception) {
                Log.w("BeetleShare", "Could not take a shared file", e)
                s.problems.add("A file couldn’t be read. Share it again.")
            } finally {
                s.coming = (s.coming - 1).coerceAtLeast(0)
            }
        }
        arrivals++
    }

    /** Words from inside Beetle (a link from the viewer, say), for the chat [key] or the one the carbon picks. */
    fun hold(text: String, key: String?): Shared = Shared(text, key).aimed().also { if (key == null) left(); waiting.add(it); arrivals++ }

    /** A file Beetle made itself (a photo a silicon asked for), for the chat [key]. */
    fun hold(context: Context, file: File, name: String, mime: String, key: String?): Shared {
        val s = Shared(null, key).aimed()
        val moved = Locals.moveIn(context, file, name)
        s.files.add(Locals.attachment(moved, Locals.About(moved.name, mime, moved.length())))
        waiting.add(s)
        arrivals++
        return s
    }

    fun aim(s: Shared, key: String) { s.key = key; s.aimed(); arrivals++ }

    /** A chat is one account's: that of the one it was picked in. */
    private fun Shared.aimed() = apply { seat = if (key == null) null else Beetle.seat }

    /** The chat it named is not there: the carbon picks one. */
    fun unaim(s: Shared) { s.key = null; s.seat = null }

    /** The chat [key] opened: every finished share for it goes into its composer, oldest first. Ones still being copied come when they are done. */
    fun take(key: String): List<Shared> = waiting.filter { mine(it, key) && it.ready }.also { waiting.removeAll(it) }

    /** Whether files for [key] are still being copied in (its composer says so). */
    fun comingFor(key: String): Int = waiting.filter { mine(it, key) }.sumOf { it.coming }

    /** Turned down: its copying stops and its files leave the phone. Only this share: another is untouched. */
    fun drop(s: Shared) {
        if (!waiting.remove(s)) return
        s.job?.cancel()
        s.files.forEach { Locals.forget(Beetle.app, it.local) }
    }

    /** The account is signed out: what was meant for its chats goes. */
    fun forget() = waiting.filter { it.seat === Beetle.seat }.forEach(::drop)

    /** "Send to…" was left without a chat being picked: what waited there is turned down. */
    fun left() = waiting.filter { it.key == null }.forEach { drop(it) }
}

/** "Send to…": what was shared, and the chats, newest first, to pick the one it goes to. */
@Composable
fun ShareToScreen(nav: Nav, onAccount: (Seat) -> Unit) {
    val rail by Beetle.repo.rail.collectAsState()
    val shared = Sharing.unaimed
    var filter by remember(shared) { mutableStateOf("") }
    val recent by Beetle.prefs.recentChats.collectAsState()
    val suggested = remember(rail.items, recent) { Shortcuts.suggested(rail.items, recent) }
    Column(Modifier.fillMaxSize().background(Ui.background).imePadding()) {
        TopBar("Send to…", onBack = { nav.back() })
        if (shared == null || shared.empty) {
            val said = shared?.problems?.firstOrNull()
            Empty(Ph.ShareNetwork, if (said != null) "That couldn’t be shared" else "Nothing to send", said ?: "Share something to Beetle from another app.", Modifier.padding(top = 40.dp))
            return
        }
        SharedPreview(shared)
        // Whose chats these are, and the other accounts it could go from.
        val seats by Beetle.accounts.all.collectAsState()
        if (Beetle.accounts.several) AccountPick(seats.filter { it.chosen }, Beetle.seat, onAccount)
        val shown = remember(rail, filter) {
            val q = filter.trim().lowercase()
            // A silicon that was never deployed has no chat to send to.
            rail.items.filter { !it.unfinished && (q.isEmpty() || it.title.lowercase().contains(q) || (it.id ?: "").lowercase().contains(q)) }
        }
        if (rail.items.size > 6 || filter.isNotEmpty()) Field(filter, { filter = it }, "Search", icon = Ph.MagnifyingGlass, modifier = Modifier.padding(horizontal = 14.dp).padding(bottom = 6.dp))
        fun choose(key: String) {
            Sharing.aim(shared, key)
            nav.openChat(key)
        }
        LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
            if (filter.isBlank() && suggested.isNotEmpty()) item("suggested") {
                Row(Modifier.horizontalScroll(rememberScrollState()).padding(horizontal = 14.dp, vertical = 6.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    suggested.forEach { chat ->
                        Row(
                            Modifier.clip(Shapes.container).background(Ui.muted).clickable { choose(chat.key) }
                                .padding(start = 6.dp, end = 12.dp, top = 6.dp, bottom = 6.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Avatar(chat.who, size = 34.dp, group = chat.isGroup)
                            Spacer(Modifier.width(8.dp))
                            Text(chat.title, style = Type.label, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.widthIn(max = 128.dp))
                        }
                    }
                }
            }
            items(shown, key = { it.key }) { item -> ChatRow(item) { choose(item.key) } }
            if (shown.isEmpty()) item("none") {
                Text(when {
                    !rail.loaded -> "Loading chats…"
                    rail.error != null -> rail.error.orEmpty()
                    filter.isBlank() -> "No chats yet."
                    else -> "No chat called that."
                }, style = Type.small, modifier = Modifier.padding(18.dp))
            }
        }
    }
}

/** What is about to be sent: its words, small pictures of its photos, the names of its files, and what is still arriving. */
@Composable
private fun SharedPreview(s: Shared) {
    Column(
        Modifier.padding(horizontal = 14.dp, vertical = 10.dp).fillMaxWidth().clip(Shapes.container).background(Ui.canvas).padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        s.text?.takeIf { it.isNotBlank() }?.let { words ->
            Row(verticalAlignment = Alignment.Top) {
                PhIcon(if (words.startsWith("http://") || words.startsWith("https://")) Ph.Link else Ph.TextAa, size = 18.dp, tint = Ui.textMuted)
                Spacer(Modifier.width(10.dp))
                Text(words.take(400), style = Type.small.copy(color = Ui.ink), maxLines = 3, overflow = TextOverflow.Ellipsis)
            }
        }
        if (s.files.isNotEmpty() || s.coming > 0) {
            Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                s.files.forEach { a ->
                    if (a.kind == "image" || a.kind == "gif") {
                        AsyncImage(model = a.local, contentDescription = a.name, contentScale = ContentScale.Crop, modifier = Modifier.size(56.dp).clip(Shapes.control).background(Ui.muted))
                    } else Row(Modifier.height(56.dp).clip(Shapes.control).background(Ui.muted).padding(horizontal = 10.dp).widthIn(max = 200.dp), verticalAlignment = Alignment.CenterVertically) {
                        PhIcon(if (a.kind == "video") Ph.FilmStrip else if (a.kind == "audio") Ph.Waveform else Ph.File, size = 18.dp, tint = Ui.secondary)
                        Spacer(Modifier.width(8.dp))
                        Column {
                            Text(a.name, style = Type.small.copy(color = Ui.ink), maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text(bytes(a.size), style = Type.tiny, maxLines = 1)
                        }
                    }
                }
                if (s.coming > 0) Box(Modifier.size(56.dp).clip(Shapes.control).background(Ui.muted), contentAlignment = Alignment.Center) {
                    CircularProgressIndicator(Modifier.size(18.dp), color = Ui.faint, strokeWidth = 1.5.dp)
                }
            }
            val said = listOfNotNull(
                ShareIntake.summary(s.files.map { it.kind }).takeIf { it.isNotEmpty() },
                s.coming.takeIf { it > 0 }?.let { if (s.files.isEmpty()) "Getting ${if (it == 1) "the file" else "$it files"}…" else "$it more coming…" },
            ).joinToString(" · ")
            if (said.isNotEmpty()) Text(said, style = Type.tiny)
        }
        s.problems.forEach { Text(it, style = Type.tiny.copy(color = Ui.danger)) }
    }
}
