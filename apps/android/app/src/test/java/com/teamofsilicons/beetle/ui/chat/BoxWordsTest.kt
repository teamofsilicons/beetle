package com.teamofsilicons.beetle.ui.chat

import androidx.compose.foundation.text.input.placeCursorAtEnd
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.TextFieldValue
import org.junit.Assert.assertEquals
import org.junit.Test

/** The words in a message box: what the app changes stands there before the next letter comes. */
class BoxWordsTest {
    private var heard = 0
    private val words = BoxWords(named = { mapOf("smile" to "😄")[it] }, typed = { heard++ })

    /** One key after another, with nothing drawn in between. */
    private fun type(s: String) = s.forEach { c ->
        words.state.edit {
            val at = selection.end
            replace(selection.start, at, c.toString())
            selection = TextRange(at + 1)
            with(words.writing) { transformInput() }
        }
    }

    @Test fun `a name in full is its emoji, and letters right after it stay`() {
        type("so :smile:hi")
        assertEquals("so 😄hi", words.value.text)
        assertEquals(TextRange(7), words.value.selection)
        assertEquals(12, heard)
    }

    @Test fun `another name, a time and an address stay as written`() {
        for (s in listOf(":nobody:x", "at 10:30: go", "si:smile:x", "http://smile:80")) { words.value = TextFieldValue(""); type(s); assertEquals(s, words.value.text) }
    }

    @Test fun `in the middle of a text`() {
        words.value = TextFieldValue("one two", TextRange(4))
        type(":smile:")
        assertEquals("one 😄two", words.value.text)
        assertEquals(TextRange(6), words.value.selection)
    }

    @Test fun `what the app puts in is there for the next letter`() {
        type("a :smi")
        val (text, caret) = replaced(words.value.text, words.value.selection.start, 4, "😄", space = true)
        words.value = TextFieldValue(text, TextRange(caret))
        type("b")
        assertEquals("a 😄 b", words.value.text)
        words.value = TextFieldValue("")      // Send
        type("n")
        assertEquals("n", words.value.text)
    }

    @Test fun `moving the caret changes nothing`() {
        words.value = TextFieldValue(":smile: x", TextRange(9))
        words.state.edit { selection = TextRange(7); with(words.writing) { transformInput() } }
        assertEquals(":smile: x", words.value.text)
        words.state.edit { placeCursorAtEnd() }
        assertEquals(TextRange(9), words.value.selection)
    }
}
