package com.teamofsilicons.beetle.computers

// What a terminal's screen holds after what was printed to it: text goes in, rows of characters with
// their colours come out (ui/Terminal.kt draws them). As the web's (web/term-screen.js): enough of a
// terminal for shells, build tools and full-screen programs, with colours chosen for a light ground.

/** How characters look; colours are 0xRRGGBB, null the terminal's own. */
data class TermLook(
    val fg: Int? = null, val bg: Int? = null,
    val bold: Boolean = false, val dim: Boolean = false, val italic: Boolean = false, val under: Boolean = false, val strike: Boolean = false, val inverse: Boolean = false,
)

/** One cell: a character with what joins it, or "" for the second half of a wide one. */
data class TermCell(val c: String, val look: TermLook)

/** A row, and how often it changed: what is drawn of it is kept until then. */
class TermRow { val cells = ArrayList<TermCell>(); var changes = 0; internal set }

class TermScreen(cols: Int = 100, rows: Int = 30) {
    var cols = cols.coerceIn(2, 1000); private set
    var rows = rows.coerceIn(1, 500); private set
    var cursor = true; private set
    /** Rows gone from the top for good: with them, a row's place counts from when it was opened. */
    var dropped = 0; private set

    private var wrap = true
    private var half = ""

    private inner class Page {
        val lines = ArrayList<TermRow>()
        var top = 0
        var row = 0
        var col = 0
        var look = PLAIN
        var saved: Triple<Int, Int, TermLook>? = null
        var from = 0
        var to = this@TermScreen.rows - 1
    }

    private val main = Page()
    private var alt: Page? = null
    private val s: Page get() = alt ?: main

    val lines: List<TermRow> get() = s.lines
    /** The cursor's row in [lines], and its column. */
    val cursorRow: Int get() = s.top + s.row
    val cursorCol: Int get() = minOf(s.col, cols - 1)
    val top: Int get() = s.top

    private fun line(r: Int = s.row): TermRow {
        val i = s.top + r
        while (s.lines.size <= i) s.lines.add(TermRow())
        return s.lines[i].also { it.changes++ }
    }

    fun size(c: Int, r: Int) {
        val newCols = c.coerceIn(2, 1000)
        val newRows = r.coerceIn(1, 500)
        if (newCols == cols && newRows == rows) return
        cols = newCols
        for (p in listOfNotNull(main, alt)) {
            // The last line stays the last: the screen is the end of what there is.
            val end = p.top + p.row
            if (p === main) p.top = maxOf(0, minOf(p.top, end), end - newRows + 1)
            p.row = (end - p.top).coerceIn(0, newRows - 1)
            p.col = minOf(p.col, cols - 1)
            p.from = 0
            p.to = newRows - 1
        }
        rows = newRows
    }

    private fun down() {
        if (s.row == s.to) scroll(1) else if (s.row < rows - 1) s.row++
        line()
    }

    /** The screen, or the part of it a program set aside, moves up (or down) by [n]. */
    private fun scroll(n: Int) {
        val p = s
        if (n > 0 && p.from == 0 && p.to == rows - 1 && p === main) {
            p.top += minOf(n, rows)
            line(rows - 1)
            if (p.lines.size > KEEP + 500 + rows) {
                val cut = p.lines.size - KEEP - rows
                p.lines.subList(0, cut).clear()
                p.top -= cut
                dropped += cut
            }
            return
        }
        roll(n, p.from)
    }

    private fun roll(n: Int, from: Int) {
        val p = s
        line(p.to)
        repeat(minOf(kotlin.math.abs(n), rows)) {
            if (n > 0) { p.lines.removeAt(p.top + from); p.lines.add(p.top + p.to, TermRow()) } else { p.lines.removeAt(p.top + p.to); p.lines.add(p.top + from, TermRow()) }
        }
    }

    private fun put(cp: Int) {
        val ch = String(Character.toChars(cp))
        val p = s
        if (joins(cp)) {
            val l = line().cells
            for (i in minOf(p.col, l.size) - 1 downTo 0) if (l[i].c.isNotEmpty()) { l[i] = l[i].copy(c = l[i].c + ch); break }
            return
        }
        val w = if (wide(cp)) 2 else 1
        if (p.col + w > cols) { if (wrap) { p.col = 0; down() } else p.col = cols - w }
        val l = line().cells
        while (l.size < p.col) l.add(EMPTY)
        set(l, p.col, TermCell(ch, p.look))
        if (w == 2) set(l, p.col + 1, TermCell("", p.look))
        p.col += w
    }

