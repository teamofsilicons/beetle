package com.teamofsilicons.beetle.ui.chat

import androidx.compose.foundation.layout.fillMaxSize
import coil3.compose.AsyncImage
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.browser.customtabs.CustomTabsIntent
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.InlineTextContent
import androidx.compose.foundation.text.appendInlineContent
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.Placeholder
import androidx.compose.ui.text.PlaceholderVerticalAlign
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import com.teamofsilicons.beetle.data.Who
import com.teamofsilicons.beetle.ui.Ph
import com.teamofsilicons.beetle.ui.PhIcon
import com.teamofsilicons.beetle.ui.Phosphor
import com.teamofsilicons.beetle.ui.Shapes
import com.teamofsilicons.beetle.ui.Type
import com.teamofsilicons.beetle.ui.Ui
import com.teamofsilicons.beetle.open.LocalOpener
import com.teamofsilicons.beetle.open.OpenLinks
import com.teamofsilicons.beetle.ui.toneOf
import java.net.URI

// ---------- links: chips that always say where they go (web/tab/tab.js) ----------

object Links {
    private val HOSTNAME = Regex("^(?:[a-z0-9_-]+\\.)*[a-z0-9_-]+\\.?$|^\\[[0-9a-f:.]+]$", RegexOption.IGNORE_CASE)

    /** An http(s) address with a host people write, without user or password; null for anything else. */
    fun web(raw: String): URI? {
        // Read leniently (as a browser would), then written back without any user or password:
        // "https://bank.com@evil.example" goes to evil.example, and its chip says so.
        val a = runCatching { Uri.parse(raw.trim()) }.getOrNull() ?: return null
        val scheme = a.scheme?.lowercase() ?: return null
        if (scheme != "http" && scheme != "https") return null
        val host = a.host?.lowercase() ?: return null
        if (!HOSTNAME.matches(host) || !host.any { it.isLetterOrDigit() }) return null
        return runCatching { URI(scheme, null, host, a.port, a.path, a.query, a.fragment) }.getOrNull()
    }

    private val BRANDS = mapOf(
        "github.com" to Ph.GithubLogo, "github.io" to Ph.GithubLogo, "gitlab.com" to Ph.GitlabLogo, "youtube.com" to Ph.YoutubeLogo, "youtu.be" to Ph.YoutubeLogo,
        "x.com" to Ph.XLogo, "twitter.com" to Ph.XLogo, "t.co" to Ph.XLogo, "figma.com" to Ph.FigmaLogo, "notion.so" to Ph.NotionLogo, "notion.site" to Ph.NotionLogo, "notion.com" to Ph.NotionLogo,
        "google.com" to Ph.GoogleLogo, "drive.google.com" to Ph.GoogleDriveLogo, "docs.google.com" to Ph.GoogleDriveLogo, "photos.google.com" to Ph.GooglePhotosLogo, "play.google.com" to Ph.GooglePlayLogo,
        "meet.google.com" to Ph.VideoCamera, "zoom.us" to Ph.VideoCamera, "linkedin.com" to Ph.LinkedinLogo, "lnkd.in" to Ph.LinkedinLogo, "slack.com" to Ph.SlackLogo, "discord.com" to Ph.DiscordLogo, "discord.gg" to Ph.DiscordLogo,
        "spotify.com" to Ph.SpotifyLogo, "spotify.link" to Ph.SpotifyLogo, "apple.com" to Ph.AppleLogo, "apps.apple.com" to Ph.AppStoreLogo, "podcasts.apple.com" to Ph.ApplePodcastsLogo,
        "instagram.com" to Ph.InstagramLogo, "reddit.com" to Ph.RedditLogo, "redd.it" to Ph.RedditLogo, "facebook.com" to Ph.FacebookLogo, "fb.com" to Ph.FacebookLogo, "medium.com" to Ph.MediumLogo,
        "stackoverflow.com" to Ph.StackOverflowLogo, "stackexchange.com" to Ph.StackOverflowLogo, "dribbble.com" to Ph.DribbbleLogo, "behance.net" to Ph.BehanceLogo, "dropbox.com" to Ph.DropboxLogo,
        "tiktok.com" to Ph.TiktokLogo, "twitch.tv" to Ph.TwitchLogo, "pinterest.com" to Ph.PinterestLogo, "whatsapp.com" to Ph.WhatsappLogo, "wa.me" to Ph.WhatsappLogo, "t.me" to Ph.TelegramLogo, "telegram.org" to Ph.TelegramLogo,
        "threads.net" to Ph.ThreadsLogo, "mastodon.social" to Ph.MastodonLogo, "codepen.io" to Ph.CodepenLogo, "codesandbox.io" to Ph.CodesandboxLogo, "replit.com" to Ph.ReplitLogo, "dev.to" to Ph.DevToLogo,
        "stripe.com" to Ph.StripeLogo, "paypal.com" to Ph.PaypalLogo, "paypal.me" to Ph.PaypalLogo, "openai.com" to Ph.OpenAiLogo, "chatgpt.com" to Ph.OpenAiLogo, "amazon.com" to Ph.AmazonLogo,
        "soundcloud.com" to Ph.SoundcloudLogo, "patreon.com" to Ph.PatreonLogo, "linktr.ee" to Ph.LinktreeLogo, "framer.com" to Ph.FramerLogo, "coda.io" to Ph.CodaLogo, "tumblr.com" to Ph.TumblrLogo,
    )
    private val SILICON_APPS = mapOf(
        "briefcase" to Ph.Briefcase, "dm" to Ph.ChatCircle, "ring" to Ph.Phone, "accounts" to Ph.UserCircle, "apps" to Ph.SquaresFour, "write" to Ph.PencilSimpleLine,
        "stream" to Ph.Broadcast, "ting" to Ph.Bell, "beetle" to Ph.BugBeetle, "beetles" to Ph.BugBeetle, "docs" to Ph.BookOpen, "developers" to Ph.Code, "ui" to Ph.Palette,
    )

