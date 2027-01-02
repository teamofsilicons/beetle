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
import android.view.KeyboardShortcutGroup
import android.view.Menu
import android.view.Window
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.window.DialogWindowProvider
import com.teamofsilicons.beetle.notify.FrontWindow

/**
 * Esc of a real keyboard closes one thing, the topmost, and in the end the chat: then the list has the focus. Menus are windows
 * of their own and take it themselves, a sheet has [EscCloses]; what is half done on a page does ([OnEsc]); everything else goes as Back does. An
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
/**
 * In a sheet from below, which is a window of its own and lets Esc pass by: [close] is done. In a [document] Esc is the page's
 * while the cursor is in it.
 */
@Composable
fun EscCloses(document: Boolean = false, close: () -> Unit) {
    val view = LocalView.current
    val now by rememberUpdatedState(close)
    val page by rememberUpdatedState(document)
    DisposableEffect(view) {
        val window = (generateSequence(view.parent) { it.parent } + view).filterIsInstance<DialogWindowProvider>().firstOrNull()?.window
        val was = window?.callback
        val mine = was?.let { EscFirst(it) { e ->
            if (e.keyCode != KeyEvent.KEYCODE_ESCAPE || !e.hasNoModifiers() || (page && window.currentFocus is android.webkit.WebView)) false
            else { if (e.action == KeyEvent.ACTION_DOWN && e.repeatCount == 0) now(); true }
        } }
        if (mine != null) window.callback = mine
        onDispose { if (mine != null && window.callback === mine) window.callback = was }
    }
}
private class EscFirst(private val rest: Window.Callback, private val takes: (KeyEvent) -> Boolean) : Window.Callback by rest {
    override fun dispatchKeyEvent(event: KeyEvent) = takes(event) || rest.dispatchKeyEvent(event)
    // (What has a body in Java isn't passed on by itself.)
    override fun onPointerCaptureChanged(hasCapture: Boolean) = rest.onPointerCaptureChanged(hasCapture)
    override fun onProvideKeyboardShortcuts(data: MutableList<KeyboardShortcutGroup>?, menu: Menu?, deviceId: Int) = rest.onProvideKeyboardShortcuts(data, menu, deviceId)
}
private fun Context.window(): FrontWindow? { var c: Context? = this; while (c is ContextWrapper) { if (c is FrontWindow) return c; c = c.baseContext }; return null }
