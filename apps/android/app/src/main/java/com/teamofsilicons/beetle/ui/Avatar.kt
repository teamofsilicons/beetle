package com.teamofsilicons.beetle.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import androidx.compose.foundation.layout.offset
import androidx.compose.ui.unit.coerceAtLeast
import androidx.compose.foundation.layout.padding
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.data.Who
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sin

/**
 * A silicon's pixel creature, the same one Silicon Accounts and Beetle's web draw for its uuid
 * (web/avatar.js, from Silicon Accounts' silicon-avatar.ts, MIT). Ported number for number, so a
 * silicon looks the same on the phone as on the desktop.
 */
object Creature {
    private const val SIZE = 16
    private val FORMS = linkedMapOf(
        "walker" to listOf("#.#######..", "#########..", "#########..", "###########", "#EE#EE#####", "##########.", "#########..", ".########..", ".##.##.##..", ".##.##.##..", ".##.##.###.", ".##.##..##."),
        "cloud" to listOf("..##.oooo...", ".#########..", "###########o", "#EE#EE#####o", "############", ".##########o", "..########o.", "...######...", "....###.....", ".....oo....."),
        "spark" to listOf("....o#o....", "....##o....", "..#######o.", ".########o.", "o#EE#EE###o", "o#########o", "o#########o", "o########o.", ".o######o..", "...o##o....", "....##.....", "....#o.....", "....o......"),
        "ghost" to listOf("...####...", ".########.", "##########", "##EE##EE##", "##########", "##########", "##########", "##########", "##.####.##", "#...##...#"),
        "drop" to listOf("....##....", "....##....", "...####...", "..######..", ".########.", "##########", "##EE##EE##", "##########", "##########", ".########.", "..######.."),
        "sprout" to listOf("....##.##...", ".....###....", "......#.....", "...######...", "..########..", ".##########.", ".##EE##EE##.", ".##########.", ".##########.", "..########..", "...######..."),
        "crystal" to listOf("...######...", "..########..", ".##########.", "############", "###EE##EE###", ".##########.", "..########..", "...######...", "....####....", ".....##....."),
        "bot" to listOf("....oo....", ".....#....", ".....#....", ".########.", ".########.", ".#EE##EE#.", ".########.", "##########", ".########.", ".########.", "..##..##..", "..##..##.."),
    )

    private class Palette(val angle: Double, val stops: List<DoubleArray>)
    private fun p(angle: Int, vararg stops: IntArray) = Palette(angle.toDouble(), stops.map { s -> doubleArrayOf(s[0].toDouble(), s[1].toDouble(), s[2].toDouble()) })
    private val PALETTES = linkedMapOf(
        "bloom" to p(45, intArrayOf(80, 68, 50), intArrayOf(330, 80, 66), intArrayOf(205, 75, 62)),
        "reef" to p(30, intArrayOf(205, 72, 56), intArrayOf(82, 65, 52), intArrayOf(355, 80, 62), intArrayOf(330, 80, 74)),
        "ember" to p(30, intArrayOf(195, 65, 52), intArrayOf(78, 62, 50), intArrayOf(20, 85, 58), intArrayOf(355, 85, 60), intArrayOf(330, 80, 76)),
        "sunset" to p(315, intArrayOf(44, 92, 55), intArrayOf(26, 92, 55), intArrayOf(325, 75, 68), intArrayOf(158, 72, 50)),
        "aurora" to p(60, intArrayOf(168, 70, 48), intArrayOf(215, 75, 62), intArrayOf(278, 62, 66), intArrayOf(322, 75, 70)),
        "candy" to p(90, intArrayOf(330, 85, 74), intArrayOf(18, 90, 72), intArrayOf(52, 90, 64), intArrayOf(150, 58, 62)),
        "orange" to p(45, intArrayOf(42, 95, 58), intArrayOf(25, 92, 56), intArrayOf(12, 85, 58)),
        "blue" to p(45, intArrayOf(196, 80, 60), intArrayOf(214, 78, 58), intArrayOf(234, 68, 66)),
        "green" to p(45, intArrayOf(86, 66, 50), intArrayOf(118, 48, 52), intArrayOf(150, 55, 46)),
        "pink" to p(45, intArrayOf(348, 82, 72), intArrayOf(326, 75, 66), intArrayOf(304, 58, 66)),
        "violet" to p(45, intArrayOf(252, 70, 72), intArrayOf(272, 60, 64), intArrayOf(292, 55, 64)),
        "teal" to p(45, intArrayOf(166, 64, 48), intArrayOf(180, 60, 44), intArrayOf(196, 68, 52)),
        "yellow" to p(45, intArrayOf(56, 92, 60), intArrayOf(46, 96, 55), intArrayOf(36, 96, 55)),
        "red" to p(45, intArrayOf(12, 82, 60), intArrayOf(356, 78, 57), intArrayOf(342, 72, 56)),
        "mono" to p(45, intArrayOf(220, 8, 62), intArrayOf(220, 8, 46), intArrayOf(220, 10, 32)),
    )
    private val FORM_NAMES = FORMS.keys.toList()
    private val PALETTE_NAMES = PALETTES.keys.toList()
    private const val BLEND = 0.12
    private const val GRAIN = 10.0
    private const val EDGE = 0.55
    private const val HALO = 0.35
    private val WHITE = doubleArrayOf(255.0, 255.0, 255.0)
    private val INK = doubleArrayOf(12.0, 12.0, 12.0)