    fun icon(host: String): String {
        val names = host.lowercase().split('.')
        if (names.size > 2 && names.takeLast(2).joinToString(".") == "teamofsilicons.com") {
            for (n in names.dropLast(2).reversed()) SILICON_APPS[n]?.let { return it }
        }
        for (i in 0 until names.size - 1) BRANDS[names.drop(i).joinToString(".")]?.let { return it }
        return Ph.Link
    }

    private fun printable(s: String) = s.filter { c -> Character.getType(c) != Character.CONTROL.toInt() && Character.getType(c) != Character.FORMAT.toInt() && c != ' ' && c != ' ' }
    private fun cut(s: String, n: Int) = if (s.codePointCount(0, s.length) > n) s.take(n - 1) + "…" else s
    private fun middle(s: String, n: Int): String {
        if (s.length <= n) return s
        val head = maxOf(2, Math.round((n - 1) * 0.45).toInt())
        return s.take(head) + "…" + s.takeLast(n - 1 - head)
    }
    private fun squeeze(path: String, room: Int): String {
        if (path.length <= room) return path
        val names = path.split('/').filter { it.isNotEmpty() }
        var best = ""
        if (names.size > 2) {
            for (k in names.size - 1 downTo 1) {
                val t = "/${names[0]}/…/${names.drop(k).joinToString("/")}"
                if (t.length > room) break
                best = t
            }
        }
        if (best.isNotEmpty()) return best
        if (names.size < 2) return middle(path, room)
        val last = names.last()
        return if ("/…/$last".length <= room) "/…/$last" else "/…/${middle(last, room - 3)}"
    }

    /** What a chip shows: the host without "www.", then the path, cut to fit (web shown()). */
    fun shown(u: URI, max: Int): Pair<String, String> {
        val host = u.host.removePrefix("www.") + (if (u.port > 0) ":${u.port}" else "")
        val tail = (u.query?.takeIf { it.isNotEmpty() }?.let { cut("?" + printable(it), 18) } ?: "") + (u.fragment?.takeIf { it.isNotEmpty() }?.let { cut("#" + printable(it), 14) } ?: "")
        val path = printable(u.path.orEmpty()).trimEnd('/').ifEmpty { if (tail.isNotEmpty()) "/" else "" }
        return host to squeeze(path, maxOf(14, max - host.length - tail.length)) + tail
    }

