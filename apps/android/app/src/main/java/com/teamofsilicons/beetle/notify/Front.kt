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

/**
 * The window of Beetle's they use: none while it is another app's. Several can be on screen or alive at once
 * (the app, a bubble, Ask, a call), and a chat is read, or a silicon's request seen, only in this one: not
 * beside another app, under a bubble or behind a call.
 */
class Front {
    private val _window = MutableStateFlow<Any?>(null)
    val window: StateFlow<Any?> = _window

    /** [w] is the one they use, or not any more. The next one can say so before the last has. */
    fun said(w: Any, on: Boolean) { if (on) _window.value = w else if (_window.value === w) _window.value = null }
}

/** A window of Beetle's that says when it is the one they use. Before Android 10 only that one runs. */
abstract class FrontWindow : ComponentActivity() {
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
        val looks = Beetle.scope.launch { Beetle.front.window.map { it === activity }.distinctUntilChanged().collect { tell(it) } }
        onDispose { looks.cancel() }
    }
}
