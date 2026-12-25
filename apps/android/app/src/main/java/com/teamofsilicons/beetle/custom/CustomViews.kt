package com.teamofsilicons.beetle.custom

import android.app.DatePickerDialog
import android.app.TimePickerDialog
import android.text.format.DateFormat
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.SwipeToDismissBox
import androidx.compose.material3.SwipeToDismissBoxValue
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.rememberSwipeToDismissBoxState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import com.teamofsilicons.beetle.ui.Dots
import com.teamofsilicons.beetle.ui.Ph
import com.teamofsilicons.beetle.ui.PhIcon
import com.teamofsilicons.beetle.ui.Segmented
import com.teamofsilicons.beetle.ui.Shapes
import com.teamofsilicons.beetle.ui.Sheet
import com.teamofsilicons.beetle.ui.SheetItem
import com.teamofsilicons.beetle.ui.Type
import com.teamofsilicons.beetle.ui.Ui
import com.teamofsilicons.beetle.widget.SiliconWidgets
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.OffsetDateTime
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.util.UUID

// Draws what a silicon added to a chat with Beetle's own controls (docs/standard-interface.md;
// web/tab/standard.js is the web's). Panels are bottom sheets, and a banner a strip under the header.

// ---------- colours ----------

private fun toneOf(c: String?): Ui.Tone? = when (c) {
    "blue" -> Ui.blue; "violet" -> Ui.violet; "green" -> Ui.green; "amber" -> Ui.amber; "orange" -> Ui.orange; "coral" -> Ui.coral; "rose" -> Ui.rose
    "gray" -> Ui.Tone(Color(0xFF737373), Color(0xFF353535), Color(0xFFF3F3F3))
    else -> null
}

private val HEX = Regex("^#[0-9a-fA-F]{6}$")

private fun plainOf(c: String?): Color? = when (c) {
    "ink" -> Color(0xFF1B1B1B); "muted" -> Color(0xFF555555); "faint" -> Color(0xFFA4A4A4); "white" -> Color.White; "black" -> Color(0xFF181818)
    else -> c?.takeIf { HEX.matches(it) }?.let { Color(0xFF000000 or it.drop(1).toLong(16)) }
}

/** As words are written in it. */
fun inkColor(c: String?): Color? = toneOf(c)?.ink ?: plainOf(c)

/** As a ground or a fill. */
fun fillColor(c: String?): Color? = toneOf(c)?.fill ?: if (c == "muted") Color(0xFFF3F3F3) else plainOf(c)

/** White or ink, whichever reads better on [ground]. */
fun inkOn(ground: Color): Color {
    val l = ground.luminance()
    val white = 1.05f / (l + 0.05f)
    val ink = (l + 0.05f) / (Ui.ink.luminance() + 0.05f)
    // White is kept on the tones it is drawn on everywhere in Beetle, where the two are close.
    return if (white >= 3f || white >= ink) Color.White else Ui.ink
}

/** The chat's own colours, where a silicon changed them; null: as everywhere. */
data class ChatLook(val accent: Color? = null, val ground: Color? = null, val bubble: Color? = null, val reply: Color? = null)

fun lookOf(theme: Map<String, String>): ChatLook {
    val accent = fillColor(theme["accent"])
    return ChatLook(accent, fillColor(theme["bg"]), fillColor(theme["bubble"]) ?: accent, fillColor(theme["reply"]))
}

val LocalChatLook = compositionLocalOf { ChatLook() }

/** What the words are in, inside a part drawn on a colour of its own. */
private val LocalInk = compositionLocalOf<Color?> { null }

private fun glyph(name: String?): String? = SiliconWidgets.glyphOf(com.teamofsilicons.beetle.Beetle.app, name)
internal fun glyphOr(name: String?, otherwise: String): String = glyph(name) ?: otherwise

// ---------- where a part is drawn ----------

/** What the parts of a panel need of the chat they are in. */
class PanelHost(
    val custom: ChatCustom, val panel: String, val accent: Color, val nameOf: (String) -> String, val me: String,
    val opens: (String) -> Unit, val sends: (String) -> Unit, val link: (String) -> Unit, val close: () -> Unit,
)