    /** A Markdown link's words, unless they only repeat an address (its own, or one pretending). */
    fun label(words: String, u: URI): String {
        fun bare(s: String) = s.lowercase().replace(Regex("^[a-z][\\w+.-]*://"), "").removePrefix("www.").trimEnd('/')
        val w = words.trim()
        val host = u.host.removePrefix("www.")
        if (w.isEmpty() || Regex("://|^www\\.", RegexOption.IGNORE_CASE).containsMatchIn(w) || bare(w) == host || bare(w) == bare(host + u.path.orEmpty())) return ""
        return w
    }

    /** Trailing punctuation is not part of an address; a closing bracket is when it closes its own. */
    fun trim(raw: String): String {
        var end = raw.length
        val opens = mutableMapOf(')' to raw.count { it == '(' }, ']' to raw.count { it == '[' }, '}' to raw.count { it == '{' })
        val closes = mutableMapOf(')' to raw.count { it == ')' }, ']' to raw.count { it == ']' }, '}' to raw.count { it == '}' })
        while (end > 0) {
            val c = raw[end - 1]
            if (c in ".,:;!?'\"*_~>") end--
            else if ((closes[c] ?: 0) > (opens[c] ?: 0)) { closes[c] = closes.getValue(c) - 1; end-- }
            else break
        }
        return raw.substring(0, end)
    }

    fun open(context: Context, url: String) {
        val uri = Uri.parse(url)
        runCatching { CustomTabsIntent.Builder().setShowTitle(true).build().launchUrl(context, uri) }
            .onFailure { runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } }
    }

    /** The message is a single address and nothing else: it is shown as a tag of its own. */
    fun only(text: String): URI? {
        val t = text.trim()
        if (t.isEmpty() || t.any { it.isWhitespace() }) return null
        return if (Regex("^https?://", RegexOption.IGNORE_CASE).containsMatchIn(t) && trim(t) == t) web(t) else null
    }
}

// ---------- blocks of a silicon's Markdown ----------

sealed interface Block {
    data class Para(val text: String) : Block
    data class Heading(val level: Int, val text: String) : Block
    /** A row of a list, with the mark it was written with ("8)", "3.", or a dot for -, * and +) and how far in it sits. */
    data class Item(val mark: String, val text: String, val depth: Int)
    data class Items(val items: List<Item>) : Block
    data class Quote(val text: String) : Block
    data class Code(val lang: String, val text: String) : Block
    data object Rule : Block
}

fun blocks(md: String): List<Block> {
    val out = ArrayList<Block>()
    val lines = md.replace("\r\n", "\n").split('\n')
    var i = 0
    val para = StringBuilder()
    fun flush() { if (para.isNotBlank()) out.add(Block.Para(para.toString().trimEnd())); para.setLength(0) }
    val row = Regex("^(\\s*)([-*+]|\\d{1,9}[.)])\\s+(.*)$")
    while (i < lines.size) {
        val line = lines[i]
        val fence = Regex("^\\s*(```|~~~)\\s*([\\w+-]*)").find(line)
        when {
            fence != null -> {
                flush()
                val mark = fence.groupValues[1]
                val body = StringBuilder()
                i++
                while (i < lines.size && !lines[i].trimStart().startsWith(mark)) { body.append(lines[i]).append('\n'); i++ }
                out.add(Block.Code(fence.groupValues[2], body.toString().trimEnd('\n')))
            }
            Regex("^\\s{0,3}(#{1,6})\\s+(.*)$").matches(line) -> {
                flush()
                val m = Regex("^\\s{0,3}(#{1,6})\\s+(.*)$").find(line)!!
                out.add(Block.Heading(m.groupValues[1].length, m.groupValues[2].trimEnd('#', ' ')))
            }
            Regex("^\\s{0,3}([-*_])(\\s*\\1){2,}\\s*$").matches(line) -> { flush(); out.add(Block.Rule) }
            line.trimStart().startsWith(">") -> {
                flush()
                val q = StringBuilder()
                while (i < lines.size && lines[i].trimStart().startsWith(">")) { q.append(lines[i].trimStart().removePrefix(">").removePrefix(" ")).append('\n'); i++ }
                out.add(Block.Quote(q.toString().trimEnd()))
                continue
            }
            // A list keeps every mark as it was written: "8)" stays "8)" on the first row, a list
            // that starts at 3 starts at 3. Nothing is counted again (web/tab/tab.js md()).
            row.matches(line) -> {
                flush()
                val items = ArrayList<Block.Item>()
                val open = ArrayList<Int>()                 // how far in the rows above this one were written
                while (i < lines.size) {
                    val l = lines[i]
                    val m = row.find(l)
                    if (m != null) {
                        val indent = m.groupValues[1].replace("\t", "    ").length
                        while (open.isNotEmpty() && open.last() > indent) open.removeAt(open.size - 1)
                        if (open.isEmpty() || open.last() < indent) open.add(indent)
                        val mark = m.groupValues[2]
                        items.add(Block.Item(if (mark[0].isDigit()) mark else "•", m.groupValues[3], minOf(open.size - 1, 6)))
                    } else if (l.isNotBlank() && l.startsWith("  ") && items.isNotEmpty()) items[items.size - 1] = items.last().let { it.copy(text = it.text + "\n" + l.trim()) }
                    else break
                    i++
                }
                out.add(Block.Items(items))
                continue
            }
            line.isBlank() -> flush()
            else -> { if (para.isNotEmpty()) para.append('\n'); para.append(line) }
        }
        i++
    }
    flush()
    return out
}

