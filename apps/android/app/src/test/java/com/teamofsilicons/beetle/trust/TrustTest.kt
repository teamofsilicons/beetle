package com.teamofsilicons.beetle.trust

import android.app.Application
import android.content.Intent
import android.net.Uri
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isToggleable
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.longClick
import androidx.compose.ui.test.performTextClearance
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTouchInput
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.MainActivity
import com.teamofsilicons.beetle.RealApp
import com.teamofsilicons.beetle.data.Accounts
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** The steps before Beetle opens, an account that is stopped, one's own data, reporting and blocking, in the real app (see RealApp). */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(application = Application::class, sdk = [35], qualifiers = "w411dp-h850dp-xhdpi")
class TrustTest : RealApp() {
    private var sid: String? = null
    private fun put(to: String) = ask("POST", "/api/dev/trust", """{"to":"$to"}""", sid)
    @After fun settle() { if (sid != null) { put("ok"); ask("DELETE", "/api/blocks/c:ana", sid = sid) } }
    private fun field(name: String) = hasSetTextAction().and(hasContentDescription(name, substring = true))
    private fun go(address: String) {
        window.onActivity { a -> MainActivity::class.java.getDeclaredMethod("onNewIntent", Intent::class.java).apply { isAccessible = true }.invoke(a, Intent(Intent.ACTION_VIEW, Uri.parse("beetle://$address"))) }
        rest(300)
    }
    /** Beetle opens for [id], which stands at [to] already. */
    private fun at(id: String, to: String): Accounts {
        sid = signIns(id).first().sid
        put(to)
        return open(id)
    }

    @Test fun `a new person says when they were born, agrees, and then begins`() {
        at("c:bo", "new")
        see("When were you born?"); rest(); picture("t01-age")
        see("Continue").performClick(); rest(200); picture("t02-missing")
        see(field("Day")).performTextInput("4"); see(field("Year")).performTextInput("1990")
        see(hasContentDescription("Month", substring = true).and(hasClickAction())).performClick()
        see("March").performScrollTo(); rest(200); picture("t03-month"); see("March").performClick()
        see("Continue").performClick()
        see("1990?"); rest(200); picture("t04-sure")
        see("Yes").performClick()
        see("Before you begin"); rest(); picture("t05-terms")
        see("Continue").performClick(); see("still open"); rest(200); picture("t06-open")
        compose.onAllNodes(isToggleable()).let { all -> repeat(all.fetchSemanticsNodes().size) { all[it].performScrollTo().performSemanticsAction(androidx.compose.ui.semantics.SemanticsActions.OnClick) } }
        see("Continue").performClick()
        until { Beetle.repo.me.value?.trust?.must == false }
        see("How will you use Beetle?"); rest(); picture("t07-in")
    }

    @Test fun `somebody turned away sees it each time, and keeps nothing else`() {
        at("c:bo", "away-with-things")
        see("See you when"); rest(); picture("t10-away")
        see("Sign out")
        assertTrue("this phone keeps what Beetle gave it", !Beetle.prefs.ageKept.isNullOrBlank())
        Beetle.prefs.ageKept = null
    }

    @Test fun `an account that is paused, closed or leaving says why, and what can be done`() {
        at("c:dev", "paused")
        see("paused"); rest(); picture("t11-paused")
        put("closed"); compose.runOnUiThread { Trust.now.heard("trust") }; see("closed"); rest(); picture("t12-closed")
        put("leaving"); compose.runOnUiThread { Trust.now.heard("trust") }; see("Keep"); rest(); picture("t13-leaving")
        see("Keep").performClick()
        until { Beetle.repo.me.value?.trust?.must == false }
        see("Accounts, settings, sign out")
    }

    @Test fun `their data, who is blocked, and the rules are in Settings`() {
        at("c:dev", "ok")
        see("Accounts, settings, sign out")
        go("settings/data"); see("copy"); rest(); picture("t20-data")
        see("Delete").performScrollTo().performClick(); rest(); picture("t21-leave")
        back(); rest(300)
        go("settings/blocked"); rest(); picture("t22-blocked")
        go("settings/rules"); see("What you reported"); rest(); picture("t23-rules")
        go("settings/privacy"); rest(); picture("t24-privacy")
        go("settings"); rest(300); see("Rules and reports").performScrollTo(); rest(200); picture("t25-settings")
    }

    @Test fun `somebody is reported, and blocked, and written to again`() {
        at("c:dev.acme", "ok")
        see("Ana Ruiz").performClick(); rest(); picture("t30-chat")
        see("Ana Ruiz").performClick(); see("Report").performScrollTo(); rest(300); picture("t31-person")
        see("Report").performClick(); see("Scam"); rest(300); picture("t32-kinds")
        see("Scam").performClick(); see("This is what"); rest(300); picture("t33-sent")
        see(hasText("Send").and(hasClickAction())).assertIsEnabled()       // this kind needs no words
        see(hasText("Send").and(hasClickAction())).performScrollTo().performClick()
        see("Thank"); rest(300); picture("t34-thanks")
        see(hasText("Block", substring = true).and(hasClickAction()), last = true).performClick()
        rest(500); picture("t35-block")
        see(hasText("Block", substring = true).and(hasClickAction()), last = true).performClick()
        until { Trust.now.blocks?.items?.size == 1 }
        rest(500); picture("t36-blocked")
        back(); rest(500); picture("t37-chat")
        see(hasText("Unblock", substring = true).and(hasClickAction()))
        back(); rest(500); picture("t38-list")
        val id = Trust.now.blocks!!.items.single().id
        ask("DELETE", "/api/blocks/$id", sid = Beetle.store.current!!.sid)
        until { Trust.now.blocks?.items?.isEmpty() == true }
    }

    @Test fun `a report of something else asks for words, and waits for them`() {
        at("c:dev.acme", "ok")
        val own = "Tell us what’s wrong"
        val send = hasText("Send").and(hasClickAction())
        see("Ana Ruiz").performClick()
        see("polish it today").performTouchInput { longClick() }
        see("Report").performScrollTo().performClick()
        see("Something else").performScrollTo().performClick(); see("This is what"); rest(300)
        see(field(own)).performScrollTo(); see(send).performScrollTo().assertIsNotEnabled(); picture("t39-words")
        see(field(own)).performTextInput("   "); see(send).assertIsNotEnabled()
        see(isToggleable()).performScrollTo().performClick()
        until { compose.onAllNodes(hasText("polish it today", substring = true)).fetchSemanticsNodes().size == 1 }; rest(300)      // only in the chat behind: it is left out, and the field stays
        see(field(own)).performScrollTo().performTextClearance()
        see(field(own)).performTextInput("It pretends to be our bank."); see(send).performScrollTo().assertIsEnabled().performClick()
        see("Thank")
    }

    @Test fun `AI stands beside silicons that others made, not in the list and not on their own`() {
        at("c:dev.acme", "ok")
        see("Atlas"); rest()
        assertEquals(0, compose.onAllNodes(hasText("AI")).fetchSemanticsNodes().size)
        see("Atlas").performClick(); see(hasText("AI")); rest(300); picture("t40-ai")
        back(); rest(500)
        see("Pebble").performClick(); rest()
        assertEquals("they made this one", 0, compose.onAllNodes(hasText("AI")).fetchSemanticsNodes().size)
    }
}
