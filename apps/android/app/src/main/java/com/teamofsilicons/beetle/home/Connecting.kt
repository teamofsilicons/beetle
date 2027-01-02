package com.teamofsilicons.beetle.home

import android.content.ClipData
import android.content.ClipDescription
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.Toast
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.MainActivity
import com.teamofsilicons.beetle.accounts.Seat.Companion.forSeat
import com.teamofsilicons.beetle.accounts.ownState
import com.teamofsilicons.beetle.data.HomeView
import com.teamofsilicons.beetle.data.Provider
import com.teamofsilicons.beetle.ui.chat.Links

/**
 * The sign-in going on, if any. It is the app's and not a screen's: turning the phone, or the provider's page in front
 * of Beetle, leaves it as it is, and when it went through meanwhile Beetle comes back to the front by itself.
 */
object Connecting {
    var now by ownState<ConnectSteps?> { null }
        private set
    /** Its page was opened: from then on a finger that slips does not put it away. */
    var opened by ownState { false }
        private set
    /** When, to tell what was copied there from what was copied before. */
    private var openedAt by ownState { 0L }

    fun start(p: Provider, account: String? = null) { take(ConnectSteps(p, account)).begin() }

    /** One that was going on when Android ended the app. */
    fun resume(home: HomeView?) { if (now == null) ConnectSteps.left(home)?.let { opened = true; take(it).resume() } }

    private fun take(s: ConnectSteps): ConnectSteps {
        now?.leave()
        s.onOver = { if (now === s && opened && !Beetle.foreground) front() }
        if (s.step == null) opened = false
        now = s
        return s
    }

    fun close() { now?.leave(); now = null; opened = false }
    /** It went through: whose account, once. */
    fun done(): ConnectSteps? = now.also { now = null; opened = false }

    /** The provider's page, over Beetle with the browser's own sign-ins (a Custom Tab); or in the browser itself. */
    fun open(context: Context, copying: String? = null, browser: Boolean = false) {
        val url = now?.url ?: run { Toast.makeText(context, "The page to sign in on didn’t come with it. Start again.", Toast.LENGTH_LONG).show(); return }
        if (copying != null) copy(context, copying)
        openedAt = System.currentTimeMillis()
        opened = true
        if (browser) runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }.onFailure { Toast.makeText(context, "There is no browser on this phone.", Toast.LENGTH_LONG).show() }
        else Links.open(context, url)
    }

    /** Beetle's window again, over the page that is done: that one goes. */
    private fun front() {
        runCatching { Beetle.app.startActivity(Intent(Beetle.app, MainActivity::class.java).setAction(Intent.ACTION_MAIN).forSeat().addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)) }
    }

    // ---------- the clipboard ----------

    private fun board(context: Context) = context.getSystemService(ClipboardManager::class.java)

    fun copy(context: Context, text: String) { board(context).setPrimaryClip(ClipData.newPlainText("Code", text)) }

    /** Words were copied since the page was opened. Only when, never what: Android tells them each time what it is is read. */
    fun copied(context: Context): Boolean {
        val about = runCatching { board(context).primaryClipDescription }.getOrNull() ?: return false
        return openedAt > 0 && about.timestamp > openedAt && (about.hasMimeType(ClipDescription.MIMETYPE_TEXT_PLAIN) || about.hasMimeType(ClipDescription.MIMETYPE_TEXT_HTML))
    }

    fun paste(context: Context): String? = runCatching { board(context).primaryClip?.getItemAt(0)?.coerceToText(context)?.toString() }.getOrNull()?.trim()?.ifEmpty { null }
}
