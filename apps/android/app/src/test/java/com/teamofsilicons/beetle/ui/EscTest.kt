package com.teamofsilicons.beetle.ui

import android.app.Application
import android.content.Intent
import android.view.KeyEvent
import android.view.inspector.WindowInspector
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextReplacement
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.MainActivity
import com.teamofsilicons.beetle.RealApp
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** Esc closes one thing at a time and in the end the chat; Beetle opens with the list, and reads nothing by itself (see RealApp). */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(application = Application::class, sdk = [35], qualifiers = "w1100dp-h760dp-land-xhdpi")
class EscTest : RealApp() {
    /** The key as Android gives it: to the window on top. */
    private fun esc() {
        compose.runOnUiThread { WindowInspector.getGlobalWindowViews().last().let { v -> for (a in listOf(KeyEvent.ACTION_DOWN, KeyEvent.ACTION_UP)) v.dispatchKeyEvent(KeyEvent(a, KeyEvent.KEYCODE_ESCAPE)) } }
        rest(400)
    }
    /** Where one writes to somebody: not the list's search. */
    private val writes = hasSetTextAction().and(hasContentDescription("Search").not())
    private fun fields() = compose.onAllNodes(writes).fetchSemanticsNodes().size
    private fun unread(key: String) = Beetle.repo.rail.value.items.first { it.key == key }.unread

    @Test fun `Esc closes the chat and keeps the draft`() {
        val all = open("c:dev")
        see("Scout").performClick()
        see(writes).performTextReplacement("Half a thought"); rest(300)
        see("Accounts, settings, sign out").performClick(); see("Add an account"); esc()
        gone("Add an account"); assertEquals("only the menu went", 1, fields())
        esc()
        until { fields() == 0 }
        rest(); picture("e1-closed")
        val key = all.now.value.drafts.draftKeys().single()
        assertEquals("Half a thought", all.now.value.drafts.draft(key)?.text)
        esc(); see("Scout")
        see("Scout").performClick(); see("Half a thought")
        see(writes).performTextReplacement(""); rest(900)
    }

    @Test fun `Esc closes a sheet from below, and not the chat under it`() {
        open("c:dev")
        see("Scout").performClick(); see(writes)
        see("More").performClick(); see("Shared files"); rest(500); esc()
        gone("Shared files"); see(writes)
        esc(); until { fields() == 0 }
    }

    @Test fun `starting marks nothing as read`() {
        open("c:dev.acme")
        see("Atlas"); rest(3000)
        assertEquals(0, fields())
        assertTrue("still unread here", unread("s:atlas.acme") > 0)
        val said = ask("GET", "/api/rail", sid = Beetle.accounts.now.value.store.current!!.sid)["items"]!!.jsonArray.map { it.jsonObject }.first { it["key"]!!.jsonPrimitive.content == "s:atlas.acme" }
        assertTrue("and for Beetle", said["unread"]!!.jsonPrimitive.content.toInt() > 0)
    }

    @Test fun `a link opens its chat, and the recent apps don't open it again`() {
        open("c:dev")
        see("Scout"); rest(300)
        val to = Beetle.accounts.now.value.let { s -> s.inside { MainActivity.chatIntent(Beetle.app, "s:scout") } }
        fun bring(i: Intent) = window.onActivity { a -> MainActivity::class.java.getDeclaredMethod("onNewIntent", Intent::class.java).apply { isAccessible = true }.invoke(a, i) }
        bring(to); see("Message Scout")
        esc(); until { fields() == 0 }
        bring(Intent(to).addFlags(Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY)); rest(500)
        assertEquals(0, fields())
    }
}