    class Cell(val r: Int, val c: Int, val color: Color)
    class Look(val cells: List<Cell>, val left: Double, val top: Double, val size: Double, val colors: List<Color>, val form: String, val palette: String)

    private fun clamp(v: Double, lo: Double, hi: Double) = max(lo, min(hi, v))
    private fun hash(r: Int, c: Int, s: Int): Double {
        val x = sin(r * 12.9898 + c * 78.233 + s * 37.719) * 43758.5453
        return x - floor(x)
    }

    private fun hsl(h0: Double, s0: Double, l0: Double): DoubleArray {
        val h = ((h0 % 360) + 360) % 360
        val s = s0 / 100
        val l = l0 / 100
        fun k(n: Double) = (n + h / 30) % 12
        val a = s * min(l, 1 - l)
        fun f(n: Double) = l - a * max(-1.0, min(k(n) - 3, min(9 - k(n), 1.0)))
        return doubleArrayOf(f(0.0) * 255, f(8.0) * 255, f(4.0) * 255)
    }

    private fun colorOf(rgb: DoubleArray) = Color(
        clamp(rgb[0], 0.0, 255.0).roundToInt(), clamp(rgb[1], 0.0, 255.0).roundToInt(), clamp(rgb[2], 0.0, 255.0).roundToInt(),
    )

    private fun mix(a: DoubleArray, b: DoubleArray, t: Double) = doubleArrayOf(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t)

    private fun sample(stops: List<DoubleArray>, t: Double): DoubleArray {
        if (stops.size == 1) return stops[0].copyOf()
        val x = clamp(t, 0.0, 1.0) * (stops.size - 1)
        val i = min(floor(x).toInt(), stops.size - 2)
        val f = x - i
        val a = stops[i]
        val b = stops[i + 1]
        val dh = ((b[0] - a[0] + 540) % 360) - 180
        return doubleArrayOf(a[0] + dh * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f)
    }

    /** mulberry32 seeded from the string as the web seeds it, so a uuid always gives the same look. */
    private class Rnd(seed: String) {
        private var state = 0
        init {
            var i = 0
            while (i < seed.length) {
                val cp = seed.codePointAt(i)
                state = state * 31 + seed[i].code        // charCodeAt(0) of the code point: its first UTF-16 unit
                i += Character.charCount(cp)
            }
        }
        fun next(): Double {
            state += 0x6d2b79f5
            var t = state
            t = (t xor (t ushr 15)) * (t or 1)
            t = t xor (t + (t xor (t ushr 7)) * (t or 61))
            return ((t xor (t ushr 14)).toLong() and 0xffffffffL).toDouble() / 4294967296.0
        }
    }

