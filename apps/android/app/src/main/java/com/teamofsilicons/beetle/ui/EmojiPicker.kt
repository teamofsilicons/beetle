package com.teamofsilicons.beetle.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.text.BasicTextField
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
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.data.BeetleJson
import com.teamofsilicons.beetle.data.CustomEmoji
import com.teamofsilicons.beetle.data.Gif
import com.teamofsilicons.beetle.ui.chat.PackSticker
import com.teamofsilicons.beetle.data.SignIn
import com.teamofsilicons.beetle.data.arr
import com.teamofsilicons.beetle.data.decode
import com.teamofsilicons.beetle.ui.chat.StickerPane
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.jsonObject

/** Every emoji (the web's own files, which come with the app), read once; only those this phone can draw. And the carbon's own. */
object Emojis {
    private var kept: EmojiSet? = null
    private var own: Pair<SignIn?, List<CustomEmoji>>? = null

    /** What has been read so far, for the list over the message box. */
    val now: EmojiSet? get() = kept
    /** Their own emoji on Silicon DM, of whoever is signed in. */
    val mine: List<CustomEmoji> get() = own?.takeIf { it.first == Beetle.store.current }?.second.orEmpty()
    val ready: Boolean get() = kept != null && own?.first == Beetle.store.current

    /** Reads both. A Beetle out of reach leaves things as they are. */
    suspend fun read() {
        mine()
        runCatching { all() }
    }

    suspend fun mine(): List<CustomEmoji> {
        val who = Beetle.store.current
        val got = runCatching { Beetle.api.get("/api/emoji/custom").jsonObject.arr("items")?.map { it.decode<CustomEmoji>() } }.getOrNull() ?: mine
        own = who to got.filter { it.name.isNotBlank() && it.image.startsWith("https://", ignoreCase = true) }
        return mine
    }

    suspend fun all(): EmojiSet {
        kept?.let { return it }
        val drawn = withContext(Dispatchers.Default) {
            fun file(name: String) = Beetle.app.assets.open(name).use { it.readBytes() }
            val got = EmojiSet.parse(BeetleJson.parseToJsonElement(file("emoji.json").decodeToString()), EmojiFinder(file("emoji.find")))
            val paint = android.graphics.Paint()
            got.copy(items = got.items.filter { runCatching { paint.hasGlyph(it.emoji) }.getOrDefault(true) })
        }
        if (drawn.items.isNotEmpty()) kept = drawn
        return drawn
    }
}

/** What Beetle's own picker offers while writing: three kinds in one sheet. */
enum class WriteKind(val label: String) { Emoji("Emoji"), Gif("GIFs"), Sticker("Stickers") }

/** The picker for writing, opened at [start]: the [kinds] this Beetle offers and the silicon's page doesn't hide, at its top. */
@Composable
fun WriteSheet(start: WriteKind, kinds: List<WriteKind>, onEmoji: (String, String?) -> Unit, onGif: (Gif) -> Unit, onSticker: (PackSticker) -> Unit, onDismiss: () -> Unit, search: String = "", onStickerAsk: ((String) -> Unit)? = null) {
    var at by remember { mutableStateOf(start) }
    Sheet(onDismiss, title = if (kinds.size > 1) null else at.label, own = true) {
        if (kinds.size > 1) Segmented(kinds.map { it.name to it.label }, at.name, Modifier.fillMaxWidth().padding(horizontal = 14.dp).padding(top = 4.dp, bottom = 10.dp), stretch = true, plain = true) { at = WriteKind.valueOf(it) }
        // One height for the three: the sheet doesn't jump as they change.
        Column(Modifier.fillMaxWidth().height(440.dp)) {
            when (at) {
                WriteKind.Emoji -> EmojiPane(onEmoji)
                WriteKind.Gif -> GifPane(search, onGif)
                WriteKind.Sticker -> StickerPane(onSticker, onStickerAsk)
            }
        }
    }
}

/** An emoji for a reaction: no GIF can be one. */
@Composable
fun EmojiSheet(onPick: (String, String?) -> Unit, onDismiss: () -> Unit, title: String = "Emoji") = Sheet(onDismiss, title = title, own = true) {
    Column(Modifier.fillMaxWidth().height(440.dp)) { EmojiPane(onPick) }
}