// ---------- inline: emphasis, code, links and mentions ----------

class Chip(val kind: String, val url: String = "", val host: String = "", val path: String = "", val label: String = "", val icon: String = Ph.Link, val who: Who? = null)

private val ESCAPED = Regex("\\\\([*_`~#|>\\[\\]])")
private val MENTION = Regex("(^|[\\s(>])@((?:c|si):[a-z0-9](?:[a-z0-9_.-]*[a-z0-9_])?)(?![\\p{L}\\p{N}_])")
private val BARE = Regex("(^|[\\s(<\"'*_>])(https?://[^\\s<>\"]+)", RegexOption.IGNORE_CASE)
private val MDLINK = Regex("\\[([^\\]\\n]{1,300})]\\((https?://[^\\s)]+(?:\\([^\\s)]*\\))?[^\\s)]*)\\)", RegexOption.IGNORE_CASE)

/** The Briefcase links among a message's words, each once, at most three: their cards go under the words. */
internal fun briefcaseLinks(text: String): List<URI> =
    (MDLINK.findAll(text).map { it.groupValues[2] } + BARE.findAll(text).map { Links.trim(it.groupValues[2]) })
        .filter { OpenLinks.briefcase(it) }.mapNotNull { Links.web(it) }.distinctBy { it.toString() }.take(3).toList()

/**
 * Builds a line of text with its chips. `markdown` reads **bold**, *italic*, `code`, ~~strike~~ and
 * [words](address) as a silicon writes them; a person's words are shown as written, with only
 * their addresses and mentions made chips.
 */