    private fun set(l: ArrayList<TermCell>, at: Int, c: TermCell) { if (at < l.size) l[at] = c else l.add(c) }

    fun write(text: String) {
        val all = half + text
        half = ""
        var i = 0
        while (i < all.length) {
            val c = all[i]
            if (c == ESC) {
                val next = escaped(all, i)
                if (next < 0) { half = all.substring(i); return }
                i = next
            } else if (c < ' ' || c == '\u007f') { control(c); i++ } else {
                // The other half of a character comes with the next piece.
                if (c.isHighSurrogate() && i + 1 >= all.length) { half = all.substring(i); return }
                val cp = all.codePointAt(i)
                put(cp)
                i += Character.charCount(cp)
            }
        }
    }

    private fun control(c: Char) {
        val p = s
        when (c) {
            '\n', '\u000b', '\u000c' -> down()
            '\r' -> { line(); p.col = 0 }
            '\b' -> { line(); p.col = maxOf(0, minOf(p.col, cols - 1) - 1) }
            '\t' -> { line(); p.col = minOf(cols - 1, (p.col / 8 + 1) * 8) }
        }
    }

    /** What starts with an escape at [at] is done; where the rest goes on, or -1 when it is cut off here. */
    private fun escaped(t: String, at: Int): Int {
        if (at + 1 >= t.length) return -1
        when (val k = t[at + 1]) {
            '[' -> {
                var i = at + 2
                while (i < t.length && (t[i] in '0'..'9' || t[i] in ":;<=>?")) i++
                val args = t.substring(at + 2, i)
                while (i < t.length && t[i] in ' '..'/') i++
                if (i >= t.length) return if (i - at > 4096) at + 1 else -1
                if (t[i] !in '@'..'~') return at + 1
                sequence(t[i], args)
                return i + 1
            }
            ']', 'P', 'X', '^', '_' -> {
                var i = at + 2
                while (i < t.length && t[i] != '\u0007' && t[i] != ESC) i++
                if (i >= t.length || (t[i] == ESC && i + 1 >= t.length)) return if (i - at > 64 * 1024) i else -1
                if (t[i] == '\u0007') return i + 1
                return if (t[i + 1] == '\\') i + 2 else at + 1
            }
            '(', ')', '*', '+', '#', '%' -> return if (at + 2 >= t.length) -1 else at + 3
            else -> { escape(k); return at + 2 }
        }
    }

    private fun escape(c: Char) {
        val p = s
        when (c) {
            '7' -> p.saved = Triple(p.row, p.col, p.look)
            '8' -> back()
            'D' -> down()
            'E' -> { p.col = 0; down() }
            'M' -> if (p.row == p.from) scroll(-1) else { line(); p.row = maxOf(0, p.row - 1) }
            'c' -> { alt = null; main.top = main.lines.size; main.row = 0; main.col = 0; main.look = PLAIN; main.saved = null; main.from = 0; main.to = rows - 1 }
        }
    }

    private fun back() { val p = s; val (r, c, l) = p.saved ?: Triple(0, 0, PLAIN); line(); p.row = minOf(r, rows - 1); p.col = c; p.look = l }

