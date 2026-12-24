package com.teamofsilicons.beetle.open

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.foundation.layout.height
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.sp
import com.teamofsilicons.beetle.ui.IconButton
import kotlinx.coroutines.Job
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import coil3.compose.AsyncImage
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.data.decode
import com.teamofsilicons.beetle.ui.Ph
import com.teamofsilicons.beetle.ui.PhIcon
import com.teamofsilicons.beetle.ui.Shapes
import com.teamofsilicons.beetle.ui.Type
import com.teamofsilicons.beetle.ui.Ui
import com.teamofsilicons.beetle.ui.chat.BigLink
import com.teamofsilicons.beetle.ui.chat.Links
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.async
import java.net.URI

/** Phosphor names, as Beetle's cards and the viewer's actions say them, to the font's glyphs. */
object OpenIcons {
    private val GLYPHS = mapOf(
        "briefcase" to "", "folder" to "", "folder-open" to "", "pencil-simple-line" to "", "pencil-simple" to "", "table" to "",
        "presentation-chart" to "", "phone" to "", "chat-circle" to "", "bug-beetle" to "", "file" to "", "link" to "", "link-break" to "",
        "lock-key" to "", "clock" to "", "users" to "", "x" to "", "check" to "", "download-simple" to "", "share-network" to "",
        "arrow-square-out" to "", "caret-left" to "", "dots-three" to "", "dots-three-vertical" to "", "file-image" to "", "file-video" to "",
        "file-audio" to "", "file-pdf" to "", "file-md" to "", "notebook" to "", "file-xls" to "", "file-csv" to "", "file-doc" to "",
        "file-ppt" to "", "book-open" to "", "text-aa" to "", "file-zip" to "", "cube" to "", "map-trifold" to "", "calendar-blank" to "",
        "address-book" to "", "envelope-simple" to "", "closed-captioning" to "", "file-html" to "", "brackets-curly" to "", "file-code" to "",
        "file-txt" to "", "question" to "", "warning-circle" to "", "export" to "", "copy" to "", "globe" to "", "image" to "",
        "house-simple" to "\ue2c6", "floppy-disk" to "", "eye" to "", "play" to "", "printer" to "", "arrow-counter-clockwise" to "",
    )
    fun of(name: String, otherwise: String = Ph.File): String = GLYPHS[name] ?: otherwise
    fun has(name: String): Boolean = name in GLYPHS
}

/** What Beetle said each link is, kept while the app runs (and only for whoever is signed in). */
object Cards {
    private var whose: String? = null
    private val full = object : LinkedHashMap<String, OpenCard>(64, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, OpenCard>?) = size > 300
    }
    private val quick = HashMap<String, OpenCard>()
    private val asking = HashMap<String, Deferred<OpenCard?>>()

    private fun mine() {
        val now = Beetle.repo.me.value?.account?.id
        if (now != whose) { whose = now; full.clear(); quick.clear(); asking.clear() }
    }

    fun known(link: String): OpenCard? { mine(); return full[link] }

    /** The card, with what the service knows of it (a name, a size, whose it is); null when Beetle can't say. */
    suspend fun of(link: String): OpenCard? = ask(link, false)

    /** Only what a tap needs (`how`), told from the address alone unless the whole card is already here. */
    suspend fun how(link: String): OpenCard? = known(link) ?: quick[link] ?: ask(link, true)

    private suspend fun ask(link: String, fast: Boolean): OpenCard? {
        known(link)?.let { return it }
        val key = (if (fast) "q " else "f ") + link
        val wait = asking.getOrPut(key) {
            Beetle.scope.async {
                runCatching { Beetle.api.get("/api/open/card?u=${OpenLinks.enc(link)}${if (fast) "&quick=1" else ""}").decode<OpenCard>() }.getOrNull()
            }
        }
        val card = try { wait.await() } finally { asking.remove(key) }
        if (card != null) { if (fast) { if (quick.size > 300) quick.clear(); quick[link] = card } else full[link] = card }
        return card
    }
}