    private val made = java.util.concurrent.ConcurrentHashMap<String, Look>()

    /** What a seed picks, in the order the web picks it (avatar.js choiceFrom). */
    private class Choice(val form: String, val palette: String, val eyes: String, val mirror: Boolean, val sd: Int)

    private fun choice(seed: String): Choice {
        val rnd = Rnd(seed)
        fun <T> pick(list: List<T>) = list[floor(rnd.next() * list.size).toInt()]
        val form = pick(FORM_NAMES)
        val palette = pick(PALETTE_NAMES)
        val eyes = pick(listOf("right", "left", "inward"))
        val mirror = rnd.next() < 0.3
        return Choice(form, palette, eyes, mirror, Math.round(rnd.next() * 999).toInt() + 1)
    }

    /** The name of the palette a seed's creature is painted with ("mono" is the grey one). */
    fun palette(seed: String?): String = choice(seed?.takeIf { it.isNotEmpty() } ?: "silicon").palette

    /** Whether a seed's creature comes in colour (avatar.js isColourful). */
    fun colourful(seed: String?): Boolean = palette(seed) != "mono"

    /**
     * A seed for a new silicon's creature: a random lowercase uuid, never one of the grey palette, so
     * every new silicon comes in colour (avatar.js newSeed).
     */
    fun newSeed(uuid: () -> String = { java.util.UUID.randomUUID().toString() }): String {
        while (true) { val s = uuid().lowercase(); if (colourful(s)) return s }
    }

    fun look(seed0: String?): Look {
        val seed = seed0?.takeIf { it.isNotEmpty() } ?: "silicon"
        made[seed]?.let { return it }
        val picked = choice(seed)
        val formName = picked.form
        val paletteName = picked.palette
        val eyes = picked.eyes
        val mirror = picked.mirror
        val sd = picked.sd
        val palette = PALETTES.getValue(paletteName)
        val form = FORMS.getValue(formName)
        val width = form.maxOf { it.length }
        var mask = form.map { it.padEnd(width, '.') }
        if (mirror) mask = mask.map { it.reversed() }
        val height = mask.size
        val r0 = floor((SIZE - height) / 2.0).toInt()
        val c0 = floor((SIZE - width) / 2.0).toInt()
        fun at(r: Int, c: Int) = if (r in 0 until height && c in 0 until width) mask[r][c] else '.'
        fun empty(r: Int, c: Int) = at(r, c) == '.'
        val rad = palette.angle * PI / 180
        val dx = cos(rad)
        val dy = sin(rad)
        val filled = ArrayList<Triple<Int, Int, Char>>()
        for (r in 0 until height) for (c in 0 until width) if (!empty(r, c)) filled.add(Triple(r, c, at(r, c)))
        fun project(r: Int, c: Int) = (c + 0.5 - width / 2.0) * dx + (r + 0.5 - height / 2.0) * dy
        var low = Double.POSITIVE_INFINITY
        var high = Double.NEGATIVE_INFINITY
        for ((r, c) in filled) { val p = project(r, c); low = min(low, p); high = max(high, p) }
        val span = (high - low).let { if (it == 0.0) 1.0 else it }
        fun colourAt(r: Int, c: Int): DoubleArray {
            val t = (project(r, c) - low) / span + (hash(r, c, sd + 1) - 0.5) * BLEND * 2
            val hsl = sample(palette.stops, t)
            val h = hsl[0] + (hash(r, c, sd + 7) - 0.5) * 8
            val l = hsl[2] + (hash(r, c, sd + 3) - 0.5) * GRAIN * 2
            return hsl(h, hsl[1], clamp(l, 18.0, 90.0))
        }
        val cells = LinkedHashMap<String, Cell>()
        fun put(r: Int, c: Int, rgb: DoubleArray) { cells["$r,$c"] = Cell(r0 + r, c0 + c, colorOf(rgb)) }
        for ((r, c, ch) in filled) {
            if (ch == 'E') continue
            val edge = empty(r - 1, c) || empty(r + 1, c) || empty(r, c - 1) || empty(r, c + 1)
            val white = if (ch == 'o') 0.5 + 0.35 * hash(r, c, sd + 19) else if (edge) EDGE * (0.1 + 0.6 * hash(r, c, sd + 17)) else 0.0
            put(r, c, mix(colourAt(r, c), WHITE, white))
        }
        for (r in -1..height) for (c in -1..width) {
            if (!empty(r, c)) continue
            val touches = listOf(1 to 0, -1 to 0, 0 to 1, 0 to -1).any { (p, q) -> !empty(r + p, c + q) && at(r + p, c + q) != 'E' }
            if (touches && hash(r, c, sd + 23) < HALO * 0.55) put(r, c, mix(colourAt(r, c), WHITE, 0.72 + 0.2 * hash(r, c, sd + 29)))
        }
        val look = when (eyes) { "right" -> listOf(intArrayOf(0, 1), intArrayOf(0, 1)); "left" -> listOf(intArrayOf(1, 0), intArrayOf(1, 0)); else -> listOf(intArrayOf(0, 1), intArrayOf(1, 0)) }
        var eye = 0
        for (r in 0 until height) {
            var c = 0
            while (c < width) {
                if (at(r, c) == 'E' && at(r, c + 1) == 'E') {
                    val pattern = look[min(eye, 1)]
                    put(r, c, if (pattern[0] == 1) INK else WHITE)
                    put(r, c + 1, if (pattern[1] == 1) INK else WHITE)
                    eye++
                    c++
                }
                c++
            }
        }
        val list = cells.values.toList()
        val top = list.minOf { it.r }
        val bottom = list.maxOf { it.r } + 1
        val left = list.minOf { it.c }
        val right = list.maxOf { it.c } + 1
        val size = max(bottom - top, right - left).toDouble()
        val x = left - (size - (right - left)) / 2
        val y = top - (size - (bottom - top)) / 2
        val stops = palette.stops.map { colorOf(hsl(it[0], it[1], it[2])) }
        val result = Look(list, x, y, size, listOf(stops[0], stops[stops.size / 2], stops.last()), formName, paletteName)
        made[seed] = result
        return result
    }
}