    private fun sequence(op: Char, args: String) {
        val p = s
        if (args.startsWith("?")) {
            if (op == 'h' || op == 'l') args.drop(1).split(';').mapNotNull { it.toIntOrNull() }.forEach { mode(it, op == 'h') }
            return
        }
        if (args.firstOrNull() in listOf('<', '=', '>')) return
        val list = args.split(';').map { it.toIntOrNull() }
        val first = list.getOrNull(0)
        val n = minOf(first?.takeIf { it > 0 } ?: 1, 100_000)
        fun l() = line().cells
        if (op != 'm') p.col = minOf(p.col, cols - 1)
        line()
        when (op) {
            'A' -> p.row = maxOf(0, p.row - n)
            'B', 'e' -> p.row = minOf(rows - 1, p.row + n)
            'C', 'a' -> p.col = minOf(cols - 1, p.col + n)
            'D' -> p.col = maxOf(0, p.col - n)
            'E' -> { p.row = minOf(rows - 1, p.row + n); p.col = 0 }
            'F' -> { p.row = maxOf(0, p.row - n); p.col = 0 }
            'G', '`' -> p.col = minOf(cols, n) - 1
            'd' -> p.row = minOf(rows, n) - 1
            'H', 'f' -> { p.row = minOf(rows, n) - 1; p.col = minOf(cols, list.getOrNull(1)?.takeIf { it > 0 } ?: 1) - 1 }
            'J' -> when (first ?: 0) {
                0 -> { cut(l(), p.col); for (r in p.row + 1 until rows) if (p.top + r < p.lines.size) line(r).cells.clear() }
                1 -> { for (r in 0 until p.row) line(r).cells.clear(); blank(l(), 0, p.col + 1) }
                2 -> if (p === main && p.lines.drop(p.top).any { it.cells.isNotEmpty() }) {
                    // What was on the screen moves up out of it, as a real one does, and stays to be read.
                    while (p.lines.size > p.top && p.lines.last().cells.isEmpty()) p.lines.removeAt(p.lines.lastIndex)
                    p.top = p.lines.size
                } else for (r in 0 until rows) if (p.top + r < p.lines.size) line(r).cells.clear()
                3 -> if (p === main) { dropped += p.top; p.lines.subList(0, p.top).clear(); p.top = 0 }
            }
            'K' -> when (first ?: 0) { 0 -> cut(l(), p.col); 1 -> blank(l(), 0, p.col + 1); 2 -> l().clear() }
            'P' -> { val x = l(); if (p.col < x.size) x.subList(p.col, minOf(x.size, p.col + n)).clear() }
            '@' -> { val x = l(); while (x.size < p.col) x.add(EMPTY); x.addAll(p.col, List(minOf(n, cols)) { TermCell(" ", p.look) }); cut(x, cols) }
            'X' -> blank(l(), p.col, p.col + n)
            'L', 'M' -> if (p.row in p.from..p.to) roll(if (op == 'M') n else -n, p.row)
            'S' -> scroll(n)
            'T' -> scroll(-n)
            'r' -> { p.from = minOf(rows - 1, n - 1); p.to = maxOf(p.from, minOf(rows, list.getOrNull(1)?.takeIf { it > 0 } ?: rows) - 1); p.row = 0; p.col = 0 }
            's' -> p.saved = Triple(p.row, p.col, p.look)
            'u' -> if (p.saved != null) back()
            'm' -> look(args)
        }
        line()
    }

    private fun cut(l: ArrayList<TermCell>, at: Int) { if (l.size > at) l.subList(at, l.size).clear() }

    private fun blank(l: ArrayList<TermCell>, a: Int, b: Int) {
        val end = minOf(b, cols)
        while (l.size < end) l.add(EMPTY)
        val look = s.look.bg?.let { TermLook(bg = it) } ?: PLAIN
        for (i in a until minOf(end, l.size)) l[i] = TermCell(" ", look)
    }

    private fun mode(n: Int, on: Boolean) {
        when (n) {
            25 -> { line(); cursor = on }
            7 -> wrap = on
            47, 1047, 1049 -> if (on && alt == null) alt = Page() else if (!on) { alt = null; line() }
        }
    }

    private fun look(args: String) {
        val list = args.replace(':', ';').split(';').map { it.toIntOrNull() ?: 0 }
        var a = s.look
        var i = 0
        while (i < list.size) {
            when (val n = list[i]) {
                0 -> a = PLAIN
                1 -> a = a.copy(bold = true)
                2 -> a = a.copy(dim = true)
                3 -> a = a.copy(italic = true)
                4 -> a = a.copy(under = true)
                7 -> a = a.copy(inverse = true)
                9 -> a = a.copy(strike = true)
                22 -> a = a.copy(bold = false, dim = false)
                23 -> a = a.copy(italic = false)
                24 -> a = a.copy(under = false)
                27 -> a = a.copy(inverse = false)
                29 -> a = a.copy(strike = false)
                in 30..37 -> a = a.copy(fg = colour(n - 30))
                in 90..97 -> a = a.copy(fg = colour(n - 82))
                39 -> a = a.copy(fg = null)
                in 40..47 -> a = a.copy(bg = colour(n - 40, true))
                in 100..107 -> a = a.copy(bg = colour(n - 92, true))
                49 -> a = a.copy(bg = null)
                38, 48 -> {
                    val back = n == 48
                    var c: Int? = null
                    if (list.getOrNull(i + 1) == 5) { c = colour((list.getOrNull(i + 2) ?: 0).coerceIn(0, 255), back); i += 2 }
                    else if (list.getOrNull(i + 1) == 2) {
                        val (r, g, b) = (2..4).map { (list.getOrNull(i + it) ?: 0).coerceIn(0, 255) }
                        c = if (back) rgb(r, g, b) else readable(r, g, b)
                        i += 4
                    }
                    if (c != null) a = if (back) a.copy(bg = c) else a.copy(fg = c)
                }
            }
            i++
        }
        s.look = a
    }