/**
 * A link Beetle can open, as its card: a name, what it is and whose, a deck's first slide. Until
 * Beetle has said what it is, and when it is only a page somewhere, it is the plain link tag
 * ([under]: nothing, for a card that goes under a message's words).
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun LinkCard(u: URI, under: Boolean = false, onLong: (() -> Unit)? = null) {
    val link = u.toString()
    val context = LocalContext.current
    val opener = LocalOpener.current
    val worth = OpenLinks.opensHere(link, Beetle.api.base)
    val card by produceState(if (worth) Cards.known(link) else null, link) { value = if (worth) Cards.of(link) else null }
    val c = card
    if (c == null || !c.drawn) {
        if (!under) BigLink(u, onLong)
        return
    }
    // A file's card has its small preview where the icon is; a deck's first slide stays wide, over its name.
    val isFile = c.file != null
    var saving by remember(link) { mutableStateOf<Job?>(null) }
    var part by remember(link) { mutableFloatStateOf(-1f) }
    Column(
        Modifier.width(264.dp).clip(Shapes.container).background(Ui.background).border(1.dp, Ui.border, Shapes.container)
            .combinedClickable(onClick = { opener?.follow(c, link) ?: Links.open(context, link) }, onLongClick = onLong),
    ) {
        if (c.thumb != null && !isFile) AsyncImage(
            model = Beetle.api.url(c.thumb), contentDescription = null, contentScale = ContentScale.Crop,
            modifier = Modifier.fillMaxWidth().aspectRatio(16f / 9f).background(Ui.muted),
        )
        Row(Modifier.padding(start = 10.dp, end = if (c.download != null) 2.dp else 12.dp, top = 9.dp, bottom = 9.dp), verticalAlignment = Alignment.CenterVertically) {
            if (isFile) CardPreview(c) else Box(Modifier.size(36.dp).clip(Shapes.control).background(Ui.muted), contentAlignment = Alignment.Center) { PhIcon(OpenIcons.of(c.icon, Ph.Link), size = 20.dp, tint = Ui.ink) }
            Spacer(Modifier.width(10.dp))
            Column(Modifier.weight(1f)) {
                Text(c.title, style = Type.label, maxLines = 1, overflow = TextOverflow.Ellipsis)
                val under = if (saving != null) (if (part >= 0f) "Saving · ${(part * 100).toInt()}%" else "Saving…") else c.sub
                if (under.isNotBlank()) Text(under, style = Type.tiny, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            // The file itself, to the phone's Downloads: how far it has come shows under its name.
            if (opener != null) c.download?.let { from ->
                if (saving != null) IconButton(Ph.X, { saving?.cancel() }, label = "Stop saving", size = 36.dp, tint = Ui.secondary)
                else IconButton(Ph.DownloadSimple, {
                    part = -1f
                    val name = c.file?.name?.ifBlank { null } ?: c.title
                    saving = opener.download(from, name, c.file?.mime) { got, of ->
                        if (of != null && of > 0) part = (got.toFloat() / of).coerceIn(0f, 1f)
                    }
                    saving?.invokeOnCompletion { saving = null }
                }, label = "Download", size = 36.dp, tint = Ui.secondary)
            }
        }
        if (saving != null && part >= 0f) Box(Modifier.fillMaxWidth().height(3.dp).background(Ui.muted)) { Box(Modifier.fillMaxWidth(part).height(3.dp).background(Ui.accent)) }
    }
}

/**
 * A file's small preview, where its icon is: the picture itself, the first lines of a text file as
 * a tiny page, a table's first rows as a small grid, a PDF's first page drawn here. The icon shows
 * until it has come, and stays when there is none.
 */
@Composable
internal fun CardPreview(c: OpenCard) {
    val context = LocalContext.current
    val how = Previews.how(c)
    val icon: @Composable () -> Unit = { PhIcon(OpenIcons.of(c.icon, Ph.File), size = 22.dp, tint = Ui.ink) }
    val page = Modifier.size(44.dp).clip(Shapes.control).background(Ui.muted).border(1.dp, Ui.border, Shapes.control)
    when (how) {
        "thumb" -> {
            val url = Beetle.api.url(c.thumb!!)
            var failed by remember(url) { mutableStateOf(Previews.gone(url)) }
            Box(page, contentAlignment = Alignment.Center) {
                icon()
                // A 404 is "no preview": the icon stays, and it is not asked for again.
                if (!failed) AsyncImage(model = url, contentDescription = null, contentScale = ContentScale.Crop, modifier = Modifier.matchParentSize(), onError = { Previews.noPreview(url); failed = true })
            }
        }
        "peek" -> {
            val peek by produceState(Previews.peekKnown(c.peek!!), c.peek) { if (value == null) value = Previews.peek(context, c.peek) }
            val p = peek
            if (p == null || (p.lines.isEmpty() && p.rows.isEmpty())) Box(page, contentAlignment = Alignment.Center) { icon() }
            else Box(Modifier.size(44.dp).clip(Shapes.control).background(Ui.background).border(1.dp, Ui.border, Shapes.control).clearAndSetSemantics { }) {
                if (p.kind == "table" && p.rows.isNotEmpty()) Column(Modifier.padding(3.dp)) {
                    p.rows.take(8).forEachIndexed { i, row ->
                        Row(Modifier.fillMaxWidth().height(5.dp).background(if (i == 0) Ui.muted else Ui.background)) {
                            row.take(4).forEach { cell -> Text(cell, style = TINY, maxLines = 1, softWrap = false, modifier = Modifier.weight(1f).padding(horizontal = 1.dp)) }
                        }
                        Box(Modifier.fillMaxWidth().height(0.5.dp).background(Ui.border))
                    }
                } else Text(p.lines.take(12).joinToString("\n"), style = TINY, softWrap = false, modifier = Modifier.padding(start = 4.dp, top = 4.dp, end = 2.dp))
            }
        }
        "pdf" -> {
            val shot by produceState(Previews.pdfKnown(context, c), Previews.pdfKey(c)) { if (value == null) value = Previews.pdf(context, c) }
            Box(page, contentAlignment = Alignment.Center) {
                val f = shot
                if (f == null) icon() else AsyncImage(model = f, contentDescription = null, contentScale = ContentScale.Crop, alignment = Alignment.TopCenter, modifier = Modifier.matchParentSize().background(androidx.compose.ui.graphics.Color.White))
            }
        }
        else -> Box(page, contentAlignment = Alignment.Center) { icon() }
    }
}

private val TINY = androidx.compose.ui.text.TextStyle(fontSize = 3.5.sp, lineHeight = 4.6.sp, color = Ui.soft, fontFamily = androidx.compose.ui.text.font.FontFamily.Monospace)
