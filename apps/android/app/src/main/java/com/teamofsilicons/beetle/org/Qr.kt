package com.teamofsilicons.beetle.org

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import kotlin.math.abs
import kotlin.math.floor
import kotlin.math.max

/**
 * A QR code for a short text (an invitation's link), drawn here, so the link goes to nobody to be drawn. Bytes, error
 * correction M, versions 1 to 12: up to 287 bytes (ISO/IEC 18004). The same as the web's (web/qr.js).
 */
object Qr {
    private val PER_BLOCK = intArrayOf(0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22)   // error correction bytes for each block, by version
    private val BLOCKS = intArrayOf(0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8)

    /** The bytes there is room for, error correction included. */
    private fun room(v: Int): Int {
        var n = (16 * v + 128) * v + 64
        if (v >= 2) { val at = v / 7 + 2; n -= (25 * at - 10) * at - 55; if (v >= 7) n -= 36 }
        return n shr 3
    }
    private fun data(v: Int) = room(v) - PER_BLOCK[v] * BLOCKS[v]

    // Arithmetic in GF(2^8), and the remainder that is the error correction of one block.
    private fun times(a: Int, b: Int): Int { var z = 0; for (i in 7 downTo 0) { z = (z shl 1) xor ((z ushr 7) * 0x11d); z = z xor (((b ushr i) and 1) * a) }; return z }
    private fun divisor(n: Int): IntArray {
        val out = IntArray(n).also { it[n - 1] = 1 }
        var root = 1
        repeat(n) { for (j in 0 until n) { out[j] = times(out[j], root); if (j + 1 < n) out[j] = out[j] xor out[j + 1] }; root = times(root, 2) }
        return out
    }
    private fun remainder(data: List<Int>, by: IntArray): List<Int> {
        val out = ArrayDeque(List(by.size) { 0 })
        for (b in data) { val f = b xor out.removeFirst(); out.addLast(0); by.forEachIndexed { i, c -> out[i] = out[i] xor times(c, f) } }
        return out.toList()
    }

    private fun bytes(input: ByteArray, v: Int): List<Int> {
        val bits = ArrayList<Int>()
        fun put(value: Int, n: Int) { for (i in n - 1 downTo 0) bits.add((value ushr i) and 1) }
        put(4, 4)
        put(input.size, if (v < 10) 8 else 16)
        for (b in input) put(b.toInt() and 255, 8)
        val room = data(v) * 8
        put(0, minOf(4, room - bits.size))
        put(0, (8 - bits.size % 8) % 8)
        var pad = 0xec
        while (bits.size < room) { put(pad, 8); pad = pad xor (0xec xor 0x11) }
        val data = bits.chunked(8).map { it.fold(0) { a, b -> (a shl 1) or b } }
        // In blocks, each with its own correction, then woven into each other.
        val n = BLOCKS[v]
        val all = room(v)
        val shorter = n - all % n
        val size = all / n
        val by = divisor(PER_BLOCK[v])
        var k = 0
        val blocks = (0 until n).map { i ->
            val part = data.subList(k, k + size - PER_BLOCK[v] + if (i < shorter) 0 else 1)
            k += part.size
            part + (if (i < shorter) listOf(null) else emptyList()) + remainder(part, by)
        }
        return blocks[0].indices.flatMap { i -> blocks.mapNotNull { it[i] } }
    }

    private val MASKS = listOf<(Int, Int) -> Int>(
        { x, y -> (x + y) % 2 }, { _, y -> y % 2 }, { x, _ -> x % 3 }, { x, y -> (x + y) % 3 }, { x, y -> (x / 3 + y / 2) % 2 },
        { x, y -> x * y % 2 + x * y % 3 }, { x, y -> (x * y % 2 + x * y % 3) % 2 }, { x, y -> ((x + y) % 2 + x * y % 3) % 2 },
    )

