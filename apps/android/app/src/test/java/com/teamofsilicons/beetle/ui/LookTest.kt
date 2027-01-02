package com.teamofsilicons.beetle.ui

import android.app.Application
import android.content.Intent
import android.net.Uri
import androidx.compose.ui.test.assertHeightIsAtLeast
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextReplacement
import androidx.compose.ui.unit.dp
import com.teamofsilicons.beetle.MainActivity
import com.teamofsilicons.beetle.RealApp
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** The list is the base and what is open lies on it as a sheet, wherever there is room for both; on a phone one page shows (see RealApp). */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(application = Application::class, sdk = [35], qualifiers = "w411dp-h850dp-xhdpi")
class LookTest : RealApp() {
    private fun go(address: String) {
        window.onActivity { a -> MainActivity::class.java.getDeclaredMethod("onNewIntent", Intent::class.java).apply { isAccessible = true }.invoke(a, Intent(Intent.ACTION_VIEW, Uri.parse("beetle://$address"))) }
        rest(700)
    }
    private fun arrows(n: Int) = assertEquals("ways back on screen", n, compose.onAllNodes(hasContentDescription("Back")).fetchSemanticsNodes().size)
    private val search = hasSetTextAction().and(hasContentDescription("Search"))

    /** A day without a celebration. */
    @org.junit.Before fun plain() { if (at != null) ask("GET", "/api/dev/today?day=2027-02-10&in=IN") }
    @org.junit.After fun today() { if (at != null) ask("GET", "/api/dev/today") }

    @Test fun `a phone`() {
        open("c:dev.acme", "c:dev")
        see("Atlas"); rest(1500); picture("phone-1-list")
        // The search is there from the start, and everything pressed in the head is high enough for a finger.
        for (n in listOf("Settings", "New")) see(hasContentDescription(n)).assertHeightIsAtLeast(48.dp)
        see(search).assertHeightIsAtLeast(48.dp).performClick(); see(search).performTextReplacement("Atl"); gone("Pebble"); rest(400); picture("phone-2-search")
        see("Close search").performClick(); see("Pebble"); rest(300)
        see("Atlas").performClick(); see(hasText("Message", substring = true)); rest(1200); picture("phone-3-chat")
        see("More").performClick(); rest(500); picture("phone-4-menu"); back(); rest(300)
        go("settings"); picture("phone-5-settings")
        go("settings/org"); picture("phone-6-organization")
        go("settings/org-members"); picture("phone-7-members")
        go("home"); rest(900); picture("phone-8-home")
    }

    @Test fun `a phone, more pages`() {
        open("c:dev.acme", "c:dev")
        see("Ana Ruiz").performClick(); rest(600)
        see("Ana Ruiz").performClick(); rest(900); picture("phone-9-chat-info"); back(); rest(300); back(); rest(300)
        see("Accounts, settings, sign out").performClick(); rest(500); see("1 unread"); picture("phone-10-accounts"); back(); rest(300)
        see("New").performClick(); rest(600); picture("phone-11-new")
    }

    @Test @Config(qualifiers = "w1280dp-h800dp-land-xhdpi") fun `a tablet`() {
        val all = open("c:dev.acme", "c:dev")
        ask("POST", "/api/chats/${Uri.encode("c:ana.acme::c:dev.acme")}/chat", """{"text":"https://write.teamofsilicons.com/d/launch-notes","nonce":"look-${System.nanoTime()}"}""", all.now.value.store.current!!.sid)
        see("Atlas"); rest(1500); picture("tablet-1-list")
        see("Atlas").performClick(); see(hasText("Message", substring = true)); rest(1200); picture("tablet-2-chat"); arrows(0)
        see("More").performClick(); see("Chat info").performClick(); rest(900); picture("tablet-2b-chat-info"); arrows(1); back(); rest(500); arrows(0)
        // A document lies beside the chat, and Back closes it and not the chat.
        see("Ana Ruiz").performClick(); see("Message Ana"); rest(1500); picture("tablet-0-card"); see(hasText("write.teamofsilicons.com", substring = true).and(hasClickAction()), last = true).performClick()
        see("Close"); rest(1500); picture("tablet-3-document")
        assertTrue("the chat is still there", compose.onAllNodes(hasContentDescription("Message Ana", substring = true).or(hasText("Message Ana", substring = true))).fetchSemanticsNodes().isNotEmpty())
        back(); rest(500); see("Message Ana"); picture("tablet-3b-closed")
        assertTrue("the document is closed", compose.onAllNodes(hasContentDescription("Open in browser")).fetchSemanticsNodes().isEmpty())
        see(hasContentDescription("Settings")).performClick(); see("Find a setting"); rest(900); picture("tablet-4-settings"); arrows(1)   // (the one over the sections, which leaves Settings)
        go("settings/org"); picture("tablet-5-organization")
        go("home"); rest(900); picture("tablet-6-home")
    }

    @Test @Config(qualifiers = "w700dp-h840dp-xhdpi") fun `an unfolded phone`() {
        open("c:dev.acme", "c:dev")
        see("Atlas").performClick(); see(hasText("Message", substring = true)); rest(1200); see("Acme"); arrows(0); picture("unfolded-1-chat")
        go("settings/org"); picture("unfolded-2-organization")
    }
}
