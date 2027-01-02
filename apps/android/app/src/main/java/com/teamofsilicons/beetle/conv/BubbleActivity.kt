package com.teamofsilicons.beetle.conv

import android.content.Context
import android.content.Intent
import android.os.Bundle
import androidx.activity.SystemBarStyle
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.accounts.Seat
import com.teamofsilicons.beetle.accounts.Seat.Companion.forSeat
import com.teamofsilicons.beetle.notify.FrontWindow
import com.teamofsilicons.beetle.ui.BeetleTheme
import com.teamofsilicons.beetle.ui.Dots
import com.teamofsilicons.beetle.ui.Empty
import com.teamofsilicons.beetle.ui.InfoScreen
import com.teamofsilicons.beetle.ui.Nav
import com.teamofsilicons.beetle.ui.Ph
import com.teamofsilicons.beetle.ui.Screen
import com.teamofsilicons.beetle.ui.Ui
import com.teamofsilicons.beetle.ui.chat.ChatScreen

/**
 * One chat, floating over whatever app is open: Android's bubble. The same chat as in the app, with
 * its own small window; "open in Beetle" takes it to the full app.
 */
class BubbleActivity : FrontWindow() {
    /** The account of its chat is the one on screen while they use it. */
    private val seat: Seat? by lazy { Seat.of(intent) }
    override val whose: Seat? get() = seat?.takeIf { it.signedIn }

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge(statusBarStyle = SystemBarStyle.light(0, 0), navigationBarStyle = SystemBarStyle.light(0, 0))
        super.onCreate(savedInstanceState)
        val key = intent.getStringExtra(KEY)
        if (key == null) { finish(); return }
        setContent { BeetleTheme { Floating(key, seat) } }
    }

    override fun onUserInteraction() {
        super.onUserInteraction()
        Beetle.here.touch()
    }

    companion object {
        private const val KEY = "key"

        fun intent(context: Context, key: String): Intent = Intent(context, BubbleActivity::class.java)
            .setAction("com.teamofsilicons.beetle.BUBBLE.$key")
            .putExtra(KEY, key)
            .forSeat()
    }
}

@Composable
private fun Floating(key: String, seat: Seat?) {
    val now by Beetle.accounts.now.collectAsState()
    val signIn by (seat ?: now).store.signIn.collectAsState()
    val me by now.repo.me.collectAsState()
    // A bubble can be the first thing of Beetle's to run since the phone started.
    LaunchedEffect(signIn) { if (signIn != null && Beetle.repo.me.value == null && Beetle.repo.load()) Beetle.repo.startFeed() }
    when {
        signIn == null -> Box(Modifier.fillMaxSize().background(Ui.canvas), contentAlignment = Alignment.Center) {
            Empty(Ph.SignOut, "Signed out", "Open Beetle to sign in again.")
        }
        me == null || (seat != null && seat !== now) -> Box(Modifier.fillMaxSize().background(Ui.canvas), contentAlignment = Alignment.Center) { Dots() }
        else -> {
            val nav = remember(key) { Nav(Screen.Chat(key)) }
            BackHandler(enabled = nav.stack.size > 1) { nav.back() }
            when (val s = nav.top) {
                is Screen.Chat -> ChatScreen(s.key, nav, bubble = true)
                is Screen.Info -> InfoScreen(s.key, nav)
                else -> ChatScreen(key, nav, bubble = true)
            }
        }
    }
}