/** A panel as a bottom sheet: its name, whose it is in a group, and its parts. */
@Composable
fun PanelSheet(panel: ChatPanel, host: PanelHost, group: Boolean, onDismiss: () -> Unit) {
    Sheet(onDismiss) {
        Column(Modifier.padding(horizontal = 20.dp, vertical = 6.dp)) {
            Text(panel.title, style = Type.title)
            if (group && panel.by != null) Text("By ${host.nameOf(panel.by)}", style = Type.small)
        }
        Column(Modifier.fillMaxWidth().heightIn(max = 620.dp).verticalScroll(rememberScrollState()).imePadding().padding(horizontal = 20.dp, vertical = 8.dp)) {
            panel.layout?.let { PartView(it, host) }
        }
    }
}

/** A strip under the header, always there. */
@Composable
fun BannerStrip(panel: ChatPanel, host: PanelHost) {
    Column(Modifier.fillMaxWidth().background(Ui.background).padding(horizontal = 14.dp, vertical = 8.dp).semantics { contentDescription = panel.title }) { panel.layout?.let { PartView(it, host) } }
    Box(Modifier.fillMaxWidth().height(1.dp).background(Ui.borderSubtle))
}

// ---------- the parts ----------

@Composable
private fun Kids(p: Bit, host: PanelHost) = p.children.forEach { PartView(it, host) }

@Composable
fun PartView(p: Bit, host: PanelHost, modifier: Modifier = Modifier, wide: Boolean = true) {
    when (p.type) {
        "text" -> Words(host.custom.words(p, p.str("text").orEmpty()), p, modifier)
        "countdown" -> Countdown(p, modifier)
        "icon" -> glyph(p.str("icon"))?.let { PhIcon(it, size = (p.num("size") ?: 20f).dp, tint = inkColor(p.str("color")) ?: LocalInk.current ?: Ui.textMuted, modifier = modifier) }
        "image" -> Picture(p, modifier)
        "progress" -> if (p.str("style") == "ring") Ring(p, host, modifier) else Bar(p, host, modifier)
        "chart" -> Chart(p, host, modifier)
        "check" -> TickRow(host.custom.on(p), p.str("text").orEmpty(), p.str("detail"), fillColor(p.str("color")) ?: host.accent, modifier) { on -> host.custom.put(host.panel, p, JsonPrimitive(on), "value" to on) }
        "toggle" -> SwitchRow(p, host, modifier)
        "button" -> Press(p, host, modifier)
        "spacer" -> Spacer(modifier.then(p.num("size")?.let { Modifier.size(it.dp) } ?: Modifier))
        "divider" -> Box((if (wide) modifier.fillMaxWidth().height(1.dp) else modifier.width(1.dp).height(20.dp)).background(fillColor(p.str("color")) ?: Ui.border))
        "pages" -> Pages(p, host, modifier)
        "tabs" -> Tabs(p, host, modifier)
        "input" -> Input(p, host, modifier)
        "select" -> Select(p, host, modifier)
        "list" -> ListPart(p, host, modifier)
        // A box, or a part this Beetle doesn't know yet: what is in it.
        else -> if (p.children.isNotEmpty() || p.type in setOf("col", "row", "stack", "grid")) BoxPart(p, host, modifier, wide)
    }
}

private fun across(a: String?): Alignment.Horizontal = when (a) { "center" -> Alignment.CenterHorizontally; "end" -> Alignment.End; else -> Alignment.Start }
private fun down(a: String?): Alignment.Vertical = when (a) { "start" -> Alignment.Top; "end" -> Alignment.Bottom; else -> Alignment.CenterVertically }

