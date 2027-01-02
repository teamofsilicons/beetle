package com.teamofsilicons.beetle.notify

import android.os.Build
import androidx.activity.ComponentActivity
import androidx.activity.compose.LocalActivity
import androidx.annotation.RequiresApi
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberUpdatedState
import com.teamofsilicons.beetle.Beetle
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import com.teamofsilicons.beetle.accounts.Seat

/**
 * The window of Beetle's they use: none while it is another app's. Several can be on screen or alive at once
 * (the app, a bubble, Ask, a call), and a chat is read, or a silicon's request seen, only in this one: not
 * beside another app, under a bubble or behind a call.
 */
class Front {
    private val _window = MutableStateFlow<Any?>(null)
    val window: StateFlow<Any?> = _window

    /** [w] is the one they use, or not any more. The next one can say so before the last has. */
    fun said(w: Any, on: Boolean) {
        if (on) { (w as? FrontWindow)?.let { follow(it.whose) }; _window.value = w } else if (_window.value === w) _window.value = null
    }

    /** The account that was on screen before a window of another one's came over it. */
    private var behind: Seat? = null

    /** The account on screen goes with the window in front: a bubble's, or a call's ([whose]). Left again, the one from before is back. */
    internal fun follow(whose: Seat?) {
        val now = Beetle.accounts.now.value
        if (whose != null) {
            if (whose === now) return
            if (behind == null) behind = now
            Beetle.accounts.use(whose, passing = true)
        } else behind?.let { behind = null; if (it.signedIn) Beetle.accounts.use(it, passing = true) }
    }

    /** [seat] is the one they want on screen, whatever was there before. */
    fun show(seat: Seat) { behind = null; Beetle.accounts.use(seat) }
}

/** A window of Beetle's that says when it is the one they use. Before Android 10 only that one runs. */
abstract class FrontWindow : ComponentActivity() {
    /** The account this window belongs to, where it has one of its own. Null: it shows the one that is on screen. */
    internal open val whose: Seat? get() = null
    /** Esc leaves this window when nothing in it is left to close, as Back does: a call goes on beside it. */
    protected open val escLeaves: Boolean get() = false
    val escs by lazy { com.teamofsilicons.beetle.ui.Escs(this, escLeaves) }

    override fun dispatchKeyEvent(event: android.view.KeyEvent): Boolean = escs.key(event) || super.dispatchKeyEvent(event)

    /** What it belongs to changed while it is in front. */
    protected fun follow() { if (Beetle.front.window.value === this) Beetle.front.follow(whose) }

    @RequiresApi(29)
    override fun onTopResumedActivityChanged(isTopResumedActivity: Boolean) {
        super.onTopResumedActivityChanged(isTopResumedActivity)
        Beetle.front.said(this, isTopResumedActivity)
    }

    override fun onResume() {
        super.onResume()
        if (Build.VERSION.SDK_INT < 29) Beetle.front.said(this, true)
    }

    override fun onPause() {
        super.onPause()
        Beetle.front.said(this, false)
    }
}

/** Tells whether the window this is drawn in is the one they use: at once, and as it changes, also while nothing is drawn. */
@Composable
fun InFront(key: Any?, told: (Boolean) -> Unit) {
    val activity = LocalActivity.current
    val tell by rememberUpdatedState(told)
    DisposableEffect(key, activity) {
        val looks = Beetle.always.launch { Beetle.front.window.map { it === activity }.distinctUntilChanged().collect { tell(it) } }
        onDispose { looks.cancel() }
    }
}
