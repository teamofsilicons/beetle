package com.teamofsilicons.beetle.org

import android.app.Application
import android.content.Intent
import android.net.Uri
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isEnabled
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import com.teamofsilicons.beetle.MainActivity
import com.teamofsilicons.beetle.RealApp
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** An organization's pages, in the real app with a real Beetle behind it (see RealApp): what its owner does there, and what a member sees of it. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(application = Application::class, sdk = [35], qualifiers = "w411dp-h1400dp-xhdpi")
class RunningItTest : RealApp() {
    private fun go(address: String) {
        window.onActivity { a -> MainActivity::class.java.getDeclaredMethod("onNewIntent", Intent::class.java).apply { isAccessible = true }.invoke(a, Intent(Intent.ACTION_VIEW, Uri.parse("beetle://$address"))) }
        rest(300)
    }
    /** A page of the organization, with something on it that only comes with its answer. All of them are looked at before one that failed is said. */
    private val wrong = ArrayList<String>()
    private fun page(part: String, says: String, name: String) {
        go("settings/org-$part".removeSuffix("-"))
        try { see(says) } catch (e: AssertionError) { wrong += "$part: ${e.message}" }
        rest(600)
        picture(name)
    }

    @Test fun `its owner looks at every page`() {
        open("c:dev.acme")
        see("Atlas")
        go("settings"); see("Invitations and links"); rest(); picture("r00-settings")
        go("settings/org"); see("Members"); rest(); picture("r01-overview")
        page("profile", "Organization id", "r02-profile")
        page("members", "Omar Haddad", "r03-members")
        page("teams", "Operations", "r04-teams")
        page("invites", "kim@example.com", "r05-invites")
        page("silicons", "Atlas", "r06-silicons")
        page("home", "Operations", "r07-rights")
        page("guests", "Sam Okoye", "r08-guests")
        page("activity", "not what was said", "r09-activity")
        page("security", "Ana Ruiz", "r10-security")
        page("owners", "Omar Haddad", "r11-owners")
        page("leave", "Leave", "r12-leave")
        go("settings/privacy"); rest(); picture("r13-privacy")
        go("settings/org-members")
        see("Bo Chen").performClick(); see("Last 30 days"); rest(); picture("r14-member")
        go("settings/org-teams")
        see("Support").performClick(); see("Answers customers."); rest(); picture("r15-team")
        assertTrue(wrong.joinToString("\n"), wrong.isEmpty())
    }

    @Test fun `who can use a silicon is changed, and taken back`() {
        open("c:dev.acme")
        see("Atlas")
        see("Atlas").performClick()
        see("Message Atlas"); see("Atlas").performClick()
        see("Who can use it"); rest(); picture("r20-silicon")
        see("Who can use it").performClick()
        see("Only who I choose"); rest(); picture("r21-who")
        see("Everyone in Acme").performClick()
        see("Saved."); rest(400); picture("r22-saved")
        see("Undo").performClick()
        see("any more")
        rest(); picture("r23-undone")
    }

    @Test fun `a member sees what is theirs, and nothing to change`() {
        open("c:theo.acme")
        see("Accounts, settings, sign out")
        go("settings"); see("Members"); rest(); picture("r30-settings")
        gone("Security"); gone("Guests")
        page("", "Members", "r31-overview")
        page("members", "Ana Ruiz", "r32-members")
        page("silicons", "Ask for one", "r33-silicons")
        page("teams", "Support", "r34-teams")
        go("settings/privacy"); see("They don’t see your messages"); rest(); picture("r35-privacy")
        // One that isn't there for them doesn't open by its address either.
        go("settings/org-security"); rest(); picture("r36-security")
        assertTrue(wrong.joinToString("\n"), wrong.isEmpty())
    }

    @Test fun `somebody is made an admin, and a team is made`() {
        open("c:dev.acme")
        see("Atlas")
        go("settings/org-members"); see("Bo Chen").performClick()
        see("Role").performClick(); rest(400); picture("r40-role")
        go("settings/org-teams"); see("New team").performClick(); rest(400)
        see(hasSetTextAction().and(hasContentDescription("Name"))).performTextInput("Research")
        rest(400); picture("r41-team")
        see(hasText("Make team").and(isEnabled())).performScrollTo().performClick()
        see("Research"); rest(); picture("r42-made")
    }
}
