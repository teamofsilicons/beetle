package com.teamofsilicons.beetle.ui.chat

import androidx.compose.foundation.text.input.InputTransformation
import androidx.compose.foundation.text.input.TextFieldState
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.TextFieldValue

/**
 * What is written in a message box. The words live in the box's own state: what the app changes (":smile:"
 * to 😄, a pick from the list, Send) stands there in the same change, not at the next drawing. Letters typed
 * right after it go on from it, and never bring the old words back.
 *
 * [named] is the emoji of a name, if it is one; [typed] hears of every change by the one who writes, just
 * before it stands in the box.
 */
class BoxWords(private val named: (String) -> String?, private val typed: () -> Unit) {
    val state = TextFieldState()

    var value: TextFieldValue
        get() = TextFieldValue(state.text.toString(), state.selection)
        set(v) = state.edit {
            if (toString() != v.text) replace(0, length, v.text)
            selection = TextRange(v.selection.start.coerceIn(0, length), v.selection.end.coerceIn(0, length))
        }

    /** What the one who writes does goes through here. ":smile:" in full is 😄 before the next letter comes. */
    val writing = InputTransformation {
        if (selection.collapsed && !originalText.contentEquals(asCharSequence())) {
            val caret = selection.start
            val name = colonFull(toString().take(caret))
            val emoji = name?.let(named)
            if (name != null && emoji != null) {
                val from = caret - name.length - 2
                replace(from, caret, emoji)
                selection = TextRange(from + emoji.length)
            }
        }
        typed()
    }
}