@Composable
private fun BoxPart(p: Bit, host: PanelHost, modifier: Modifier, wide: Boolean) {
    val gap = (p.num("gap") ?: if (p.type == "stack") 0f else 8f).dp
    val ground = fillColor(p.str("bg"))
    val tap = p.str("tap")
    val link = p.str("link")
    val go: (() -> Unit)? = when { link != null -> ({ host.link(link) }); tap != null -> ({ host.custom.press("panel" to host.panel, "part" to tap) }); else -> null }
    val m = modifier
        .then(p.num("width")?.let { Modifier.width(it.dp) } ?: Modifier)
        .then(p.num("height")?.let { Modifier.height(it.dp) } ?: Modifier)
        .then(p.num("radius")?.takeIf { it > 0 }?.let { Modifier.clip(com.teamofsilicons.beetle.ui.SquircleShape(it.dp)) } ?: Modifier)
        .then(if (ground != null) Modifier.background(ground) else Modifier)
        .then(if (go != null) Modifier.clickable(role = Role.Button, onClick = go) else Modifier)
        .padding((p.num("pad") ?: 0f).dp)
    CompositionLocalProvider(LocalInk provides (ground?.let(::inkOn) ?: LocalInk.current)) {
        when (p.type) {
            "row" -> Row(if (wide) m.fillMaxWidth() else m, if (p.flag("spread")) Arrangement.SpaceBetween else Arrangement.spacedBy(gap), down(p.str("align"))) {
                p.children.forEach { c ->
                    // Words and boxes give way before a button or an icon does.
                    val gives = c.type in setOf("text", "col", "row", "grid", "stack", "countdown", "tabs")
                    val room = c.type == "spacer" && !c.has("size")
                    val fills = c.type in setOf("check", "toggle", "chart", "input", "select", "list") || (c.type == "progress" && c.str("style") != "ring")
                    PartView(c, host, when {
                        c.flag("grow") || room || fills -> Modifier.weight(1f)
                        gives && !c.has("width") -> Modifier.weight(1f, fill = false)
                        else -> Modifier
                    }, wide = c.flag("grow"))
                }
            }
            "stack" -> Box(m, when (p.str("align")) { "center" -> Alignment.Center; "end" -> Alignment.BottomEnd; else -> Alignment.TopStart }) { Kids(p, host) }
            "grid" -> Column(m.fillMaxWidth(), Arrangement.spacedBy(gap)) {
                val columns = (p.num("columns") ?: 2f).toInt().coerceIn(1, 7)
                p.children.chunked(columns).forEach { row ->
                    Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(gap)) {
                        row.forEach { PartView(it, host, Modifier.weight(1f)) }
                        repeat(columns - row.size) { Spacer(Modifier.weight(1f)) }
                    }
                }
            }
            else -> {
                // Down a column, a button or centred words take its whole width, as nothing says otherwise.
                val stretch = wide && p.str("align").let { it == null || it == "stretch" }
                Column(if (wide) m.fillMaxWidth() else m, Arrangement.spacedBy(gap), across(p.str("align"))) {
                    p.children.forEach { c -> PartView(c, host, if (stretch && (c.type == "button" || (c.type == "text" && c.has("align")))) Modifier.fillMaxWidth() else Modifier, wide = stretch) }
                }
            }
        }
    }
}

@Composable
private fun styleOf(p: Bit): TextStyle {
    val size = p.num("size") ?: 15f
    return Type.body.copy(
        fontSize = size.sp, lineHeight = (size * 1.35f).sp, color = inkColor(p.str("color")) ?: LocalInk.current ?: Ui.ink,
        fontWeight = when (p.str("weight")) { "bold" -> FontWeight(650); "medium" -> FontWeight(550); else -> FontWeight.Normal },
        textAlign = when (p.str("align")) { "center" -> TextAlign.Center; "end" -> TextAlign.End; else -> TextAlign.Start },
        textDecoration = if (p.flag("strike")) TextDecoration.LineThrough else null,
        fontFamily = if (p.flag("mono")) Type.mono.fontFamily else Type.body.fontFamily,
    )
}

@Composable
private fun Words(text: String, p: Bit, modifier: Modifier) =
    Text(text, modifier, style = styleOf(p), maxLines = p.num("lines")?.toInt()?.coerceAtLeast(1) ?: Int.MAX_VALUE, overflow = TextOverflow.Ellipsis)

@Composable
private fun Countdown(p: Bit, modifier: Modifier) {
    val to = remember(p) { p.str("to")?.let { t -> runCatching { OffsetDateTime.parse(t).toInstant() }.recoverCatching { Instant.parse(t) }.getOrNull() } } ?: return
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(to) { while (to.toEpochMilli() > now) { delay(1000 - System.currentTimeMillis() % 1000); now = System.currentTimeMillis() } }
    val left = (to.toEpochMilli() - now + 999) / 1000
    Text(if (left > 0) leftWords(left) else p.str("done") ?: "Now", modifier, style = styleOf(p).copy(fontFeatureSettings = "tnum"))
}