    /** The squares, true for dark, as rows. Null when it is too long. */
    fun of(text: String): Array<BooleanArray>? {
        val input = text.toByteArray()
        val v = (1..12).firstOrNull { data(it) * 8 >= 4 + (if (it < 10) 8 else 16) + input.size * 8 } ?: return null
        val size = v * 4 + 17
        val on = Array(size) { BooleanArray(size) }
        val fixed = Array(size) { BooleanArray(size) }
        fun set(x: Int, y: Int, dark: Boolean) { on[y][x] = dark; fixed[y][x] = true }
        for (i in 0 until size) { set(6, i, i % 2 == 0); set(i, 6, i % 2 == 0) }
        for ((cx, cy) in listOf(3 to 3, size - 4 to 3, 3 to size - 4)) for (dy in -4..4) for (dx in -4..4) {
            val far = max(abs(dx), abs(dy))
            if (cx + dx in 0 until size && cy + dy in 0 until size) set(cx + dx, cy + dy, far != 2 && far != 4)
        }
        val marks = ArrayList<Int>()
        if (v > 1) {
            val n = v / 7 + 2
            val step = (v * 8 + n * 3 + 5) / (n * 4 - 4) * 2
            var at = size - 7
            while (marks.size < n - 1) { marks.add(0, at); at -= step }
            marks.add(0, 6)
        }
        val last = marks.size - 1
        marks.forEachIndexed { i, cx -> marks.forEachIndexed { j, cy ->
            if (!((i == 0 && j == 0) || (i == 0 && j == last) || (i == last && j == 0))) for (dy in -2..2) for (dx in -2..2) set(cx + dx, cy + dy, max(abs(dx), abs(dy)) != 1)
        } }
        fun format(mask: Int) {
            var rem = mask                                     // M is 00
            repeat(10) { rem = (rem shl 1) xor ((rem ushr 9) * 0x537) }
            val bits = ((mask shl 10) or rem) xor 0x5412
            fun bit(i: Int) = (bits ushr i) and 1 == 1
            for (i in 0..5) set(8, i, bit(i))
            set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8))
            for (i in 9 until 15) set(14 - i, 8, bit(i))
            for (i in 0 until 8) set(size - 1 - i, 8, bit(i))
            for (i in 8 until 15) set(8, size - 15 + i, bit(i))
            set(8, size - 8, true)
        }
        format(0)
        if (v >= 7) {
            var rem = v
            repeat(12) { rem = (rem shl 1) xor ((rem ushr 11) * 0x1f25) }
            val bits = (v shl 12) or rem
            for (i in 0 until 18) { val a = size - 11 + i % 3; val b = i / 3; val dark = (bits ushr i) and 1 == 1; set(a, b, dark); set(b, a, dark) }
        }
        val bytes = bytes(input, v)
        var k = 0
        var right = size - 1
        while (right >= 1) {
            if (right == 6) right = 5
            for (i in 0 until size) for (j in 0 until 2) {
                val x = right - j
                val y = if ((right + 1) and 2 == 0) size - 1 - i else i
                if (!fixed[y][x] && k < bytes.size * 8) { on[y][x] = (bytes[k ushr 3] ushr (7 - (k and 7))) and 1 == 1; k++ }
            }
            right -= 2
        }
        fun flip(mask: Int) { for (y in 0 until size) for (x in 0 until size) if (!fixed[y][x] && MASKS[mask](x, y) == 0) on[y][x] = !on[y][x] }
        val best = (0 until 8).minBy { m -> flip(m); format(m); bad(on).also { flip(m) } }
        flip(best)
        format(best)
        return on
    }

    /** How hard it would be to read: long runs, blocks of one colour, what looks like a corner, and too much of one colour. */
    private fun bad(on: Array<BooleanArray>): Int {
        val size = on.size
        var sum = 0
        var dark = 0
        val lines = on.map { it.toList() } + on.indices.map { x -> on.map { it[x] } }
        for (line in lines) {
            var i = 0
            while (i < size) { var n = 1; while (i + n < size && line[i + n] == line[i]) n++; if (n >= 5) sum += n - 2; i += n }
            val s = line.joinToString("") { if (it) "1" else "0" }
            for (corner in listOf("10111010000", "00001011101")) { var at = s.indexOf(corner); while (at >= 0) { sum += 40; at = s.indexOf(corner, at + 1) } }
        }
        for (y in 0 until size) for (x in 0 until size) { if (on[y][x]) dark++; if (x > 0 && y > 0 && on[y][x] == on[y - 1][x] && on[y][x] == on[y][x - 1] && on[y][x] == on[y - 1][x - 1]) sum += 3 }
        return sum + floor(abs(dark * 20.0 / (size * size) - 10)).toInt() * 10
    }
}

/** [text] as a QR code, with the quiet edge a reader needs. [label] is what TalkBack says in its place. */
@Composable
fun QrCode(text: String, label: String, modifier: Modifier = Modifier) {
    val on = remember(text) { Qr.of(text) } ?: return
    Canvas(modifier.background(Color.White).semantics { contentDescription = label }) {
        // Whole pixels, so no line shows between two dark squares.
        val one = floor(size.minDimension / (on.size + 8)).coerceAtLeast(1f)
        val edge = (size.minDimension - one * on.size) / 2
        on.forEachIndexed { y, row -> row.forEachIndexed { x, dark -> if (dark) drawRect(Color.Black, Offset(floor(edge) + x * one, floor(edge) + y * one), Size(one, one)) } }
    }
}