/**
 * The emoji (web/tab/tab.js emojiPicker): a search, then every one by category, with the
 * carbon's own emoji on Silicon DM first under "Yours" when they have any. [onPick] gets the emoji,
 * and for one of their own (":name:") its picture too. When Beetle's list can't be had, a short
 * list of the usual ones stands in.
 */
@Composable
private fun ColumnScope.EmojiPane(onPick: (String, String?) -> Unit) {
    var set by remember { mutableStateOf(Emojis.now) }
    var own by remember { mutableStateOf(Emojis.mine) }
    var q by remember { mutableStateOf("") }
    LaunchedEffect(Unit) {
        set = runCatching { Emojis.all() }.getOrNull()?.takeIf { it.items.isNotEmpty() } ?: EmojiSet(listOf("Emoji"), USUAL_EMOJI.map { EmojiItem(it, "", emptyList(), 0, emptyList()) })
    }
    LaunchedEffect(Unit) { own = Emojis.mine() }
    Row(
        Modifier.fillMaxWidth().padding(horizontal = 14.dp).padding(bottom = 8.dp).height(40.dp).clip(Shapes.control).border(1.dp, Ui.border, Shapes.control).padding(horizontal = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        PhIcon(Ph.MagnifyingGlass, size = 16.dp, tint = Ui.faint)
        Spacer(Modifier.width(8.dp))
        Box(Modifier.weight(1f)) {
            if (q.isEmpty()) Text("Search emoji", style = Type.body.copy(color = Ui.textMuted))
            BasicTextField(q, { q = it.take(40) }, singleLine = true, textStyle = Type.body, cursorBrush = SolidColor(Ui.accent), keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search), modifier = Modifier.fillMaxWidth())
        }
    }
    val all = set
    // The search waits for a pause in the typing: every new answer is a screenful of emoji to draw.
    var words by remember { mutableStateOf("") }
    LaunchedEffect(q) { if (q.isNotBlank()) delay(220); words = q.trim() }
    val found = remember(all, words) { if (words.isEmpty()) emptyList() else all?.search(words, most = 48).orEmpty() }
    val ownFound = remember(own, words) { val w = words.lowercase().replace(Regex("[^a-z0-9_]"), "_"); if (words.isEmpty()) own else own.filter { it.name.lowercase().contains(w) } }
    LazyVerticalGrid(GridCells.Adaptive(44.dp), Modifier.fillMaxWidth().weight(1f).padding(horizontal = 10.dp)) {
        fun head(name: String) = item(span = { GridItemSpan(maxLineSpan) }, contentType = "head") {
            Text(name, style = Type.tiny.copy(fontSize = 12.sp), modifier = Modifier.padding(start = 6.dp, top = 10.dp, bottom = 4.dp))
        }
        fun note(text: String) = item(span = { GridItemSpan(maxLineSpan) }) { Text(text, style = Type.small, modifier = Modifier.fillMaxWidth().padding(24.dp)) }
        fun ours(list: List<CustomEmoji>) = items(list, key = { "own:" + it.name }, contentType = { "own" }) { x ->
            val name = x.emoji.ifBlank { ":${x.name}:" }
            Box(Modifier.size(44.dp).clip(Shapes.control).clickable(role = Role.Button) { onPick(name, x.image) }.semantics { contentDescription = x.name.replace('_', ' ') }, contentAlignment = Alignment.Center) {
                AsyncImage(model = x.image, contentDescription = null, modifier = Modifier.size(28.dp))
            }
        }
        fun keys(list: List<EmojiItem>) = items(list, key = { it.emoji }, contentType = { "emoji" }) { e ->
            Box(Modifier.size(44.dp).clip(Shapes.control).clickable(role = Role.Button) { onPick(e.emoji, null) }.semantics { contentDescription = e.names.firstOrNull()?.replace('_', ' ') ?: e.emoji }, contentAlignment = Alignment.Center) {
                Text(e.emoji, style = Type.body.copy(fontSize = 26.sp, lineHeight = 30.sp))
            }
        }
        when {
            all == null -> note("Loading emoji…")
            words.isNotEmpty() -> {
                if (found.isEmpty() && ownFound.isEmpty()) note("No emoji for “$words”.")
                ours(ownFound)
                keys(found)
            }
            else -> {
                if (own.isNotEmpty()) { head("Yours"); ours(own) }
                all.byCategory.forEach { (name, list) -> if (all.byCategory.size > 1 || own.isNotEmpty()) head(name); keys(list) }
            }
        }
    }
}