@Composable
private fun Picture(p: Bit, modifier: Modifier) {
    val url = p.str("url")?.takeIf { it.startsWith("https://") } ?: return
    var gone by remember(url) { mutableStateOf(false) }
    if (gone) return
    AsyncImage(
        model = url, contentDescription = null, contentScale = if (p.str("fit") == "contain") ContentScale.Fit else ContentScale.Crop, onError = { gone = true },
        modifier = modifier.then(p.num("width")?.let { Modifier.width(it.dp) } ?: Modifier.fillMaxWidth()).then(p.num("height")?.let { Modifier.height(it.dp) } ?: Modifier.heightIn(max = 260.dp))
            .clip(com.teamofsilicons.beetle.ui.SquircleShape((p.num("radius") ?: 0f).dp)),
    )
}

@Composable
private fun Bar(p: Bit, host: PanelHost, modifier: Modifier) {
    val v = host.custom.part(p)
    val color = fillColor(p.str("color")) ?: host.accent
    Column(modifier.semantics { progressBarRangeInfo = ProgressBarRangeInfo(v, 0f..1f) }, Arrangement.spacedBy(6.dp)) {
        p.str("label")?.let { label ->
            Row(Modifier.fillMaxWidth()) {
                Text(label, style = Type.small.copy(color = LocalInk.current ?: Ui.secondary), modifier = Modifier.weight(1f))
                Text("${Math.round(v * 100)}%", style = Type.small.copy(color = LocalInk.current ?: Ui.secondary, fontFeatureSettings = "tnum"))
            }
        }
        val thick = (p.num("size") ?: 8f).coerceIn(2f, 24f).dp
        Box(Modifier.fillMaxWidth().height(thick).clip(CircleShape).background(Ui.track)) { if (v > 0f) Box(Modifier.fillMaxWidth(v).height(thick).clip(CircleShape).background(color)) }
    }
}

@Composable
private fun Ring(p: Bit, host: PanelHost, modifier: Modifier) {
    val v = host.custom.part(p)
    val size = (p.num("size") ?: 56f).coerceIn(20f, 240f)
    val color = fillColor(p.str("color")) ?: host.accent
    Box(modifier.size(size.dp).semantics { progressBarRangeInfo = ProgressBarRangeInfo(v, 0f..1f) }, contentAlignment = Alignment.Center) {
        val w = maxOf(3f, size / 10f)
        Canvas(Modifier.size(size.dp)) {
            val s = Stroke(w.dp.toPx(), cap = StrokeCap.Round)
            val at = Offset(s.width / 2, s.width / 2)
            val box = Size(this.size.width - s.width, this.size.height - s.width)
            drawArc(Ui.track, 0f, 360f, false, at, box, style = s)
            if (v > 0f) drawArc(color, -90f, 360f * v, false, at, box, style = s)
        }
        Text(p.str("label") ?: "${Math.round(v * 100)}%", style = Type.label.copy(fontSize = (size / 4.4f).coerceIn(9f, 28f).sp, color = LocalInk.current ?: Ui.ink), maxLines = 1)
    }
}

@Composable
private fun Chart(p: Bit, host: PanelHost, modifier: Modifier) {
    val values = host.custom.values(p)
    if (values.isEmpty()) return
    val color = fillColor(p.str("color")) ?: host.accent
    val most = p.num("max")?.takeIf { it > 0 } ?: values.max().takeIf { it > 0 } ?: 1f
    val height = (p.num("height") ?: 80f).dp
    val labels = p.words("labels")
    Column(modifier.fillMaxWidth().semantics { contentDescription = "Chart: ${values.joinToString(", ") { if (it % 1f == 0f) it.toInt().toString() else it.toString() }}" }) {
        if (p.str("kind") == "line") Canvas(Modifier.fillMaxWidth().height(height)) {
            val low = minOf(0f, values.min())
            fun at(i: Int, v: Float) = Offset(if (values.size > 1) size.width * i / (values.size - 1) else size.width / 2, size.height * (0.96f - (v - low) / ((most - low).takeIf { it > 0 } ?: 1f) * 0.92f))
            val path = Path().apply { values.forEachIndexed { i, v -> at(i, v).let { o -> if (i == 0) moveTo(o.x, o.y) else lineTo(o.x, o.y) } } }
            drawPath(path, color, style = Stroke(2.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round))
        } else Row(Modifier.fillMaxWidth().height(height), Arrangement.spacedBy(if (values.size > 20) 2.dp else 6.dp), Alignment.Bottom) {
            values.forEach { v ->
                val h = (v / most).coerceIn(0f, 1f)
                Box(Modifier.weight(1f).height(if (v > 0) maxOf(3.dp, height * h) else 0.dp).clip(com.teamofsilicons.beetle.ui.SquircleShape(4.dp)).background(color))
            }
        }
        if (labels.isNotEmpty()) Row(Modifier.fillMaxWidth().padding(top = 4.dp), Arrangement.spacedBy(if (values.size > 20) 2.dp else 6.dp)) {
            values.indices.forEach { i -> Text(labels.getOrNull(i).orEmpty(), style = Type.tiny, textAlign = TextAlign.Center, maxLines = 1, modifier = Modifier.weight(1f)) }
        }
    }
}