fun inline(text: String, markdown: Boolean, names: (String) -> Who?): Pair<AnnotatedString, List<Chip>> {
    val chips = ArrayList<Chip>()
    // First the parts that are chips or code: everything else is styled around them.
    data class Piece(val start: Int, val end: Int, val chip: Chip?, val code: String?, val mark: String? = null)
    val pieces = ArrayList<Piece>()
    fun free(s: Int, e: Int) = pieces.none { s < it.end && e > it.start }
    if (markdown) {
        Regex("`([^`\\n]+)`").findAll(text).forEach { m -> pieces.add(Piece(m.range.first, m.range.last + 1, null, m.groupValues[1])) }
        // A backslash before one of Markdown's own marks means "this is not a mark": the mark is shown, the backslash is not.
        ESCAPED.findAll(text).forEach { m -> if (free(m.range.first, m.range.last + 1)) pieces.add(Piece(m.range.first, m.range.last + 1, null, null, m.groupValues[1])) }
        MDLINK.findAll(text).forEach { m ->
            if (!free(m.range.first, m.range.last + 1)) return@forEach
            val u = Links.web(m.groupValues[2]) ?: return@forEach
            val (host, path) = Links.shown(u, 44)
            val label = Links.label(m.groupValues[1].replace(Regex("[*_`~]"), ""), u)
            pieces.add(Piece(m.range.first, m.range.last + 1, Chip("link", u.toString(), host, if (label.isEmpty()) path else "", label, Links.icon(u.host)), null))
        }
    }
    BARE.findAll(text).forEach { m ->
        val start = m.groups[2]!!.range.first
        val raw = Links.trim(m.groupValues[2])
        val end = start + raw.length
        if (!free(start, end)) return@forEach
        val u = Links.web(raw) ?: return@forEach
        val (host, path) = Links.shown(u, 44)
        pieces.add(Piece(start, end, Chip("link", u.toString(), host, path, "", Links.icon(u.host)), null))
    }
    MENTION.findAll(text).forEach { m ->
        val g = m.groups[2]!!
        val start = g.range.first - 1
        val end = g.range.last + 1
        if (!free(start, end)) return@forEach
        val id = g.value
        val who = names(id) ?: Who(id = id, name = id.substringAfter(':'))
        pieces.add(Piece(start, end, Chip("mention", label = "@" + who.label, who = who), null))
    }
    pieces.sortBy { it.start }
    val out = buildAnnotatedString {
        var at = 0
        fun styled(s: String) {
            if (!markdown) { append(s); return }
            emphasis(s)
        }
        for (p in pieces) {
            if (p.start > at) styled(text.substring(at, p.start))
            if (p.chip != null) {
                chips.add(p.chip)
                appendInlineContent("chip${chips.size - 1}", if (p.chip.kind == "link") p.chip.url else p.chip.label)
            } else if (p.mark != null) {
                append(p.mark)
            } else if (p.code != null) {
                withStyle(SpanStyle(fontFamily = FontFamily.Monospace, fontSize = 0.88.em, background = Color(0x14000000))) { append(" ${p.code} ") }
            }
            at = p.end
        }
        if (at < text.length) styled(text.substring(at))
    }
    return out to chips
}

/**
 * **bold**, *italic*, _italic_ and ~~strike~~ (no links or code in here), read as the web reads them: a
 * mark opens only right before a word and closes only right after one, so "2 * 3 * 4" keeps its
 * stars and "__init__" its underscores.
 */
private val EMPHASIS = Regex(
    "\\*\\*(?!\\s)([^*\\n]+?)(?<!\\s)\\*\\*" +
        "|(?<![\\w*])\\*(?!\\s)([^*\\n]+?)(?<!\\s)\\*(?!\\w)" +
        "|(?<![\\w_])_(?!\\s)([^_\\n]+?)(?<!\\s)_(?!\\w)" +
        "|~~(?!\\s)([^~\\n]+?)(?<!\\s)~~",
)
private fun AnnotatedString.Builder.emphasis(s: String) {
    var at = 0
    for (m in EMPHASIS.findAll(s)) {
        if (m.range.first > at) append(s.substring(at, m.range.first))
        when {
            m.groups[1] != null -> withStyle(SpanStyle(fontWeight = FontWeight(650))) { emphasis(m.groupValues[1]) }
            m.groups[2] != null -> withStyle(SpanStyle(fontStyle = FontStyle.Italic)) { emphasis(m.groupValues[2]) }
            m.groups[3] != null -> withStyle(SpanStyle(fontStyle = FontStyle.Italic)) { emphasis(m.groupValues[3]) }
            m.groups[4] != null -> withStyle(SpanStyle(textDecoration = TextDecoration.LineThrough)) { emphasis(m.groupValues[4]) }
        }
        at = m.range.last + 1
    }
    if (at < s.length) append(s.substring(at))
}

/**
 * Words with their chips, wrapped like any text. Each chip is laid out at its measured width, so a
 * link always reads as a tag: its icon, then its host and path (or its words, then its host).
 */