/** web/ui.js toneOf: everyone without a photo gets a colour of their own, the same everywhere. */
fun toneOf(key: String?): Ui.Tone {
    var n = 0L
    val s = key.orEmpty()
    var i = 0
    while (i < s.length) {
        val cp = s.codePointAt(i)
        n = (n * 31 + cp) and 0xffffffffL
        i += Character.charCount(cp)
    }
    return Ui.tones[(n % Ui.tones.size).toInt()]
}

/** web/ui.js initials. */
fun initials(name: String?): String {
    val words = (name ?: "?").replace(Regex("^(si|c|g):"), "").split(Regex("[\\s_-]+")).filter { it.isNotEmpty() }.take(2)
    val s = words.joinToString("") { w -> String(Character.toChars(w.codePointAt(0))).uppercase() }
    return s.ifEmpty { "?" }
}

@Composable
fun CreatureImage(seed: String?, modifier: Modifier = Modifier) {
    val look = remember(seed) { Creature.look(seed) }
    Canvas(modifier) {
        val scale = size.minDimension / look.size.toFloat()
        for (cell in look.cells) {
            drawRect(
                color = cell.color,
                topLeft = Offset(((cell.c - look.left) * scale).toFloat(), ((cell.r - look.top) * scale).toFloat()),
                size = Size(scale + 0.5f, scale + 0.5f),
            )
        }
    }
}

/** A creature as a silicon's face: on a wash of its own first colour, filling whatever cuts it (a circle, a tile). */
@Composable
fun CreatureFace(seed: String?, size: Dp, modifier: Modifier = Modifier) {
    val look = remember(seed) { Creature.look(seed) }
    Box(modifier.fillMaxSize().background(lerp(Ui.background, look.colors[0], 0.22f)), contentAlignment = Alignment.Center) {
        CreatureImage(seed, Modifier.size(size * 0.74f))
    }
}