/** A tick box and its words, all of it one thing to press. */
@Composable
private fun TickRow(on: Boolean, text: String, detail: String?, color: Color, modifier: Modifier = Modifier, strike: Boolean = false, change: (Boolean) -> Unit) {
    Row(
        modifier.fillMaxWidth().clip(Shapes.control)
            .toggleable(on, role = Role.Checkbox, onValueChange = change).heightIn(min = 44.dp).padding(vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            Modifier.size(22.dp).clip(Shapes.detail).background(if (on) color else Ui.background).border(1.5.dp, if (on) color else Ui.borderStrong, Shapes.detail),
            contentAlignment = Alignment.Center,
        ) { if (on) PhIcon(Ph.Check, size = 14.dp, tint = inkOn(color)) }
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            val ink = LocalInk.current ?: Ui.ink
            Text(text, style = Type.body.copy(color = if (strike && on) Ui.textMuted else ink, textDecoration = if (strike && on) TextDecoration.LineThrough else null))
            if (!detail.isNullOrBlank()) Text(detail, style = Type.small)
        }
    }
}

@Composable
private fun SwitchRow(p: Bit, host: PanelHost, modifier: Modifier) {
    val on = host.custom.on(p)
    fun change(next: Boolean) = host.custom.put(host.panel, p, JsonPrimitive(next), "value" to next)
    Row(modifier.fillMaxWidth().toggleable(on, role = Role.Switch, onValueChange = ::change).heightIn(min = 48.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f).padding(end = 12.dp)) {
            Text(p.str("text").orEmpty(), style = Type.body.copy(color = LocalInk.current ?: Ui.ink))
            p.str("detail")?.let { Text(it, style = Type.small) }
        }
        val color = fillColor(p.str("color")) ?: host.accent
        Switch(
            checked = on, onCheckedChange = null,
            colors = SwitchDefaults.colors(
                checkedTrackColor = color, checkedThumbColor = Color.White, checkedBorderColor = Color.Transparent,
                uncheckedTrackColor = Ui.track, uncheckedThumbColor = Color.White, uncheckedBorderColor = Color.Transparent,
            ),
        )
    }
}