@Composable
fun RichLine(text: String, markdown: Boolean, style: TextStyle, ink: Color, mine: Boolean, names: (String) -> Who?, modifier: Modifier = Modifier, emojis: Map<String, String> = emptyMap()) {
    val context = LocalContext.current
    val opener = LocalOpener.current
    val (written, chips) = remember(text, markdown) { inline(text, markdown, names) }
    // The sender's own emoji (":name:") are drawn as their pictures, except inside code.
    val (annotated, pictures) = remember(written, emojis) {
        val spots = emojiSpots(written.text, emojis).filter { (at, _) ->
            written.spanStyles.none { it.item.fontFamily == FontFamily.Monospace && it.start <= at.first && it.end > at.last }
        }
        if (spots.isEmpty()) written to emptyList() else buildAnnotatedString {
            var from = 0
            spots.forEachIndexed { i, (at, _) ->
                append(written.subSequence(from, at.first))
                appendInlineContent("emoji$i", written.text.substring(at))
                from = at.last + 1
            }
            append(written.subSequence(from, written.length))
        } to spots.map { it.second }
    }
    if (chips.isEmpty() && pictures.isEmpty()) {
        Text(annotated, style = style.copy(color = ink), modifier = modifier)
        return
    }
    val measurer = rememberTextMeasurer()
    val density = LocalDensity.current
    val chipStyle = style.copy(fontSize = (style.fontSize.value * 0.88f).sp, lineHeight = (style.fontSize.value * 1.1f).sp)
    val inlineContent = remember(annotated, chips, pictures, style, opener) {
        pictures.mapIndexed { i, image ->
            val side = (style.fontSize.value * 1.3f).sp
            "emoji$i" to InlineTextContent(Placeholder(side, side, PlaceholderVerticalAlign.TextCenter)) { name ->
                AsyncImage(model = image, contentDescription = name, modifier = Modifier.fillMaxSize())
            }
        }.toMap() + chips.mapIndexed { i, chip ->
            val words = if (chip.kind == "mention") chip.label else if (chip.label.isNotEmpty()) chip.label + "  " + chip.host else chip.host + chip.path
            val w = measurer.measure(AnnotatedString(words), chipStyle, maxLines = 1).size.width
            val extra = with(density) { (if (chip.kind == "mention") 10.dp else 32.dp).toPx() }
            // No wider than the words of a bubble can be: a longer link ends in dots inside it.
            val width = with(density) { minOf(w + extra, 274.dp.toPx()).toSp() }
            "chip$i" to InlineTextContent(Placeholder(width, (style.lineHeight.value * 1.02f).sp, PlaceholderVerticalAlign.TextCenter)) {
                ChipView(chip, chipStyle, ink, mine) { if (chip.kind == "link") opener?.link(chip.url) ?: Links.open(context, chip.url) }
            }
        }.toMap()
    }
    Text(annotated, style = style.copy(color = ink), inlineContent = inlineContent, modifier = modifier)
}

