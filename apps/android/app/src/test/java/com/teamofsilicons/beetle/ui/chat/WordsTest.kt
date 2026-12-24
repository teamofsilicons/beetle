package com.teamofsilicons.beetle.ui.chat

import org.junit.Assert.assertEquals
import org.junit.Test

/** A silicon's words as written: a list's marks are never counted again, and what is no mark stays. */
class WordsTest {
    private fun marks(md: String) = blocks(md).filterIsInstance<Block.Items>().flatMap { it.items }.map { it.mark }

    @Test fun `a list keeps the marks it was written with`() {
        assertEquals(listOf("8)"), marks("8) Optional: 1 tsp vanilla"))
        assertEquals(listOf("3.", "4.", "10."), marks("3. three\n4. four\n10. ten"))
        assertEquals(listOf("1.", "1.", "1."), marks("1. a\n1. b\n1. c"))
        assertEquals(listOf("•", "•", "2)"), marks("- one\n* two\n2) three"))
        assertEquals(listOf(0, 1, 0), blocks("1. a\n   - inside\n2. b").filterIsInstance<Block.Items>().single().items.map { it.depth })
        assertEquals("Optional: 1 tsp vanilla", blocks("8) Optional: 1 tsp vanilla").filterIsInstance<Block.Items>().single().items.single().text)
    }

    @Test fun `copied words read as the chat shows them`() {
        assertEquals("8) Optional: 1 tsp vanilla", unmark("8) Optional: 1 tsp vanilla", copy = true))
        assertEquals("3. three\n4. four\n10. ten", unmark("3. three\n4. four\n10. ten"))
        assertEquals("• one\n• two\n• three\n  • inside", unmark("- one\n* two\n+ three\n  - inside"))
        assertEquals("Done, really yes no", unmark("**Done**, *really* _yes_ ~~no~~"))
        assertEquals("Title\nSub\nquoted\nend", unmark("# Title\n## Sub\n> quoted\n---\nend"))
        assertEquals("read the spec (https://docs.example/a_b) first", unmark("read [the spec](https://docs.example/a_b) first", copy = true))
        assertEquals("read the spec first", unmark("read [the spec](https://docs.example/a_b) first"))
        assertEquals("a\tb\n1\t2", unmark("| a | b |\n|---|---|\n| 1 | 2 |", copy = true))
        assertEquals("a b\n1 2 | 3\nafter | this", unmark("| a | b |\n|---|:-:|\n| 1 | 2 \\| 3 |\nafter | this"))
    }

    @Test fun `what is no mark is left alone`() {
        assertEquals("2 * 3 * 4 = 24", unmark("2 * 3 * 4 = 24"))
        assertEquals("a ** b ** c", unmark("a ** b ** c"))
        assertEquals("snake_case_name and __init__", unmark("snake_case_name and __init__"))
        assertEquals("run ls | grep x || true", unmark("run ls | grep x || true"))
        assertEquals("C# and #1 and a > b", unmark("C# and #1 and a > b"))
        assertEquals("-5 degrees, +1, 3.14, 1.5) x", unmark("-5 degrees, +1, 3.14, 1.5) x"))
        assertEquals("C:\\Users\\me and \\d+\\.\\d and \\(x\\)", unmark("C:\\Users\\me and \\d+\\.\\d and \\(x\\)"))
        assertEquals("see https://x.dev/_a_/*b*/ now", unmark("see https://x.dev/_a_/*b*/ now"))
        assertEquals("5 * 3 and _x_ and # no", unmark("5 \\* 3 and \\_x\\_ and \\# no"))
    }

    @Test fun `code is as written, without its fence or ticks`() {
        assertEquals("use __init__ and a*b*c", unmark("use `__init__` and `a*b*c`"))
        assertEquals("so:\ndef __init__(self):\n    x = a * b * c\ndone", unmark("so:\n```py title\ndef __init__(self):\n    x = a * b * c\n```\ndone"))
        assertEquals("never closed", unmark("```\nnever closed"))
    }
}
