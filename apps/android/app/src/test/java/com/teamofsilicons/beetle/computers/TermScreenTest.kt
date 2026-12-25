package com.teamofsilicons.beetle.computers

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** What a terminal shows, held to the same cases as the web's (test/web-terminal.test.js). */
class TermScreenTest {
    private val e = "\u001b"
    private fun draw(text: String, cols: Int = 40, rows: Int = 6) = TermScreen(cols, rows).apply { write(text) }

    @Test fun `lines, tabs, returns and rewriting`() {
        assertEquals("one\ntwo     tab\n100%", draw("one\r\ntwo\ttab\r\n10%\r50%\r100%").text())
        assertEquals("X\nb\nZ", draw("a\r\nb\r\nc$e[2A\rX$e[2B\rZ").text())
        assertEquals("abc", draw("abcdef$e[3D$e[K").text())
        assertEquals("abef", draw("abcdef$e[4D$e[2P").text())
    }

    @Test fun `cut anywhere, it comes out the same`() {
        val all = "$e]0;title\u0007$e[1;32m✓$e[0m done 漢字 $e[38;2;10;20;30mrgb$e[m 🌸 e\u0301\r\n$e[?1049hfull$e[?1049lback$e(B!"
        val whole = draw(all).text()
        assertEquals("✓ done 漢字 rgb 🌸 e\u0301\nback!", whole)
        for (i in 1 until all.length) assertEquals("cut at $i", whole, TermScreen(40, 6).apply { write(all.substring(0, i)); write(all.substring(i)) }.text())
    }

    @Test fun `long lines wrap, wide characters take two cells, and the screen scrolls into what is kept`() {
        assertEquals("abcd\nefgh\nij", draw("abcdefghij", 4, 3).text())
        assertEquals("漢字\n漢", draw("漢字漢", 4, 3).text())
        val s = draw((0 until 20).joinToString("\r\n") { "line $it" }, 20, 5)
        assertEquals(20, s.lines.size)
        assertEquals(15 to 19, s.top to s.cursorRow)
    }

    @Test fun `a program that takes the whole screen gives the old one back`() {
        val s = draw("\$ vim\r\n$e[?1049h$e[2J$e[1;1Hfile$e[3;1H~", 20, 4)
        assertEquals("file\n\n~", s.text())
        s.write("$e[?1049l\$ ")
        assertEquals("\$ vim\n\$", s.text())
    }

    @Test fun `part of the screen scrolls by itself, and lines are put in and taken out`() {
        assertEquals("top\nb\nc\nnew\nend", draw("top\r\na\r\nb\r\nc\r\nend$e[2;4r$e[4;1H\r\nnew", 20, 5).text())
        assertEquals("a\n\nb\nc", draw("a\r\nb\r\nc$e[2;1H$e[L", 20, 5).text())
        assertEquals("b\nc", draw("a\r\nb\r\nc$e[1;1H$e[M", 20, 5).text())
    }

    @Test fun `colours, the sixteen, 256 and full, and light ones made readable`() {
        val s = draw("$e[31mr$e[38;5;226my$e[38;2;255;255;255mw$e[7mi$e[0mp")
        val (r, y, w, i, p) = s.lines[0].cells.map { it.look }
        assertEquals(0xc4321f, r.fg)
        assertNotEquals(0xffff00, y.fg)
        assertNotEquals(0xffffff, w.fg)
        assertTrue(i.inverse)
        assertNull(p.fg)
        assertFalse(p.inverse)
    }

    @Test fun `clear keeps what was printed above, and a lot of it does not grow without end`() {
        val s = draw("one\r\ntwo$e[2J$e[Hnew", 20, 4)
        assertEquals("one\ntwo\nnew", s.text())
        val many = TermScreen(20, 5)
        repeat(12_000) { many.write("line $it\r\n") }
        assertTrue("${many.lines.size} rows", many.lines.size in 4000..4600)
        assertEquals(12_001, many.dropped + many.lines.size)
        assertTrue(many.text().endsWith("line 11999"))
    }

    @Test fun `made smaller, the last line stays the last`() {
        val s = draw((0 until 10).joinToString("\r\n") { "l$it" }, 20, 10)
        s.size(20, 4)
        s.write("!")
        assertEquals("l9!", s.text().lines().last())
        assertEquals(3, s.cursorRow - s.top)
    }

    @Test fun `no text breaks it`() {
        val r = java.util.Random(7)
        val bits = listOf("$e[", "$e]", "$e", "?", ";", "1", "99", "0", "A", "B", "C", "D", "H", "J", "K", "L", "M", "P", "S", "T", "X", "@", "r", "m", "h", "l", "\r", "\n", "\b", "\t", "x", "漢", "🌸", "\u0301", "\u0007", "1049", "$e[?1049h", "$e[?1049l", "$e[2;3r", "$e[3J")
        repeat(300) { val s = TermScreen(2 + r.nextInt(30), 1 + r.nextInt(8)); repeat(200) { s.write(bits[r.nextInt(bits.size)]); if (r.nextInt(40) == 0) s.size(2 + r.nextInt(30), 1 + r.nextInt(8)) }; s.text() }
    }
}
