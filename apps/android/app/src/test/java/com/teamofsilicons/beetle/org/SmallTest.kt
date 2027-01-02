package com.teamofsilicons.beetle.org

import android.app.Application
import android.content.Intent
import android.net.Uri
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import com.teamofsilicons.beetle.MainActivity
import com.teamofsilicons.beetle.RealApp
import org.junit.After
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** The new pages where there is least room: a small phone with large text, and a tablet (see RealApp). What has to be pressed can be reached. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(application = Application::class, sdk = [35], qualifiers = "w320dp-h568dp-xhdpi")
class SmallTest : RealApp() {
    private var sid: String? = null
    @After fun settle() { sid?.let { ask("POST", "/api/dev/trust", """{"to":"ok"}""", it) }; ask("GET", "/api/dev/today") }
    private fun go(address: String) {
        window.onActivity { a -> MainActivity::class.java.getDeclaredMethod("onNewIntent", Intent::class.java).apply { isAccessible = true }.invoke(a, Intent(Intent.ACTION_VIEW, Uri.parse("beetle://$address"))) }
        rest(700)
    }
    private fun stand(id: String, to: String) { sid = signIns(id).first().sid; ask("POST", "/api/dev/trust", """{"to":"$to"}""", sid) }

    @Test fun `large text on a small phone, before Beetle opens`() {
        RuntimeEnvironment.setFontScale(1.8f)
        stand("c:theo", "new"); open("c:theo")
        see("When were you born?"); rest(); picture("s01-age")
        see(hasText("Continue").and(hasClickAction())).performClick(); rest(300); picture("s02-missing")
        ask("POST", "/api/dev/trust", """{"to":"terms"}""", sid); compose.runOnUiThread { com.teamofsilicons.beetle.trust.Trust.now.heard("trust") }
        see("Before you begin"); rest(); picture("s03-terms")
    }

    @Test fun `large text on a small phone, in an organization`() {
        RuntimeEnvironment.setFontScale(1.8f)
        ask("GET", "/api/dev/today?day=2027-10-29&in=IN")
        open("c:dev.acme", "c:dev")
        see("Atlas"); rest(); picture("s10-list")
        see("Accounts, settings, sign out").performClick(); rest(300); picture("s11-menu"); back(); rest(300)
        for ((n, page) in listOf("general", "notifications", "org", "org-members", "org-silicons", "org-invites", "org-security", "data", "rules", "privacy").withIndex()) { go("settings/$page"); picture("s2$n-$page") }
        repeat(4) { if (compose.onAllNodes(androidx.compose.ui.test.hasText("Settings")).fetchSemanticsNodes().isNotEmpty() || it < 2) { back(); rest(300) } }; picture("s12-list-again")
        see("Ana Ruiz").performClick(); rest(600); picture("s13-chat")
        see("Ana Ruiz").performClick(); see("Report").performScrollTo().performClick(); rest(); picture("s14-report")
    }

    @Test @Config(qualifiers = "w1100dp-h760dp-land-xhdpi") fun `a tablet`() {
        open("c:dev.acme", "c:dev")
        see("Atlas"); rest(); picture("s30-tablet")
        for ((n, page) in listOf("org", "org-members", "org-silicons", "data").withIndex()) { go("settings/$page"); picture("s3${n + 1}-$page") }
    }
}
