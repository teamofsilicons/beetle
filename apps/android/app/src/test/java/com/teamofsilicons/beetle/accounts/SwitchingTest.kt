package com.teamofsilicons.beetle.accounts

import android.app.Application
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import com.teamofsilicons.beetle.RealApp
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** Two accounts in the real app, with a real Beetle behind it (see RealApp). */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(application = Application::class, sdk = [35], qualifiers = "w411dp-h850dp-xhdpi")
class SwitchingTest : RealApp() {
    private fun to(account: String) { see("Accounts, settings, sign out").performClick(); see(account, last = true).performClick() }

    @Test fun `each account is as it was left`() {
        val all = open("c:dev.acme", "c:dev")
        see("Acme")
        see("Pebble").performClick()
        see(hasSetTextAction()).performTextInput("Half a thought")
        rest()
        picture("1-chat")
        // (From elsewhere, as a notification would.)
        compose.runOnUiThread { all.use(all.of("c:dev")!!) }
        see("Chats"); rest()
        see("Scout")
        picture("2-own")
        to("Acme")
        see("Half a thought"); rest(300)
        picture("3-back")
        val key = all.now.value.drafts.draftKeys().single()
        assertEquals("Half a thought", all.now.value.drafts.draft(key)?.text)
        assertNull(all.of("c:dev")!!.drafts.draft(key)?.text)
        compose.runOnUiThread { window.onActivity { it.onBackPressedDispatcher.onBackPressed() } }
        see("Ana Ruiz"); rest()
    }

    @Test fun `news of the other account is heard, and it signs out alone`() {
        val all = open("c:dev", "c:dev.acme")
        see("Scout")
        compose.waitUntil(15_000) { all.of("c:dev.acme")!!.me != null }
        val before = all.of("c:dev.acme")!!.unread.value.chats
        ask("POST", "/api/dev/orgs/event", """{"type":"message","account":"c:dev.acme"}""", all.now.value.store.current!!.sid)
        compose.waitUntil(15_000) { all.of("c:dev.acme")!!.unread.value.chats > before }
        see("unread in your other accounts").performClick(); rest(300)
        picture("4-unread")
        see("Sign out of this account").performClick(); rest(300)
        picture("5-sure")
        see(hasText("Sign out").and(hasClickAction()), last = true).performClick()
        see("Acme"); see("Pebble"); rest()
        picture("6-left")
        assertEquals(listOf("c:dev.acme"), all.all.value.map { it.id })
    }
}
