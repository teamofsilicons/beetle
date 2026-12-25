package com.teamofsilicons.beetle.ui.chat

import android.view.KeyEvent
import com.teamofsilicons.beetle.data.BeetleJson
import com.teamofsilicons.beetle.ui.EmojiSet
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test

/** ":smile" while writing, as the web writes it (web/tab/tab.js). */
class ColonTest {
    /** The list Beetle serves. */
    private val set: EmojiSet by lazy {
        val file = File("../../../web/vendor/emoji/emoji.json")
        assumeTrue(file.isFile)
        EmojiSet.parse(BeetleJson.parseToJsonElement(file.readText()))
    }

    @Test fun `a colon that begins a word looks for an emoji`() {
        assertEquals("smi", colonWord(":smi"))
        assertEquals("smi", colonWord("so good :smi"))
        assertEquals("smi", colonWord("so good (:smi"))
        assertEquals("smi", colonWord("one\n:smi"))
        assertEquals("+1", colonWord("yes :+1"))
        assertEquals("SMI", colonWord(":SMI"))
    }

    @Test fun `not in a time, an address, an id, inside a word, or after one letter`() {
        for (s in listOf("10:30", "at 10:30", "http://ab", "https://beetle", "si:ana", "@si:ana", "well:smile", ":s", ":", ":smile ", ":sm ile", ": smile", "::smile")) assertNull(s, colonWord(s))
        for (s in listOf("10:30:", "si:ana:", "a:b:", "::", ": :")) assertNull(s, colonFull(s))
        assertEquals("smile", colonFull("so :smile:"))
        assertEquals("v", colonFull(":v:"))
    }

    @Test fun `the list is read from the first colon on that begins a word`() {
        assertEquals(0, colonAt(":"))
        assertEquals(3, colonAt("so :"))
        assertEquals(3, colonAt("so :smi"))
        assertEquals(3, colonAt("so :smile:"))
        assertNull(colonAt("10:"))
        assertNull(colonAt("so"))
    }

    @Test fun `the best comes first`() {
        assertEquals(listOf("smile", "smiley", "smiley_cat"), set.fits("smi").map { it.second }.filter { it in listOf("smile", "smiley", "smiley_cat") })
        assertEquals("😄", set.fits("smi").first().first.emoji)
        assertEquals("smiley", set.fits("smiley").first().second)
        assertEquals("👍" to "+1", set.fits("+1").first().let { it.first.emoji to it.second })
        // Found by the name that fits, not by the emoji's first one.
        assertEquals("thumbsup", set.fits("thumbsu").first().second)
        // A tag that is it, before one that only starts with it.
        val happy = set.fits("happy", most = 40)
        assertEquals(happy.map { (e, _) -> "happy" in e.tags }, happy.map { (e, _) -> "happy" in e.tags }.sortedDescending())
        assertEquals(8, set.fits("fa").size)
        assertEquals(emptyList<Any>(), set.fits("zzzz"))
    }

    @Test fun `a name in full is its emoji, any other stays`() {
        assertEquals("😄", set.named("smile"))
        assertEquals("😄", set.named("Smile"))
        assertNull(set.named("party_of_mine"))
    }

    @Test fun `what is taken stands in the word's place, with one space after it`() {
        assertEquals("so 😄 " to 6, replaced("so :smi", 7, 4, "😄", space = true))
        assertEquals("so 😄 good" to 6, replaced("so :smi good", 7, 4, "😄", space = true))
        assertEquals("so 😄 \ngood" to 6, replaced("so :smi\ngood", 7, 4, "😄", space = true))
        assertEquals("so 😄" to 5, replaced("so :smile:", 10, 7, "😄", space = false))
        assertEquals("so 😄, then" to 5, replaced("so :smile:, then", 10, 7, "😄", space = false))
        assertEquals(":party: " to 8, replaced(":par", 4, 4, ":party:", space = true))
    }

    @Test fun `a word being chosen keeps its keys`() {
        for (l in listOf("ja", "ja-JP", "zh-CN", "ko-KR")) assertTrue(l, confirmsWords(l))
        for (l in listOf(null, "", "en-US", "hi-IN", "ar", "jam")) assertFalse("$l", confirmsWords(l))
    }

    @Test fun `the field is as tall as its lines`() {
        assertEquals(58, inLines(58, 58))
        assertEquals(58, inLines(72, 58))       // Arabic's first line, as Android measures it
        assertEquals(464, inLines(478, 58))     // eight of them
        assertEquals(58, inLines(0, 58))
    }

    @Test fun `a real keyboard moves in the list, takes and closes, and sends without it`() {
        fun does(code: Int, open: Boolean, row: Boolean = open, shift: Boolean = false, plain: Boolean = true) = keyDoes(code, plain, shift, open, row)
        assertEquals(KeyDoes.Down, does(KeyEvent.KEYCODE_DPAD_DOWN, open = true))
        assertEquals(KeyDoes.Up, does(KeyEvent.KEYCODE_DPAD_UP, open = true))
        assertEquals(KeyDoes.Take, does(KeyEvent.KEYCODE_ENTER, open = true))
        assertEquals(KeyDoes.Take, does(KeyEvent.KEYCODE_TAB, open = true))
        assertEquals(KeyDoes.Close, does(KeyEvent.KEYCODE_ESCAPE, open = true))
        assertEquals(KeyDoes.Send, does(KeyEvent.KEYCODE_ENTER, open = false))
        assertEquals(KeyDoes.Send, does(KeyEvent.KEYCODE_ENTER, open = true, row = false))     // "/" and nothing more: as typed
        assertEquals(KeyDoes.Nothing, does(KeyEvent.KEYCODE_ENTER, open = false, shift = true)) // a new line
        assertEquals(KeyDoes.Nothing, does(KeyEvent.KEYCODE_ENTER, open = true, shift = true))
        for (k in listOf(KeyEvent.KEYCODE_DPAD_DOWN, KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_TAB, KeyEvent.KEYCODE_ESCAPE, KeyEvent.KEYCODE_A)) assertEquals(KeyDoes.Nothing, does(k, open = false))
        assertEquals(KeyDoes.Nothing, does(KeyEvent.KEYCODE_ENTER, open = false, plain = false))
    }
}