/** A silicon's colours: the first, middle and last of its palette (for washes and rings). */
fun siliconColors(who: Who): List<Color> = Creature.look(who.creature).colors

/**
 * Someone's picture: a silicon's photo or its creature on a wash of its own colour; a person's
 * photo or their initials on their tone (web/ui.js avatar).
 */
@Composable
fun Avatar(who: Who, size: Dp = 40.dp, group: Boolean = false, modifier: Modifier = Modifier) {
    var failed by remember(who.photo) { mutableStateOf(false) }
    val photo = who.photo?.takeIf { !failed }?.let { Beetle.api.url(it) }
    val ring = Modifier.border(1.dp, Ui.ink.copy(alpha = 0.09f), Shapes.avatar)
    Box(modifier.size(size).clip(Shapes.avatar).then(ring), contentAlignment = Alignment.Center) {
        when {
            photo != null -> AsyncImage(
                model = photo, contentDescription = null, contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize(), onError = { failed = true },
            )
            group -> {
                val tone = toneOf(who.id.ifBlank { who.name })
                Box(Modifier.fillMaxSize().background(tone.tint), contentAlignment = Alignment.Center) {
                    PhIcon(PhFill.UsersThree, size = size * 0.45f, tint = tone.ink, fill = true)
                }
            }
            who.isSilicon -> {
                CreatureFace(who.creature, size)
            }
            else -> {
                val tone = toneOf(who.uuid ?: who.id.ifBlank { who.name })
                Box(Modifier.fillMaxSize().background(tone.tint), contentAlignment = Alignment.Center) {
                    Text(initials(who.name.ifBlank { who.id }), style = Type.label.copy(color = tone.ink, fontWeight = FontWeight(500), fontSize = with(androidx.compose.ui.platform.LocalDensity.current) { (size * 0.36f).toSp() }))
                }
            }
        }
    }
}

/** An organization's picture: square, where a person is round, so the two are told apart before anything is read. Without one, its first letter on its tone. */
@Composable
fun OrgFace(org: Who, size: Dp = 40.dp, modifier: Modifier = Modifier) {
    var failed by remember(org.photo) { mutableStateOf(false) }
    val photo = org.photo?.takeIf { !failed }?.let { Beetle.api.url(it) }
    val shape = remember(size) { SquircleShape(size * 0.28f) }
    Box(modifier.size(size).clip(shape).border(1.dp, Ui.ink.copy(alpha = 0.09f), shape), contentAlignment = Alignment.Center) {
        if (photo != null) AsyncImage(model = photo, contentDescription = null, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize(), onError = { failed = true })
        else {
            val tone = toneOf(org.id.removePrefix("org:").ifBlank { org.name })
            val first = org.name.ifBlank { org.id.removePrefix("org:") }.trim()
            Box(Modifier.fillMaxSize().background(tone.tint), contentAlignment = Alignment.Center) {
                Text(if (first.isEmpty()) "?" else String(Character.toChars(first.codePointAt(0))).uppercase(), style = Type.label.copy(color = tone.ink, fontWeight = FontWeight(600), fontSize = (size.value * 0.48f).sp, lineHeight = (size.value * 0.6f).sp))
            }
        }
    }
}

/** One of their accounts: the person, and their organization's mark at the corner, as two accounts of one person look alike otherwise. */
@Composable
fun AccountFace(who: Who, org: Who?, size: Dp = 40.dp, modifier: Modifier = Modifier) = Box(modifier) {
    Avatar(who, size = size)
    if (org != null) Box(Modifier.align(Alignment.BottomEnd).offset(3.dp, 3.dp).clip(SquircleShape(5.dp)).background(Ui.background).padding(1.5.dp)) { OrgFace(org, size = (size * 0.42f).coerceAtLeast(13.dp)) }
}

/** For checks: the colour distance a test uses (unused at run time). */
internal fun near(a: Color, b: Color) = abs(a.red - b.red) + abs(a.green - b.green) + abs(a.blue - b.blue) < 0.02f
