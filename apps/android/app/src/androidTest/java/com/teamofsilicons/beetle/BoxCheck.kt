package com.teamofsilicons.beetle

import android.app.Activity
import android.app.Instrumentation
import android.content.Intent
import android.os.Bundle
import android.os.SystemClock
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputConnection
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import com.teamofsilicons.beetle.ui.chat.BoxField
import com.teamofsilicons.beetle.ui.chat.BoxWords
import com.teamofsilicons.beetle.ui.chat.boxHeight
import com.teamofsilicons.beetle.ui.chat.colonWord
import com.teamofsilicons.beetle.ui.chat.replaced

/**
 * The message box on a real Android. How tall it stands: an emoji, another script or both make it no taller.
 * What a keyboard's letters do that follow a replaced ":smile:" without a pause. And whose Return is. A runner of its own,
 * so that no test library has to be fetched (README.md says how it is run).
 */
class BoxCheck : Instrumentation() {
    private val said = StringBuilder()
    private var wrong = 0

    override fun onCreate(arguments: Bundle?) { super.onCreate(arguments); start() }

    override fun onStart() {
        try { show(); heights(); keys(); typing() } catch (e: Throwable) { wrong++; said.append("FAIL $e\n${e.stackTrace.take(8).joinToString("\n")}\n") }
        runCatching { runOnMainSync { page.finish() } }
        finish(if (wrong == 0) Activity.RESULT_OK else Activity.RESULT_CANCELED, Bundle().apply { putString("stream", "$said\n${if (wrong == 0) "OK" else "$wrong wrong"}\n") })
    }

    private fun check(name: String, want: Any, got: Any) {
        if (want != got) wrong++
        said.append(if (want == got) "ok   $name: $got\n" else "FAIL $name: $got, not $want\n")
    }

    private lateinit var page: ComponentActivity
    private val words = BoxWords(named = { mapOf("smile" to "😄", "yum" to "😋")[it] }, typed = {})
    private var scale by mutableFloatStateOf(1f)
    private var tall = 0
    private var box = 0
    private val keys = mutableListOf<Int>()

    /** The box as a chat has it, on a page of its own. */
    private fun show() {
        page = startActivitySync(Intent().setClassName(targetContext, "androidx.compose.ui.tooling.PreviewActivity").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as ComponentActivity
        runOnMainSync {
            page.setContent {
                val focus = remember { FocusRequester() }
                CompositionLocalProvider(LocalDensity provides Density(LocalDensity.current.density, scale)) {
                    with(LocalDensity.current) { tall = boxHeight().roundToPx() }
                    Box(Modifier.padding(top = 100.dp)) { BoxField(words, "Message", Modifier.fillMaxWidth().onSizeChanged { box = it.height }, focus) { e -> keys.add(e.keyCode); e.keyCode == KeyEvent.KEYCODE_ENTER && !e.isShiftPressed } }
                }
                LaunchedEffect(Unit) { focus.requestFocus() }
            }
        }
        Thread.sleep(2000)
    }

    private fun heights() {
        fun drawn(text: String): Int { runOnMainSync { words.value = TextFieldValue(text, TextRange(text.length)) }; Thread.sleep(500); return box }
        // Not in it: Tibetan, whose stacks are taller than a line and get their room.
        val kinds = listOf("a", "😋", "a😋", "नमस्ते", "مرحبا", "你好", "👩‍👩‍👧‍👦 a", "Ä g̃", "ทั้งที่")
        for (s in listOf(1f, 1.3f, 2f)) {
            runOnMainSync { scale = s }; Thread.sleep(400)
            check("one line at ${s}x, as tall as the buttons", List(kinds.size + 1) { tall }, (listOf("") + kinds).map(::drawn))
            val five = drawn(List(5) { "a" }.joinToString("\n"))
            check("five lines at ${s}x", List(kinds.size) { five }, kinds.map { k -> drawn(List(5) { k }.joinToString("\n")) })
            check("nine lines at ${s}x are six", List(kinds.size) { drawn(List(6) { "a" }.joinToString("\n")) }, kinds.map { k -> drawn(List(9) { k }.joinToString("\n")) })
        }
        runOnMainSync { scale = 1f }
    }

    /** Return of a real keyboard is the box's, before the keyboard on the screen makes a new line of it; with Shift it is a new line. */
    private fun keys() {
        runOnMainSync { words.value = TextFieldValue("one", TextRange(3)); keys.clear() }
        Thread.sleep(300)
        sendKeyDownUpSync(KeyEvent.KEYCODE_ENTER)
        Thread.sleep(500)
        check("Return", "one", words.value.text)
        check("Return, asked first", true, KeyEvent.KEYCODE_ENTER in keys)
        val now = SystemClock.uptimeMillis()
        for (up in 0..1) sendKeySync(KeyEvent(now, now, up, KeyEvent.KEYCODE_ENTER, 0, KeyEvent.META_SHIFT_ON or KeyEvent.META_SHIFT_LEFT_ON))
        Thread.sleep(500)
        check("Shift and Return", "one\n", words.value.text)
    }

    /** One keyboard's connection, everything said to it in one go on the main thread: no drawing comes in between. */
    private fun typing() {
        fun run(name: String, want: String, start: String = "", keys: InputConnection.() -> Unit) {
            runOnMainSync { words.value = TextFieldValue(start, TextRange(start.length)) }
            Thread.sleep(400)
            runOnMainSync {
                val keyboard = connection(page.window.decorView)
                if (keyboard == null) check(name, want, "no connection") else { keyboard.keys(); check(name, want, words.value.text) }
            }
            Thread.sleep(400)
            runOnMainSync { check("$name, drawn", want, words.value.text) }
        }
        fun InputConnection.letters(s: String) = s.forEach { commitText("$it", 1) }
        /** As Gboard writes a word: held (underlined) while it grows, let go at its end. */
        fun InputConnection.word(s: String) { for (i in 1..s.length) setComposingText(s.take(i), 1); finishComposingText() }
        run("in full, letters after it", "so 😄hi there") { letters("so :smile:hi there") }
        run("in full, as a keyboard composes", "so 😄 good 😋") { letters("so :"); word("smile"); letters(": "); word("good"); letters(" :"); word("yum"); letters(":") }
        run("held whole, colons too", "😄ok") { setComposingText(":smil", 1); setComposingText(":smile:", 1); commitText("ok", 1) }
        run("another name stays", ":nobody:x") { letters(":nobody:x") }
        run("a pick, letters after it", "a 😄 bc") {
            letters("a :"); setComposingText("smi", 1)
            val v = words.value
            val (text, caret) = replaced(v.text, v.selection.start, colonWord(v.text)!!.length + 1, "😄", space = true)
            words.value = TextFieldValue(text, TextRange(caret))
            letters("bc")
        }
        run("Send, letters after it", "next") { letters("one"); setComposingText("two", 1); words.value = TextFieldValue(""); letters("next") }
    }

    private fun connection(v: View): InputConnection? {
        if (v.hasFocus() && v.onCheckIsTextEditor()) v.onCreateInputConnection(EditorInfo())?.let { return it }
        if (v is ViewGroup) for (i in 0 until v.childCount) connection(v.getChildAt(i))?.let { return it }
        return null
    }
}
