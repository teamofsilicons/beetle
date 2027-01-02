package com.teamofsilicons.beetle.ui

import androidx.activity.ComponentActivity
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.platform.LocalContext
import android.content.Context
import android.content.ContextWrapper
import android.view.KeyEvent
import com.teamofsilicons.beetle.notify.FrontWindow

/**
 * Esc of a real keyboard closes one thing, the topmost, and in the end the chat: then the list has the focus. Menus and sheets are
 * windows of their own and take it themselves; what is half done on a page does ([OnEsc]); everything else goes as Back does. An
 * input method that is at work has had the key before this. With nothing left to close it does nothing.
 */
class Escs(private val window: ComponentActivity, private val leaves: Boolean, private val inPage: () -> Boolean = { window.currentFocus is android.webkit.WebView }) {
    private val at = ArrayList<() -> Boolean>()
    /** A document beside the chat (open/OpenSheet.kt): while the cursor is in it, Esc is the document's. */
    var document = false
    fun add(does: () -> Boolean) { at += does }
    fun remove(does: () -> Boolean) { at -= does }

    /** True: the key is taken. */
    fun key(e: KeyEvent): Boolean {
        if (e.keyCode != KeyEvent.KEYCODE_ESCAPE || e.isAltPressed || e.isCtrlPressed || e.isMetaPressed || e.isShiftPressed) return false
        if (document && inPage()) return false
        if (e.action == KeyEvent.ACTION_DOWN && e.repeatCount == 0 && at.asReversed().toList().none { it() }) window.onBackPressedDispatcher.let { if (leaves || it.hasEnabledCallbacks()) it.onBackPressed() }
        return true
    }
}

/** What Esc does here before it goes as Back does: [does] answers whether there was something. */
@Composable
fun OnEsc(does: () -> Boolean) {
    val escs = LocalContext.current.window()?.escs ?: return
    val now by rememberUpdatedState(does)
    DisposableEffect(escs) {
        val one = { now() }
        escs.add(one)
        onDispose { escs.remove(one) }
    }
}
/** While this is shown, Esc belongs to the document here when the cursor is in it. */
@Composable
fun EscIsTheDocuments() {
    val escs = LocalContext.current.window()?.escs ?: return
    DisposableEffect(escs) { escs.document = true; onDispose { escs.document = false } }
}
private fun Context.window(): FrontWindow? { var c: Context? = this; while (c is ContextWrapper) { if (c is FrontWindow) return c; c = c.baseContext }; return null }
