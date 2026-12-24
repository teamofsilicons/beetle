package com.teamofsilicons.beetle.widget

import android.content.Intent
import android.net.Uri
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.GlanceModifier
import androidx.glance.Image
import androidx.glance.ImageProvider
import androidx.glance.action.Action
import androidx.glance.action.actionParametersOf
import androidx.glance.action.clickable
import androidx.glance.appwidget.AndroidRemoteViews
import androidx.glance.appwidget.action.actionRunCallback
import androidx.glance.appwidget.action.actionStartActivity
import androidx.glance.appwidget.cornerRadius
import androidx.glance.background
import androidx.glance.layout.Alignment
import androidx.glance.layout.Box
import androidx.glance.layout.Column
import androidx.glance.layout.ContentScale
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxHeight
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.height
import androidx.glance.layout.padding
import androidx.glance.layout.size
import androidx.glance.layout.width
import androidx.glance.text.FontFamily
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextAlign
import androidx.glance.text.TextDecoration
import androidx.glance.text.TextStyle
import com.teamofsilicons.beetle.ui.Ph
import com.teamofsilicons.beetle.ui.PhFill

// A widget's own design, drawn: each part of the tree (Design.kt) as Glance lays it out. A widget
// can hold only what Android's home screen can draw, so shapes that have no view of their own
// (rings, charts, bars, icons) are pictures, and a row or column never holds more than ten things
// (more are grouped). What doesn't fit is cut off, never spilled.

/** The way the children of the box a part is in run. */
private enum class Way { Root, Down, Across, Over }

/** One thing in a row or a column: a part, the room between two, or what pushes them apart. */
private class Slot(val grows: Boolean, val draw: @Composable (GlanceModifier) -> Unit)

private const val MOST = 10

@Composable
internal fun DesignBody(d: Draw, root: Part, base: GlanceModifier, open: Action, width: Dp) {
    val pad = SiliconLayout.PAD
    Box(base.padding(pad.dp).clickable(open)) {
        Node(d, root, Way.Root, GlanceModifier, width.value - pad * 2, stretch = false)
    }
}

@Composable
private fun Down(slots: List<Slot>, mod: GlanceModifier, across: Alignment.Horizontal) {
    Column(mod, horizontalAlignment = across) {
        if (slots.size <= MOST) slots.forEach { it.draw(if (it.grows) GlanceModifier.defaultWeight() else GlanceModifier) }
        else slots.chunked(MOST).take(MOST).forEach { some ->
            Column((if (some.any { it.grows }) GlanceModifier.defaultWeight() else GlanceModifier).fillMaxWidth(), horizontalAlignment = across) {
                some.forEach { it.draw(if (it.grows) GlanceModifier.defaultWeight() else GlanceModifier) }
            }
        }
    }
}

@Composable
private fun Across(slots: List<Slot>, mod: GlanceModifier, down: Alignment.Vertical) {
    Row(mod, verticalAlignment = down) {
        if (slots.size <= MOST) slots.forEach { it.draw(if (it.grows) GlanceModifier.defaultWeight() else GlanceModifier) }
        else slots.chunked(MOST).take(MOST).forEach { some ->
            Row(if (some.any { it.grows }) GlanceModifier.defaultWeight() else GlanceModifier, verticalAlignment = down) {
                some.forEach { it.draw(if (it.grows) GlanceModifier.defaultWeight() else GlanceModifier) }
            }
        }
    }
}

private fun weightOf(w: String): FontWeight = when (w) { "bold" -> FontWeight.Bold; "medium" -> FontWeight.Medium; else -> FontWeight.Normal }
// Always said, even when it is the start: the home screen keeps a view's old alignment when a redraw
// says nothing of it (a carousel's next page would inherit the last one's).
private fun alignOf(a: String?): TextAlign = when (a) { "center" -> TextAlign.Center; "end" -> TextAlign.End; else -> TextAlign.Start }

/** A tap on a button, or on a box that is tapped: its silicon hears of it under [id]. */
private fun tap(d: Draw, id: String): Action = actionRunCallback<WidgetTap>(actionParametersOf(KeyParam to d.w.key, PartParam to id))

