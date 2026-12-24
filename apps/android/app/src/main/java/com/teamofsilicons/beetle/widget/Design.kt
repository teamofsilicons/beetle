package com.teamofsilicons.beetle.widget

import com.teamofsilicons.beetle.data.SiliconWidget
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import java.time.Instant

/**
 * A widget's own design: the tree of parts a silicon arranged (server/widgets.js checks and tidies
 * it; the phone only draws). Nothing here draws: it reads the tree, forgivingly (a part this app
 * doesn't know, or one missing what it needs, is left out, and the rest still shows), and works out
 * what can be tried without a phone: which size a spot is, which page a carousel is on, a tick.
 */
sealed interface Part {
    /** Takes the room that is left in the row or column it is in. */
    val grow: Boolean get() = false

    /** `col`, `row` or `stack`: children down, across, or on top of each other. */
    data class Box(
        val kind: String,
        val children: List<Part>,
        val gap: Float = 0f,
        val pad: Float = 0f,
        val bg: String? = null,
        val radius: Float = 0f,
        override val grow: Boolean = false,
        val width: Float? = null,
        val height: Float? = null,
        /** start, center, end or stretch, across the way the children run. */
        val align: String? = null,
        /** The children pushed apart. */
        val spread: Boolean = false,
        /** A tap on the box tells the silicon, under this id. */
        val tap: String? = null,
        val link: String? = null,
    ) : Part

    data class Grid(val columns: Int, val children: List<Part>, val gap: Float = 0f) : Part

    /** A carousel: one child shows at a time. [every]: minutes after which it moves on by itself. */
    /** [dots]: Beetle says `dots: true` for a carousel that shows them, and leaves the word out for one that hides them. */
    data class Pages(val id: String, val children: List<Part>, val dots: Boolean = true, val every: Int? = null) : Part {
        // A carousel takes the room between what is above and below it.
        override val grow: Boolean get() = true
    }

    data class Words(
        val text: String,
        val size: Int = 15,
        val weight: String = "regular",
        val color: String? = null,
        val lines: Int? = null,
        val align: String? = null,
        val strike: Boolean = false,
        val mono: Boolean = false,
    ) : Part

    data class Clock(val to: Instant, val size: Int = 15, val weight: String = "regular", val color: String? = null, val align: String? = null, val done: String? = null) : Part

    data class Glyph(val icon: String, val size: Float = 20f, val color: String? = null) : Part

    data class Picture(val url: String, val width: Float? = null, val height: Float? = null, val radius: Float = 0f, val cover: Boolean = true, override val grow: Boolean = false) : Part

    /** A bar, or a ring with [label] inside. [size]: the bar's thickness, or the ring's width. */
    data class Meter(val value: Float, val ring: Boolean = false, val color: String? = null, val size: Float? = null, val label: String? = null, override val grow: Boolean = false) : Part

    data class Chart(val bars: Boolean, val values: List<Float>, val color: String? = null, val height: Float? = null, val labels: List<String> = emptyList(), val max: Float? = null, override val grow: Boolean = false) : Part

    /** A tick box: a tick tells the silicon. */
    data class Tick(val id: String, val text: String, val detail: String? = null, val checked: Boolean = false, val color: String? = null) : Part

    /** A button: a tap tells the silicon. [style]: fill, soft or plain. */
    data class Press(val id: String, val label: String? = null, val icon: String? = null, val color: String? = null, val style: String = "soft", override val grow: Boolean = false) : Part

    /** Room: [size] of it, or all that is left. */
    data class Gap(val size: Float? = null) : Part {
        override val grow: Boolean get() = size == null
    }

    data class Line(val color: String? = null) : Part
}

object Design {
    const val MAX_DEPTH = 10
    private val SIZES = listOf("small", "medium", "large")

    // ---------- sizes ----------

    /**
     * How big a Beetle widget on the home screen is, as Beetle names sizes: small is about 150 dp
     * square, medium twice as wide, large twice as tall as that, xlarge a tablet's.
     */
    fun sizeOf(widthDp: Float, heightDp: Float): String = when {
        widthDp < 230f -> "small"
        heightDp < 230f -> "medium"
        widthDp >= 500f && heightDp >= 300f -> "xlarge"
        else -> "large"
    }

    /** The design [w] has for a spot of [size]: that size's own, else the one for every size; null with neither. */
    fun pick(w: SiliconWidget, size: String): JsonElement? {
        val own = w.layouts[if (size == "xlarge") "large" else size]
        return (own ?: w.layout)?.takeIf { it is JsonObject }
    }

    /** Whether [w] is drawn from a design of its own at all. */
    fun designed(w: SiliconWidget): Boolean = w.layout is JsonObject || SIZES.any { w.layouts[it] is JsonObject }

    // ---------- pages ----------

    /**
     * Where a carousel stands: the page it is on ([at]: any number, it goes round), and for one that
     * moves on by itself the stretch of time it was last drawn in ([step]: which [every]-minutes-long
     * stretch since 1970).
     */
    data class Turned(val at: Int = 0, val step: Long? = null)