@Composable
private fun Press(p: Bit, host: PanelHost, modifier: Modifier) {
    var busy by remember { mutableStateOf(false) }
    val label = p.str("label")
    val icon = glyph(p.str("icon"))
    if (label == null && icon == null) return
    val color = fillColor(p.str("color")) ?: host.accent
    val style = p.str("style") ?: "soft"
    val ground = when (style) { "fill" -> color; "plain" -> Color.Transparent; else -> toneOf(p.str("color"))?.tint ?: Ui.muted }
    val ink = when (style) { "fill" -> inkOn(color); else -> inkColor(p.str("color")) ?: LocalInk.current?.takeIf { style == "plain" } ?: Ui.ink }
    Row(
        modifier.heightIn(min = 44.dp).clip(Shapes.control).background(ground).clickable(enabled = !busy, role = Role.Button) {
            val opens = p.str("opens")
            val link = p.str("link")
            val sends = p.str("sends")
            val closes = p.flag("closes")
            when {
                opens != null -> { if (closes) host.close(); host.opens(opens) }
                link != null -> { host.link(link); if (closes) host.close() }
                sends != null -> { host.sends(sends); if (closes) host.close() }
                p.flag("tells") -> { busy = true; host.custom.press("panel" to host.panel, "part" to p.id) { ok -> busy = false; if (ok && closes) host.close() } }
                closes -> host.close()
            }
        }.semantics { if (label == null) contentDescription = p.id }.padding(horizontal = if (label == null) 12.dp else 16.dp, vertical = 9.dp),
        horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically,
    ) {
        if (busy) Dots(ink, 5.dp) else {
            if (icon != null) PhIcon(icon, size = 18.dp, tint = ink)
            if (icon != null && label != null) Spacer(Modifier.width(8.dp))
            if (label != null) Text(label, style = Type.label.copy(color = ink), maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}

@Composable
private fun Pages(p: Bit, host: PanelHost, modifier: Modifier) {
    if (p.children.isEmpty()) return
    val state = rememberPagerState { p.children.size }
    // They turn by themselves every so many minutes, when asked to.
    val every = p.num("every")?.toLong()?.takeIf { it > 0 && p.children.size > 1 }
    if (every != null) LaunchedEffect(every, p.children.size) {
        while (true) { delay(every * 60_000); if (!state.isScrollInProgress) state.animateScrollToPage((state.currentPage + 1) % p.children.size) }
    }
    Column(modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
        HorizontalPager(state, Modifier.fillMaxWidth(), pageSpacing = 12.dp, verticalAlignment = Alignment.Top) { i -> PartView(p.children[i], host, Modifier.fillMaxWidth()) }
        if (p.children.size > 1 && (!p.has("dots") || p.flag("dots"))) Row(Modifier.padding(top = 10.dp), Arrangement.spacedBy(6.dp)) {
            p.children.indices.forEach { i -> Box(Modifier.size(6.dp).clip(CircleShape).background(if (i == state.currentPage) host.accent else Ui.track)) }
        }
    }
}

@Composable
private fun Tabs(p: Bit, host: PanelHost, modifier: Modifier) {
    val labels = p.words("labels")
    // Which one is open is each person's own, and only for now.
    var at by rememberSaveable(host.panel, p.id) { mutableIntStateOf(0) }
    Column(modifier.fillMaxWidth(), Arrangement.spacedBy(10.dp)) {
        Segmented(p.children.indices.map { "tab$it" to labels.getOrElse(it) { "${it + 1}" } }, "tab$at", Modifier.fillMaxWidth(), stretch = true) { at = it.removePrefix("tab").toInt() }
        p.children.getOrNull(at.coerceAtMost(p.children.lastIndex))?.let { child -> key(at) { PartView(child, host, Modifier.fillMaxWidth()) } }
    }
}

@Composable
private fun Select(p: Bit, host: PanelHost, modifier: Modifier) {
    val options = remember(p) { p.list("options").mapNotNull { o -> (o["value"] as? JsonPrimitive)?.content?.let { v -> Triple(v, (o["label"] as? JsonPrimitive)?.content ?: v, (o["icon"] as? JsonPrimitive)?.content) } } }
    val now = host.custom.picked(p)
    var open by remember { mutableStateOf(false) }
    fun choose(v: String) = host.custom.put(host.panel, p, JsonPrimitive(v), "value" to v)
    val label = p.str("label")
    Column(modifier.fillMaxWidth(), Arrangement.spacedBy(6.dp)) {
        if (label != null) Text(label, style = Type.small)
        // A few short choices are all in sight; more are a sheet of their own.
        if (options.size <= 4 && options.sumOf { it.second.length } <= 26) Segmented(options.map { "=${it.first}" to it.second }, "=${now.orEmpty()}", Modifier.fillMaxWidth(), stretch = true) { choose(it.drop(1)) }
        else Row(
            Modifier.fillMaxWidth().clip(Shapes.control).background(Ui.muted).clickable(role = Role.DropdownList) { open = true }.heightIn(min = 44.dp).padding(horizontal = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            val one = options.firstOrNull { it.first == now }
            Text(one?.second ?: "Choose", style = Type.body.copy(color = if (one == null) Ui.faint else Ui.ink), modifier = Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
            PhIcon(Ph.CaretDown, size = 16.dp, tint = Ui.textMuted)
        }
    }
    if (open) Sheet({ open = false }, title = label ?: "Choose") {
        Column(Modifier.heightIn(max = 480.dp).verticalScroll(rememberScrollState())) {
            options.forEach { (v, words, icon) -> SheetItem(if (v == now) Ph.CheckCircle else glyphOr(icon, Ph.Circle), words) { open = false; choose(v) } }
        }
    }
}

@Composable
private fun Input(p: Bit, host: PanelHost, modifier: Modifier) {
    val kept = if (p.key == null) "" else host.custom.words(p, "")
    var text by rememberSaveable(host.panel, p.id) { mutableStateOf(kept) }
    var typing by remember { mutableStateOf(false) }
    var handing by remember { mutableStateOf(false) }
    val focus = LocalFocusManager.current
    // What someone else wrote shows, but never under the words being typed.
    LaunchedEffect(kept) { if (!typing && !handing && p.key != null) text = kept }
    val button = p.str("button")
    fun keep() { if (p.key != null && !handing && text != kept) host.custom.put(host.panel, p, text.takeIf { it.isNotEmpty() }?.let(::JsonPrimitive), "value" to text) }
    fun hand() {
        val v = text.trim()
        if (v.isEmpty() || handing) return
        handing = true
        host.custom.put(host.panel, p, null, "value" to v, "submit" to true) { r -> handing = false; if (r != null) text = "" }
        focus.clearFocus()
    }
    val kind = p.str("kind") ?: "text"
    val lines = (p.num("lines") ?: 1f).toInt().coerceIn(1, 8)
    Column(modifier.fillMaxWidth(), Arrangement.spacedBy(6.dp)) {
        p.str("label")?.let { Text(it, style = Type.small) }
        Row(verticalAlignment = Alignment.Bottom) {
            val box = Modifier.weight(1f).clip(Shapes.control).background(Ui.muted).heightIn(min = 44.dp)
            if (kind == "date" || kind == "time") DatePart(text, kind, p.str("placeholder"), box) { text = it; keep() }
            else Box(box.padding(horizontal = 12.dp, vertical = 11.dp), contentAlignment = Alignment.CenterStart) {
                if (text.isEmpty()) Text(p.str("placeholder").orEmpty(), style = Type.body.copy(color = Ui.faint))
                BasicTextField(
                    value = text, onValueChange = { text = it.take(2000) }, textStyle = Type.body, cursorBrush = SolidColor(host.accent), singleLine = lines == 1, minLines = lines, maxLines = if (lines == 1) 1 else maxOf(lines, 8),
                    keyboardOptions = KeyboardOptions(
                        keyboardType = if (kind == "number") KeyboardType.Decimal else KeyboardType.Text, capitalization = KeyboardCapitalization.Sentences,
                        imeAction = if (lines > 1) ImeAction.Default else if (button != null) ImeAction.Send else ImeAction.Done,
                    ),
                    keyboardActions = KeyboardActions(onSend = { hand() }, onDone = { keep(); focus.clearFocus() }),
                    modifier = Modifier.fillMaxWidth().onFocusChanged { f -> if (typing && !f.isFocused) keep(); typing = f.isFocused }.semantics { contentDescription = p.str("label") ?: p.str("placeholder") ?: p.id },
                )
            }
            if (button != null) {
                Spacer(Modifier.width(8.dp))
                com.teamofsilicons.beetle.ui.Button(button, ::hand, look = com.teamofsilicons.beetle.ui.Look.Secondary, enabled = text.isNotBlank(), busy = handing, modifier = Modifier.widthIn(max = 160.dp))
            }
        }
    }
}

/** A day (`2026-12-25`) or a time (`18:30`), picked with Android's own dialog. */
@Composable
private fun DatePart(value: String, kind: String, placeholder: String?, modifier: Modifier, onPick: (String) -> Unit) {
    val context = LocalContext.current
    val day = kind == "date"
    val shown = remember(value) {
        runCatching { if (day) LocalDate.parse(value).format(DateTimeFormatter.ofLocalizedDate(FormatStyle.MEDIUM)) else LocalTime.parse(value).format(DateTimeFormatter.ofLocalizedTime(FormatStyle.SHORT)) }.getOrDefault(value)
    }
    Row(modifier.clickable(role = Role.Button) {
        if (day) {
            val at = runCatching { LocalDate.parse(value) }.getOrDefault(LocalDate.now())
            DatePickerDialog(context, { _, y, m, d -> onPick("%04d-%02d-%02d".format(java.util.Locale.ROOT, y, m + 1, d)) }, at.year, at.monthValue - 1, at.dayOfMonth).show()
        } else {
            val at = runCatching { LocalTime.parse(value) }.getOrDefault(LocalTime.now())
            TimePickerDialog(context, { _, h, m -> onPick("%02d:%02d".format(java.util.Locale.ROOT, h, m)) }, at.hour, at.minute, DateFormat.is24HourFormat(context)).show()
        }
    }.padding(horizontal = 12.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(shown.ifEmpty { placeholder ?: if (day) "Choose a day" else "Choose a time" }, style = Type.body.copy(color = if (value.isEmpty()) Ui.faint else Ui.ink), modifier = Modifier.weight(1f))
        PhIcon(if (day) Ph.CalendarBlank else Ph.Clock, size = 18.dp, tint = Ui.textMuted)
    }
}

/** A list people share: rows to tick, add to and swipe away. In a group, each with who added it. */
@Composable
private fun ListPart(p: Bit, host: PanelHost, modifier: Modifier) {
    val rows = host.custom.rows(p)
    val check = p.flag("check")
    val color = fillColor(p.str("color")) ?: host.accent
    fun put(next: List<Listed>, vararg body: Pair<String, Any?>, done: (Boolean) -> Unit = {}) =
        host.custom.put(host.panel, p, JsonArray(next.map { it.wire(check) }), *body) { done(it != null) }
    fun remove(r: Listed) = put(host.custom.rows(p).filter { it.id != r.id }, "do" to "remove", "item" to r.id)
    Column(modifier.fillMaxWidth()) {
        if (rows.isEmpty()) p.str("empty")?.let { Text(it, style = Type.small, modifier = Modifier.padding(vertical = 10.dp)) }
        rows.forEach { r ->
            key(r.id) {
                val detail = listOf(r.detail, r.by?.takeIf { host.custom.now.group }?.let(host.nameOf).orEmpty()).filter { it.isNotBlank() }.joinToString(" · ")
                val line: @Composable () -> Unit = {
                    if (check) TickRow(r.checked, r.text, detail, color, Modifier.background(Ui.background), strike = true) { on ->
                        put(host.custom.rows(p).map { if (it.id == r.id) it.copy(checked = on) else it }, "do" to "check", "item" to r.id, "value" to on)
                    } else Column(Modifier.fillMaxWidth().background(Ui.background).heightIn(min = 44.dp).padding(vertical = 8.dp), Arrangement.Center) {
                        Text(r.text, style = Type.body)
                        if (detail.isNotBlank()) Text(detail, style = Type.small)
                    }
                }
                if (!p.flag("remove")) line() else {
                    val state = rememberSwipeToDismissBoxState()
                    LaunchedEffect(state.currentValue) { if (state.currentValue == SwipeToDismissBoxValue.EndToStart) { remove(r); state.snapTo(SwipeToDismissBoxValue.Settled) } }
                    SwipeToDismissBox(
                        state, enableDismissFromStartToEnd = false,
                        modifier = Modifier.semantics { customActions = listOf(CustomAccessibilityAction("Remove") { remove(r); true }) },
                        backgroundContent = { Row(Modifier.fillMaxWidth().padding(end = 4.dp).height(44.dp), Arrangement.End, Alignment.CenterVertically) { PhIcon(Ph.Trash, size = 20.dp, tint = Ui.danger) } },
                    ) { line() }
                }
                Box(Modifier.fillMaxWidth().height(1.dp).background(Ui.borderSubtle))
            }
        }
        p.str("add")?.let { words ->
            var text by rememberSaveable(host.panel, p.id) { mutableStateOf("") }
            fun add() {
                val v = text.replace(Regex("\\s+"), " ").trim().take(300)
                if (v.isEmpty()) return
                text = ""
                val r = Listed(UUID.randomUUID().toString().replace("-", "").take(20), v, by = host.me)
                put(host.custom.rows(p) + r, "do" to "add", "item" to r.id, "text" to v) { ok -> if (!ok && text.isEmpty()) text = v }
            }
            Row(Modifier.fillMaxWidth().heightIn(min = 48.dp), verticalAlignment = Alignment.CenterVertically) {
                PhIcon(Ph.Plus, size = 20.dp, tint = Ui.textMuted)
                Spacer(Modifier.width(12.dp))
                Box(Modifier.weight(1f)) {
                    if (text.isEmpty()) Text(words, style = Type.body.copy(color = Ui.faint))
                    BasicTextField(
                        value = text, onValueChange = { text = it.take(300) }, textStyle = Type.body, cursorBrush = SolidColor(host.accent), singleLine = true,
                        keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = ImeAction.Done), keyboardActions = KeyboardActions(onDone = { add() }),
                        modifier = Modifier.fillMaxWidth().semantics { contentDescription = words },
                    )
                }
                if (text.isNotBlank()) com.teamofsilicons.beetle.ui.IconButton(Ph.ArrowUp, { add() }, tint = inkOn(color), background = color, size = 34.dp, label = "Add")
            }
        }
    }
}