private fun turn(d: Draw, p: Part.Pages, by: Int): Action =
    actionRunCallback<WidgetPage>(actionParametersOf(SpotParam to d.spot, PartParam to p.id, ByParam to by, EveryParam to (p.every ?: 0)))

/**
 * Draws [p]. [m] is what the row or column it is in gives it (its share of the room that is left,
 * when it grows); [room] is about how wide it may get, in dp, for the pictures that are drawn to
 * size; [stretch]: the box it is in wants its children as wide (or tall) as itself.
 */
@Composable
private fun Node(d: Draw, p: Part, way: Way, m: GlanceModifier, room: Float, stretch: Boolean) {
    when (p) {
        is Part.Box -> BoxNode(d, p, way, m, room, stretch)
        is Part.Grid -> GridNode(d, p, way, m, room)
        is Part.Pages -> PagesNode(d, p, way, m, room)
        is Part.Words -> {
            val wide = way != Way.Across && (p.align == "center" || p.align == "end" || stretch)
            Text(
                p.text, modifier = if (wide) m.fillMaxWidth() else m, maxLines = p.lines ?: Int.MAX_VALUE,
                style = TextStyle(
                    color = c(d.words(p.color)), fontSize = p.size.sp, fontWeight = weightOf(p.weight), textAlign = alignOf(p.align),
                    textDecoration = if (p.strike) TextDecoration.LineThrough else null, fontFamily = if (p.mono) FontFamily.Monospace else null,
                ),
            )
        }
        is Part.Clock -> {
            val color = d.words(p.color)
            val style = TextStyle(color = c(color), fontSize = p.size.sp, fontWeight = weightOf(p.weight), textAlign = alignOf(p.align))
            val wide = way != Way.Across && (p.align == "center" || p.align == "end")
            when (val left = Countdown.of(p.to, d.now)) {
                is Countdown.Words -> Text(left.text, modifier = if (wide) m.fillMaxWidth() else m, style = style, maxLines = 1)
                // Android's own clock ticks it: as wide as its words, since Glance sizes its frame wrongly otherwise.
                is Countdown.Ticking -> AndroidRemoteViews(
                    ticking(d.context, left.target, p.size, color, p.weight == "bold"),
                    modifier = m.width(clockWidth(d.context, left.target, p.size)),
                )
                Countdown.Done -> Text(p.done ?: "Now", modifier = if (wide) m.fillMaxWidth() else m, style = style, maxLines = 1)
            }
        }
        is Part.Glyph -> d.glyph(p.icon, d.fill(p.color, d.ink))?.let { Image(ImageProvider(it), contentDescription = null, modifier = m.size(p.size.dp)) }
        is Part.Picture -> PictureNode(d, p, way, m, stretch)
        is Part.Meter -> {
            val color = d.fill(p.color, d.tone.fill)
            if (p.ring) {
                val size = p.size ?: 48f
                val art = ImageProvider(d.ring(p.value, size, color, p.label))
                if (p.grow) Box(m, contentAlignment = Alignment.Center) { Image(art, contentDescription = p.label, modifier = GlanceModifier.size(size.dp)) }
                else Image(art, contentDescription = p.label, modifier = m.size(size.dp))
            } else {
                val thick = (p.size ?: 6f).coerceIn(2f, 32f)
                val wide = if (way == Way.Across && !p.grow) 80f else room
                val mod = if (way == Way.Across) (if (p.grow) m else m.width(wide.dp)) else m.fillMaxWidth()
                Image(ImageProvider(d.bar(p.value, wide, thick, color)), contentDescription = null, contentScale = ContentScale.FillBounds, modifier = mod.height(thick.dp))
            }
        }
        is Part.Chart -> {
            val high = p.height ?: 56f
            val wide = if (way == Way.Across && !p.grow) 120f else room
            val art = ImageProvider(d.chart(p, wide, high, d.fill(p.color, d.tone.fill)))
            val mod = when {
                way == Way.Across -> (if (p.grow) m else m.width(wide.dp)).height(high.dp)
                way == Way.Root && p.height == null -> m.fillMaxSize()
                // Growing down a column it takes the room that is left; its height is only where it starts.
                p.grow && p.height == null -> m.fillMaxWidth()
                else -> m.fillMaxWidth().height(high.dp)
            }
            Image(art, contentDescription = null, contentScale = ContentScale.FillBounds, modifier = mod)
        }
        is Part.Tick -> {
            val on = if (p.checked) d.sign(PhFill.CheckSquare, d.fill(null, d.tone.fill), fill = true) else d.sign(Ph.Square, d.faint)
            Row(
                (if (way == Way.Across) m else m.fillMaxWidth()).height(SiliconLayout.ROW.dp)
                    .clickable(actionRunCallback<WidgetTick>(actionParametersOf(KeyParam to d.w.key, PartParam to p.id, CheckedParam to !p.checked))),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Image(ImageProvider(on), contentDescription = if (p.checked) "Done" else "Not done", modifier = GlanceModifier.size(16.dp))
                Spacer(GlanceModifier.width(8.dp))
                Text(
                    p.text, maxLines = 1, modifier = if (way == Way.Across) GlanceModifier else GlanceModifier.defaultWeight(),
                    style = TextStyle(color = c(if (p.checked) d.faint else d.words(p.color)), fontSize = 13.sp, textDecoration = if (p.checked) TextDecoration.LineThrough else null),
                )
                if (!p.detail.isNullOrBlank()) {
                    Spacer(GlanceModifier.width(6.dp))
                    Text(p.detail, style = TextStyle(color = c(d.muted), fontSize = 12.sp), maxLines = 1)
                }
            }
        }
        is Part.Press -> {
            val sent = "${d.w.key}/${p.id}" in d.tapped
            val (ground, ink) = d.button(p.color, p.style)
            val glyph = if (sent) d.sign(Ph.Check, ink) else d.glyph(p.icon, ink)
            val label = if (sent && p.label != null) "Sent" else p.label
            var mod = when {
                way != Way.Across && (stretch || p.grow) -> m.fillMaxWidth()
                label == null && !p.grow -> m.width(34.dp)
                else -> m
            }.height(32.dp).cornerRadius(8.dp)
            if (ground != null) mod = mod.background(c(ground))
            Row(mod.clickable(tap(d, p.id)).padding(horizontal = if (label == null) 0.dp else 10.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalAlignment = Alignment.CenterVertically) {
                if (glyph != null) Image(ImageProvider(glyph), contentDescription = if (label == null) p.icon else null, modifier = GlanceModifier.size(if (label == null) 16.dp else 14.dp))
                if (glyph != null && label != null) Spacer(GlanceModifier.width(5.dp))
                if (label != null) Text(label, style = TextStyle(color = c(ink), fontSize = 12.sp, fontWeight = FontWeight.Medium), maxLines = 1)
            }
        }
        is Part.Gap -> when {
            p.size == null -> Spacer(m)
            way == Way.Across -> Spacer(GlanceModifier.width(p.size.dp))
            else -> Spacer(GlanceModifier.height(p.size.dp))
        }
        is Part.Line -> {
            val color = c(p.color?.let { d.fill(it) } ?: d.line)
            if (way == Way.Across) Box(GlanceModifier.width(1.dp).fillMaxHeight().background(color)) {}
            else Box(GlanceModifier.fillMaxWidth().height(1.dp).background(color)) {}
        }
    }
}

/** A box's own size and look: how it sits in what holds it, its ground, corners, what a tap does, and its padding. */
private fun boxed(d: Draw, p: Part.Box, way: Way, m: GlanceModifier, stretch: Boolean): GlanceModifier {
    var mod = m
    mod = when {
        p.width != null -> mod.width(p.width.dp)
        way == Way.Root || way == Way.Down || (way == Way.Over && p.grow) -> mod.fillMaxWidth()
        else -> mod
    }
    mod = when {
        p.height != null -> mod.height(p.height.dp)
        way == Way.Root || (way == Way.Across && stretch) || (way == Way.Over && p.grow) -> mod.fillMaxHeight()
        else -> mod
    }
    if (p.bg != null) mod = mod.background(c(if (p.bg == "muted") d.track else d.fill(p.bg)))
    if (p.radius > 0f) mod = mod.cornerRadius(p.radius.dp)
    val action = when {
        p.tap != null -> tap(d, p.tap)
        p.link != null -> actionStartActivity(Intent(Intent.ACTION_VIEW, Uri.parse(p.link)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        else -> null
    }
    if (action != null) mod = mod.clickable(action)
    if (p.pad > 0f) mod = mod.padding(p.pad.dp)
    return mod
}

@Composable
private fun BoxNode(d: Draw, p: Part.Box, way: Way, m: GlanceModifier, room: Float, stretch: Boolean) {
    val mod = boxed(d, p, way, m, stretch)
    val inner = ((p.width ?: room) - p.pad * 2).coerceAtLeast(8f)
    val wants = p.align == "stretch"
    when (p.kind) {
        "stack" -> Box(
            mod,
            contentAlignment = when (p.align) { "center" -> Alignment.Center; "end" -> Alignment.BottomEnd; else -> Alignment.TopStart },
        ) { p.children.take(MOST).forEach { Node(d, it, Way.Over, GlanceModifier, inner, wants) } }
        "row" -> {
            // About how wide each child may get: what is left after the ones that say, shared out.
            val fixed = p.children.sumOf { ((it as? Part.Box)?.width ?: 0f).toDouble() }.toFloat()
            val open = p.children.count { (it as? Part.Box)?.width == null }.coerceAtLeast(1)
            val each = ((inner - fixed - p.gap * (p.children.size - 1)) / open).coerceAtLeast(8f)
            val slots = between(p) { kid -> Slot(kid.grow) { w -> Node(d, kid, Way.Across, w, (kid as? Part.Box)?.width ?: each, wants) } }
            Across(slots, mod, when (p.align) { "center" -> Alignment.CenterVertically; "end" -> Alignment.Bottom; else -> Alignment.Top })
        }
        else -> {
            val slots = between(p) { kid -> Slot(kid.grow) { w -> Node(d, kid, Way.Down, w, inner, wants) } }
            Down(slots, mod, when (p.align) { "center" -> Alignment.CenterHorizontally; "end" -> Alignment.End; else -> Alignment.Start })
        }
    }
}

/** A box's children as slots, with the room between them: its gap, and what pushes them apart when it spreads them. */
private fun between(p: Part.Box, slot: (Part) -> Slot): List<Slot> = buildList {
    val across = p.kind == "row"
    p.children.forEachIndexed { i, kid ->
        if (i > 0) {
            if (p.spread) add(Slot(true) { w -> Spacer(w) })
            if (p.gap > 0f) add(Slot(false) { Spacer(if (across) GlanceModifier.width(p.gap.dp) else GlanceModifier.height(p.gap.dp)) })
        }
        add(slot(kid))
    }
}

@Composable
private fun GridNode(d: Draw, p: Part.Grid, way: Way, m: GlanceModifier, room: Float) {
    val cell = ((room - p.gap * (p.columns - 1)) / p.columns).coerceAtLeast(8f)
    val rows = p.children.chunked(p.columns)
    val slots = buildList {
        rows.forEachIndexed { i, row ->
            if (i > 0 && p.gap > 0f) add(Slot(false) { Spacer(GlanceModifier.height(p.gap.dp)) })
            add(Slot(false) {
                // Each cell is as wide as the others; the gap is shared between neighbours as padding,
                // which keeps a row of eight under what a row may hold.
                Row(GlanceModifier.fillMaxWidth()) {
                    repeat(p.columns) { k ->
                        val kid = row.getOrNull(k)
                        val pad = GlanceModifier.defaultWeight().padding(start = if (k > 0) (p.gap / 2).dp else 0.dp, end = if (k < p.columns - 1) (p.gap / 2).dp else 0.dp)
                        Box(pad) { if (kid != null) Node(d, kid, Way.Down, GlanceModifier, cell, stretch = true) }
                    }
                }
            })
        }
    }
    Down(slots, if (way == Way.Across) m else m.fillMaxWidth(), Alignment.Start)
}

/** A carousel: the page it is on, and under it the dots, with a way back and on at their ends. */
@Composable
private fun PagesNode(d: Draw, p: Part.Pages, way: Way, m: GlanceModifier, room: Float) {
    val at = SiliconWidgets.pageOf(d.context, d.spot, p.id, p.children.size, p.every, d.now.toEpochMilli())
    val page = p.children[at]
    val mod = if (way == Way.Across) m else m.fillMaxWidth()
    if (p.dots) {
        Column(mod) {
            Box(GlanceModifier.defaultWeight().fillMaxWidth()) { Node(d, page, Way.Root, GlanceModifier, room, stretch = false) }
            Row(GlanceModifier.fillMaxWidth().height(20.dp), verticalAlignment = Alignment.CenterVertically) {
                Box(GlanceModifier.width(34.dp).fillMaxHeight().clickable(turn(d, p, -1)), contentAlignment = Alignment.CenterStart) {
                    Image(ImageProvider(d.sign(Ph.CaretLeft, d.faint)), contentDescription = "Back", modifier = GlanceModifier.size(11.dp))
                }
                Row(GlanceModifier.defaultWeight().fillMaxHeight().clickable(turn(d, p, 1)), horizontalAlignment = Alignment.CenterHorizontally, verticalAlignment = Alignment.CenterVertically) {
                    // Eight pages at most: with the room between them they are one row's worth.
                    p.children.indices.forEach { i ->
                        Box(GlanceModifier.padding(horizontal = 2.dp)) {
                            Box(GlanceModifier.size(5.dp).cornerRadius(3.dp).background(c(if (i == at) d.ink else dotOff(d.dark)))) {}
                        }
                    }
                }
                Box(GlanceModifier.width(34.dp).fillMaxHeight().clickable(turn(d, p, 1)), contentAlignment = Alignment.CenterEnd) {
                    Image(ImageProvider(d.sign(Ph.CaretRight, d.faint)), contentDescription = "Next", modifier = GlanceModifier.size(11.dp))
                }
            }
        }
    } else {
        // No dots: a tap at either edge turns it.
        Box(mod) {
            Node(d, page, Way.Root, GlanceModifier, room, stretch = false)
            Row(GlanceModifier.fillMaxSize()) {
                Box(GlanceModifier.width(22.dp).fillMaxHeight().clickable(turn(d, p, -1))) {}
                Spacer(GlanceModifier.defaultWeight())
                Box(GlanceModifier.width(22.dp).fillMaxHeight().clickable(turn(d, p, 1))) {}
            }
        }
    }
}

/** A dot that isn't the page shown: the track's grey, but seen (the track itself is nearly the ground's colour). */
private fun dotOff(dark: Boolean): Color = if (dark) Color(0x52FFFFFF) else Color(0xFFD6D6D6)

@Composable
private fun PictureNode(d: Draw, p: Part.Picture, way: Way, m: GlanceModifier, stretch: Boolean) {
    val art = WidgetImages.get(d.context, p.url)
    var mod = m
    mod = when {
        p.width != null -> mod.width(p.width.dp)
        way != Way.Across -> mod.fillMaxWidth()
        p.grow -> mod
        // Beside other things, with no width said: as wide as its height makes it.
        else -> mod.width(((p.height ?: 64f) * (art?.let { it.width.toFloat() / it.height.coerceAtLeast(1) } ?: 1f)).coerceIn(8f, 400f).dp)
    }
    mod = when {
        p.height != null -> mod.height(p.height.dp)
        way == Way.Across -> if (stretch) mod.fillMaxHeight() else mod.height(64.dp)
        way == Way.Root || way == Way.Over -> mod.fillMaxHeight()
        p.grow -> mod
        else -> mod.height(96.dp)
    }
    if (p.radius > 0f) mod = mod.cornerRadius(p.radius.dp)
    // Until it has come (or if it never does): the room it will take, quietly.
    if (art == null) Box(mod.background(c(d.track))) {}
    else Image(ImageProvider(art), contentDescription = null, contentScale = if (p.cover) ContentScale.Crop else ContentScale.Fit, modifier = mod)
}
