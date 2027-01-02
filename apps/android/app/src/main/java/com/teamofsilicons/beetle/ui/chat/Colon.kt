package com.teamofsilicons.beetle.ui.chat

import android.view.KeyEvent

// ":smile" while writing (web/tab/tab.js colonWord, exactEmoji, pick, onKey): the part that can be tried
// without a phone. It goes by the text before the caret alone: a phone's keyboard is nearly always still
// composing the word, and that must not matter.

private val WORD = Regex("(^|[\\s(]):([a-z0-9_+-]{2,32}(?: [a-z0-9_+-]+){0,3})$", RegexOption.IGNORE_CASE)
private val FULL = Regex("(^|[\\s(]):([a-z0-9_+-]{1,40}):$", RegexOption.IGNORE_CASE)
private val BEGUN = Regex("(^|[\\s(])(:[a-z0-9_+-]{0,40}(?: [a-z0-9_+-]+){0,3}:?)$", RegexOption.IGNORE_CASE)

/**
 * "smi" when what stands before the caret ends in ":smi". Not in "10:30", "http://" or "si:ana". Up to four words
 * (":ship it"): whether they are a phrase or a sentence that goes on, EmojiSet.fits knows.
 */
fun colonWord(before: String): String? = WORD.find(before)?.groupValues?.get(2)

/** "smile" when what stands before the caret ends in ":smile:". */
fun colonFull(before: String): String? = FULL.find(before)?.groupValues?.get(2)

/** Where the ":" is that begins the word before the caret; null when none does. The emoji are read by then. */
fun colonAt(before: String): Int? = BEGUN.find(before)?.groups?.get(2)?.range?.first

/**
 * [with] in the place of the [n] characters before [caret], and where the caret goes. With [space] a space
 * comes after it; one that is there already isn't doubled, and the caret goes past it.
 */
fun replaced(text: String, caret: Int, n: Int, with: String, space: Boolean): Pair<String, Int> {
    val from = (caret - n).coerceAtLeast(0)
    val rest = text.substring(caret)
    val there = space && rest.firstOrNull()?.let { it != '\n' && it.isWhitespace() } == true
    val put = if (space && !there) "$with " else with
    return text.substring(0, from) + put + rest to from + put.length + if (there) 1 else 0
}

/** Whether words of this language are held, chosen with the arrows and confirmed with Return while they are written. */
fun confirmsWords(language: String?): Boolean = language?.substringBefore('-') in setOf("ja", "zh", "ko")

/** What a key of a real keyboard does in the box. */
enum class KeyDoes { Nothing, Up, Down, Take, Close, Send }

/** [code] is Android's key; [open]: the list is up, with a row picked when [row]. The emoji stand [along] the box, and the arrows to the sides go through them. */
fun keyDoes(code: Int, plain: Boolean, shift: Boolean, open: Boolean, row: Boolean, along: Boolean = false): KeyDoes = when (code) {
    KeyEvent.KEYCODE_DPAD_LEFT -> if (open && plain && along && !shift) KeyDoes.Up else KeyDoes.Nothing
    KeyEvent.KEYCODE_DPAD_RIGHT -> if (open && plain && along && !shift) KeyDoes.Down else KeyDoes.Nothing
    KeyEvent.KEYCODE_DPAD_UP -> if (open && plain) KeyDoes.Up else KeyDoes.Nothing
    KeyEvent.KEYCODE_DPAD_DOWN -> if (open && plain) KeyDoes.Down else KeyDoes.Nothing
    KeyEvent.KEYCODE_ESCAPE -> if (open) KeyDoes.Close else KeyDoes.Nothing
    KeyEvent.KEYCODE_TAB -> if (open && plain && row) KeyDoes.Take else KeyDoes.Nothing
    KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_NUMPAD_ENTER -> if (!plain || shift) KeyDoes.Nothing else if (open && row) KeyDoes.Take else KeyDoes.Send
    else -> KeyDoes.Nothing
}