    private fun stepOf(every: Int?, nowMs: Long): Long? = if (every != null && every > 0) nowMs / (every * 60_000L) else null

    /** The carousel as it is drawn now: moved on by as many pages as stretches of [every] minutes have passed since it was last drawn. */
    fun settled(t: Turned, every: Int?, nowMs: Long): Turned {
        val step = stepOf(every, nowMs) ?: return Turned(t.at)
        return Turned(if (t.step == null) t.at else t.at + (step - t.step).toInt(), step)
    }

    /**
     * Turned by hand, [by] pages from the one it shows. What it shows is what was last drawn: a move
     * of its own that is due but not drawn yet is not added on top (the tap would skip a page).
     */
    fun turned(t: Turned, by: Int, every: Int?, nowMs: Long): Turned = Turned(t.at + by, stepOf(every, nowMs))

    /** The page of [count] a carousel standing at [at] shows. */
    fun page(count: Int, at: Int): Int = if (count <= 0) 0 else Math.floorMod(at, count)

    /** When a carousel that moves by itself [every] minutes next does. */
    fun nextPage(every: Int, nowMs: Long): Long = (nowMs / (every * 60_000L) + 1) * every * 60_000L

    /** When anything in [part] next changes by itself: a carousel moving on, a countdown's words. Null when nothing does. */
    fun nextChange(part: Part?, now: Instant): Instant? = walk(part).mapNotNull { p ->
        when (p) {
            is Part.Pages -> p.every?.takeIf { it > 0 }?.let { Instant.ofEpochMilli(nextPage(it, now.toEpochMilli())) }
            is Part.Clock -> Countdown.nextChange(p.to, now)
            else -> null
        }
    }.minOrNull()

    /** Every part of a design, each once. */
    fun walk(part: Part?): Sequence<Part> = sequence {
        if (part == null) return@sequence
        yield(part)
        val kids = when (part) {
            is Part.Box -> part.children
            is Part.Grid -> part.children
            is Part.Pages -> part.children
            else -> emptyList()
        }
        for (k in kids) yieldAll(walk(k))
    }

    /** The pictures a design shows, by their addresses. */
    fun pictures(part: Part?): List<String> = walk(part).filterIsInstance<Part.Picture>().map { it.url }.distinct().toList()

    // ---------- ticks ----------

    /** [tree] with its tick box [id] ticked or not: what the widget shows at once, before Beetle has heard. */
    fun tick(tree: JsonElement, id: String, checked: Boolean): JsonElement {
        if (tree !is JsonObject) return tree
        var out: Map<String, JsonElement> = tree
        if (str(tree, "type") == "check" && str(tree, "id") == id) out = out + ("checked" to JsonPrimitive(checked))
        val kids = tree["children"] as? JsonArray
        if (kids != null) {
            val next = kids.map { tick(it, id, checked) }
            if (next != kids.toList()) out = out + ("children" to JsonArray(next))
        }
        return if (out === tree) tree else JsonObject(out)
    }

    /** [w] with its own tick box [id] ticked or not, in each size's design. */
    fun ticked(w: SiliconWidget, id: String, checked: Boolean): SiliconWidget = w.copy(
        layout = w.layout?.let { tick(it, id, checked) },
        layouts = w.layouts.mapValues { tick(it.value, id, checked) },
    )

    // ---------- reading the tree ----------

    private fun prim(o: JsonObject, k: String): JsonPrimitive? = o[k] as? JsonPrimitive
    private fun str(o: JsonObject, k: String): String? = prim(o, k)?.takeIf { it.isString }?.contentOrNull?.takeIf { it.isNotBlank() }
    private fun num(o: JsonObject, k: String): Float? = prim(o, k)?.doubleOrNull?.takeIf { it.isFinite() }?.toFloat()
    private fun flag(o: JsonObject, k: String): Boolean = prim(o, k)?.booleanOrNull == true

    private fun kids(o: JsonObject, depth: Int): List<Part> = (o["children"] as? JsonArray).orEmpty().mapNotNull { parse(it, depth + 1) }