@Composable
private fun ChipView(chip: Chip, style: TextStyle, ink: Color, mine: Boolean, onClick: () -> Unit) {
    if (chip.kind == "mention") {
        val who = chip.who
        val tone = toneOf(who?.uuid ?: who?.id)
        val color = if (mine) ink else tone.ink
        Box(Modifier.fillMaxHeight().clip(Shapes.detail).background(if (mine) ink.copy(alpha = 0.16f) else tone.tint).padding(horizontal = 3.dp), contentAlignment = Alignment.Center) {
            Text(chip.label, style = style.copy(color = color, fontWeight = FontWeight(550)), maxLines = 1)
        }
        return
    }
    val bg = if (mine) ink.copy(alpha = 0.06f) else Ui.background.copy(alpha = 0.7f)
    val edge = if (mine) ink.copy(alpha = 0.32f) else Ui.ink.copy(alpha = 0.1f)
    Row(
        Modifier.fillMaxHeight().clip(Shapes.control).background(bg).border(1.dp, edge, Shapes.control).clickable(onClick = onClick).padding(horizontal = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        PhIcon(chip.icon, size = (style.fontSize.value + 1).dp, tint = if (mine) ink else Ui.secondary)
        Spacer(Modifier.width(4.dp))
        if (chip.label.isNotEmpty()) {
            Text(chip.label, style = style.copy(color = if (mine) ink else Ui.ink, fontWeight = FontWeight(550)), maxLines = 1, overflow = TextOverflow.Ellipsis)
            Spacer(Modifier.width(5.dp))
            Text(chip.host, style = style.copy(color = if (mine) ink.copy(alpha = 0.75f) else Ui.textMuted), maxLines = 1)
        } else {
            Text(chip.host, style = style.copy(color = if (mine) ink else Ui.ink, fontWeight = FontWeight(550)), maxLines = 1)
            Text(chip.path, style = style.copy(color = if (mine) ink.copy(alpha = 0.75f) else Ui.textMuted), maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}

/** A message alone as a link: a tag of its own, bigger, outside any bubble. */
@Composable
fun BigLink(u: URI, onLongPress: (() -> Unit)? = null) {
    val context = LocalContext.current
    val opener = LocalOpener.current
    val (host, path) = Links.shown(u, 60)
    Row(
        Modifier.clip(Shapes.container).background(Ui.background).border(1.dp, Ui.border, Shapes.container)
            .clickable { opener?.link(u.toString()) ?: Links.open(context, u.toString()) }.padding(horizontal = 12.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.clip(Shapes.control).background(Ui.muted).padding(7.dp)) { PhIcon(Links.icon(u.host), size = 20.dp, tint = Ui.ink) }
        Spacer(Modifier.width(10.dp))
        Column {
            Text(host, style = Type.label, maxLines = 1)
            if (path.isNotEmpty()) Text(path, style = Type.small, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}

/** A whole message: Markdown blocks for a silicon, lines as written for a person. */
@Composable
fun RichText(text: String, markdown: Boolean, ink: Color, mine: Boolean, emojis: Map<String, String> = emptyMap(), names: (String) -> Who?) {
    val style = Type.bubble
    if (!markdown) {
        RichLine(text, false, style, ink, mine, names, emojis = emojis)
        return
    }
    val list = remember(text) { blocks(text) }
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        for (b in list) when (b) {
            is Block.Para -> RichLine(b.text, true, style, ink, mine, names, emojis = emojis)
            is Block.Heading -> RichLine(b.text, true, style.copy(fontWeight = FontWeight(650), fontSize = if (b.level <= 2) 18.sp else 16.sp), ink, mine, names)
            is Block.Quote -> Row {
                Box(Modifier.width(3.dp).padding(vertical = 2.dp).clip(CircleShape).background(ink.copy(alpha = 0.25f)).fillMaxHeight())
                Spacer(Modifier.width(8.dp))
                RichLine(b.text, true, style.copy(color = ink.copy(alpha = 0.8f)), ink.copy(alpha = 0.8f), mine, names)
            }
            is Block.Items -> {
                // Each row's own mark, in a column as wide as the longest one, so the words line up.
                val room = b.items.maxOf { it.mark.length }
                val hang = with(LocalDensity.current) { (style.fontSize.value * (0.56f * room + 0.5f)).sp.toDp() }
                Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                    for (item in b.items) Row(Modifier.padding(start = (item.depth * 16).dp)) {
                        Text(item.mark, style = style.copy(color = ink.copy(alpha = 0.6f)), maxLines = 1, softWrap = false, modifier = Modifier.widthIn(min = hang).padding(end = 4.dp))
                        RichLine(item.text, true, style, ink, mine, names, Modifier.weight(1f), emojis)
                    }
                }
            }
            is Block.Code -> Box(
                Modifier.fillMaxWidth().clip(Shapes.control).background(lerp(Ui.background, Ui.ink, 0.05f)).horizontalScroll(rememberScrollState()).padding(10.dp),
            ) { Text(b.text, style = Type.mono) }
            Block.Rule -> Box(Modifier.fillMaxWidth().padding(vertical = 4.dp).background(ink.copy(alpha = 0.15f)).padding(top = 1.dp))
        }
    }
}

/** A few emoji alone are shown large, without a bubble. */
fun emojiOnly(text: String): Boolean {
    val t = text.trim()
    if (t.isEmpty() || t.length > 24) return false
    val it = java.text.BreakIterator.getCharacterInstance()
    it.setText(t)
    var count = 0
    var start = it.first()
    var end = it.next()
    while (end != java.text.BreakIterator.DONE) {
        val g = t.substring(start, end)
        if (g.isBlank()) { start = end; end = it.next(); continue }
        val cp = g.codePointAt(0)
        val emoji = cp >= 0x1F000 || cp in 0x2600..0x27BF || cp in 0x2B00..0x2BFF || cp in 0x2190..0x21FF || cp == 0x00A9 || cp == 0x00AE || cp in 0x2300..0x23FF
        if (!emoji) return false
        count++
        start = end
        end = it.next()
    }
    return count in 1..3
}

@Suppress("unused")
private val keepPhosphor = Phosphor