    /** Everything there is to show, as text. */
    fun text(): String = s.lines.joinToString("\n") { l -> l.cells.joinToString("") { it.c }.trimEnd() }.trimEnd()

    companion object {
        private const val KEEP = 4000                         // rows kept above the screen
        private const val ESC = '\u001b'
        val PLAIN = TermLook()
        private val EMPTY = TermCell(" ", PLAIN)

        // The sixteen colours, dark enough to read on a light ground, and the rest worked out.
        private val INK = intArrayOf(0x1b1b1b, 0xc4321f, 0x087c54, 0x946200, 0x074db7, 0x8a2fb8, 0x0b7285, 0x6b6b6b, 0x737373, 0xd9422e, 0x0a9464, 0xad7400, 0x0562ef, 0xa344d6, 0x0e8a9f, 0x353535)
        private val PAPER = intArrayOf(0x1b1b1b, 0xf7c9c3, 0xc0ebd9, 0xf9e2ae, 0xc3dafb, 0xe6cdf5, 0xc4e6ec, 0xe8e8e8, 0xcdcdcd, 0xfbd9d5, 0xd3f3e6, 0xfcedc9, 0xdbe8fd, 0xf0dffa, 0xd8f0f4, 0xf3f3f3)

        private fun rgb(r: Int, g: Int, b: Int) = (r shl 16) or (g shl 8) or b

        /** A colour a program chose for a dark window, as text on ours: made darker until it reads. */
        private fun readable(r: Int, g: Int, b: Int): Int {
            val lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
            val k = if (lum > 0.42) 0.42 / lum else 1.0
            return rgb(Math.round(r * k).toInt(), Math.round(g * k).toInt(), Math.round(b * k).toInt())
        }

        private fun colour(n: Int, back: Boolean = false): Int {
            if (n < 16) return (if (back) PAPER else INK)[n]
            val (r, g, b) = if (n < 232) {
                val c = intArrayOf(0, 95, 135, 175, 215, 255)
                val k = n - 16
                Triple(c[k / 36], c[(k / 6) % 6], c[k % 6])
            } else (8 + (n - 232) * 10).let { Triple(it, it, it) }
            return if (back) rgb(r, g, b) else readable(r, g, b)
        }

        /** Two cells wide: East Asian text and pictures. */
        fun wide(cp: Int): Boolean = when (cp) {
            in 0x1100..0x115f, in 0x2e80..0x303e, in 0x3041..0x33ff, in 0x3400..0x4dbf, in 0x4e00..0x9fff, in 0xa000..0xa4cf, in 0xac00..0xd7a3, in 0xf900..0xfaff, in 0xfe30..0xfe6f, in 0xff00..0xff60, in 0xffe0..0xffe6 -> true
            0x231a, 0x231b, in 0x23e9..0x23ec, 0x23f0, 0x23f3, 0x25fd, 0x25fe, 0x2614, 0x2615, in 0x2648..0x2653, 0x267f, 0x2693, 0x26a1, 0x26aa, 0x26ab, 0x26bd, 0x26be, 0x26c4, 0x26c5, 0x26ce, 0x26d4, 0x26ea, 0x26f2, 0x26f3, 0x26f5, 0x26fa, 0x26fd,
            0x2705, 0x270a, 0x270b, 0x2728, 0x274c, 0x274e, in 0x2753..0x2755, 0x2757, in 0x2795..0x2797, 0x27b0, 0x27bf, 0x2b1b, 0x2b1c, 0x2b50, 0x2b55 -> true
            0x1f004, 0x1f0cf, 0x1f18e, in 0x1f191..0x1f19a, in 0x1f1e6..0x1f202, in 0x1f210..0x1f23b, in 0x1f240..0x1f251, in 0x1f300..0x1f320, in 0x1f32d..0x1f64f, in 0x1f680..0x1f6ff, in 0x1f7e0..0x1f7f0, in 0x1f900..0x1faff, in 0x20000..0x3fffd -> true
            else -> false
        }

        private fun joins(cp: Int): Boolean = cp == 0x200d || cp in 0xfe00..0xfe0f || when (Character.getType(cp)) {
            Character.NON_SPACING_MARK.toInt(), Character.ENCLOSING_MARK.toInt() -> true
            else -> false
        }
    }
}