    /** The part [raw] describes, with everything in it; null when it is nothing this app can draw. */
    fun parse(raw: JsonElement?, depth: Int = 1): Part? {
        // Plain words are a text (the server makes them one, but nothing is lost by taking them).
        if (raw is JsonPrimitive && raw.isString && raw.content.isNotBlank()) return Part.Words(raw.content)
        val o = raw as? JsonObject ?: return null
        if (depth > MAX_DEPTH) return null
        return runCatching {
            when (val type = str(o, "type")) {
                "col", "row", "stack" -> Part.Box(
                    kind = type, children = kids(o, depth),
                    gap = (num(o, "gap") ?: 0f).coerceIn(0f, 32f), pad = (num(o, "pad") ?: 0f).coerceIn(0f, 32f),
                    bg = str(o, "bg"), radius = (num(o, "radius") ?: 0f).coerceIn(0f, 32f), grow = flag(o, "grow"),
                    width = num(o, "width")?.coerceIn(8f, 400f), height = num(o, "height")?.coerceIn(8f, 400f),
                    align = str(o, "align"), spread = flag(o, "spread"), tap = str(o, "tap"), link = str(o, "link")?.takeIf { it.startsWith("https://") },
                )
                "grid" -> kids(o, depth).takeIf { it.isNotEmpty() }?.let { Part.Grid((num(o, "columns") ?: 2f).toInt().coerceIn(2, 8), it, (num(o, "gap") ?: 0f).coerceIn(0f, 32f)) }
                "pages" -> {
                    val pages = kids(o, depth)
                    val id = str(o, "id")
                    when {
                        pages.isEmpty() || id == null -> null
                        pages.size == 1 -> pages[0]
                        else -> Part.Pages(id, pages.take(8), dots = flag(o, "dots"), every = num(o, "every")?.toInt()?.takeIf { it in 1..1440 })
                    }
                }
                "text" -> (str(o, "text") ?: prim(o, "text")?.takeIf { !it.isString }?.contentOrNull)?.let {
                    Part.Words(
                        text = it, size = (num(o, "size") ?: 15f).toInt().coerceIn(8, 72), weight = str(o, "weight") ?: "regular", color = str(o, "color"),
                        lines = num(o, "lines")?.toInt()?.coerceIn(1, 12), align = str(o, "align"), strike = flag(o, "strike"), mono = flag(o, "mono"),
                    )
                }
                "countdown" -> str(o, "to")?.let { runCatching { Instant.parse(it) }.getOrNull() }?.let {
                    Part.Clock(it, (num(o, "size") ?: 15f).toInt().coerceIn(8, 72), str(o, "weight") ?: "regular", str(o, "color"), str(o, "align"), str(o, "done"))
                }
                "icon" -> str(o, "icon")?.let { Part.Glyph(it, (num(o, "size") ?: 20f).coerceIn(8f, 96f), str(o, "color")) }
                "image" -> str(o, "url")?.takeIf { it.startsWith("https://") }?.let {
                    Part.Picture(it, num(o, "width")?.coerceIn(8f, 400f), num(o, "height")?.coerceIn(8f, 400f), (num(o, "radius") ?: 0f).coerceIn(0f, 200f), cover = str(o, "fit") != "contain", grow = flag(o, "grow"))
                }
                "progress" -> num(o, "value")?.let {
                    Part.Meter(it.coerceIn(0f, 1f), ring = str(o, "style") == "ring", color = str(o, "color"), size = num(o, "size")?.coerceIn(2f, 200f), label = str(o, "label"), grow = flag(o, "grow"))
                }
                "chart" -> (o["values"] as? JsonArray)?.mapNotNull { (it as? JsonPrimitive)?.doubleOrNull?.takeIf { v -> v.isFinite() }?.toFloat() }?.takeIf { it.size >= 2 }?.let { values ->
                    Part.Chart(
                        bars = str(o, "kind") != "line", values = values.take(60), color = str(o, "color"), height = num(o, "height")?.coerceIn(12f, 300f),
                        labels = (o["labels"] as? JsonArray)?.map { (it as? JsonPrimitive)?.contentOrNull.orEmpty() }.orEmpty(), max = num(o, "max"), grow = flag(o, "grow"),
                    )
                }
                "check" -> {
                    val id = str(o, "id")
                    val text = str(o, "text")
                    if (id == null || text == null) null else Part.Tick(id, text, str(o, "detail"), flag(o, "checked"), str(o, "color"))
                }
                "button" -> {
                    val id = str(o, "id")
                    val label = str(o, "label")
                    val icon = str(o, "icon")
                    if (id == null || (label == null && icon == null)) null
                    else Part.Press(id, label, icon, str(o, "color"), str(o, "style")?.takeIf { it == "fill" || it == "plain" } ?: "soft", flag(o, "grow"))
                }
                "spacer" -> Part.Gap(num(o, "size")?.coerceIn(0f, 200f))
                "divider" -> Part.Line(str(o, "color"))
                else -> null
            }
        }.getOrNull()
    }

    // ---------- colours ----------

    private val HEX = Regex("^#[0-9a-fA-F]{6}$")

    /** `#rrggbb` as a colour's 32 bits (opaque); null for anything else. */
    fun hex(name: String?): Int? = name?.takeIf { HEX.matches(it) }?.let { (0xFF000000 or it.substring(1).toLong(16)).toInt() }

    /** Whether words on a ground of this colour want to be light: how bright it looks, from 0 to 1, is under a half. */
    fun dark(argb: Int): Boolean {
        val r = (argb shr 16 and 0xFF) / 255.0
        val g = (argb shr 8 and 0xFF) / 255.0
        val b = (argb and 0xFF) / 255.0
        return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.5
    }
}
