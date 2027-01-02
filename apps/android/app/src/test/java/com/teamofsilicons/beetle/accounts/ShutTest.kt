package com.teamofsilicons.beetle.accounts

import android.app.Application
import android.app.NotificationManager
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import com.teamofsilicons.beetle.RealApp
import com.teamofsilicons.beetle.data.Accounts
import com.teamofsilicons.beetle.org.OrgNews
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** An organization that lets Beetle in no more, and how loud each account is, in the real app (see RealApp). */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(application = Application::class, sdk = [35], qualifiers = "w411dp-h850dp-xhdpi")
class ShutTest : RealApp() {
    private var sid: String? = null
    private fun blocks(on: Boolean) = ask("POST", "/api/dev/orgs", """{"blocked":${if (on) "\"dm\"" else "false"}}""", sid)
    @After fun open() { if (sid != null) blocks(false) }
    private fun Accounts.acme() = of("c:dev.acme")!!

    @Test fun `the only account waits, and goes on by itself when it is allowed`() {
        val all = open("c:dev.acme")
        see("Atlas")
        sid = all.acme().store.current!!.sid
        blocks(true)
        see("Beetle can’t open Acme yet"); see("Silicon DM"); rest(); picture("b00-shut")
        assertEquals("the sign-in stays", sid, all.acme().store.current?.sid)
        see("Try again").performClick(); see("still hasn’t allowed it"); picture("b01-still")
        blocks(false)
        see("Try again").performClick()
        see("Atlas"); rest(); picture("b02-open")
        assertNull(all.acme().shut.value)
    }

    @Test fun `with another account here that one goes on, and the row says why`() {
        val all = open("c:dev.acme", "c:dev")
        see("Atlas")
        sid = all.acme().store.current!!.sid
        all.acme().let { s -> s.inside { s.notifier.org("asked", OrgNews("Kim asks", "Hi"), "/#/org/invites", 1, false) } }
        val up = { shadowOf(RuntimeEnvironment.getApplication().getSystemService(NotificationManager::class.java)).allNotifications.size }
        blocks(true)
        see("Beetle can’t open Acme yet"); rest(300); picture("b10-said")
        assertEquals("c:dev", all.now.value.id)
        assertEquals("nothing of it stays in the shade", 0, up())
        see("Use this account").performClick(); see("Scout")
        see("Accounts, settings, sign out").performClick(); see("Not allowed by its organization"); rest(300); picture("b11-row")
        see("Not allowed by its organization").performClick(); see("Try again"); rest(300); picture("b12-about")
        blocks(false)
        see("Try again").performClick()
        see("Atlas")
        assertEquals("c:dev.acme", all.now.value.id)
        assertEquals(2, all.all.value.size)
    }

    @Test fun `each account is as loud as they say`() {
        for (s in signIns("c:dev.acme", "c:dev")) ask("PUT", "/api/notify", """{"quiet":null,"mute":null}""", s.sid)
        val all = open("c:dev.acme", "c:dev")
        see("Atlas")
        compose.runOnUiThread { all.now.value.let { s -> com.teamofsilicons.beetle.Beetle.front.show(s) } }
        window.onActivity { a -> com.teamofsilicons.beetle.MainActivity::class.java.getDeclaredMethod("onNewIntent", android.content.Intent::class.java).apply { isAccessible = true }.invoke(a, android.content.Intent(android.content.Intent.ACTION_VIEW, android.net.Uri.parse("beetle://settings/notifications"))) }
        see("Mute Acme"); rest(); picture("b20-loud")
        see(hasText("Quiet hours", substring = true).and(hasClickAction()).or(androidx.compose.ui.test.hasContentDescription("Quiet hours", substring = true))).performScrollTo().performClick()
        until { all.acme().loudness.now.value?.quiet != null }
        see("Days"); rest(); picture("b21-quiet")
        until { ask("GET", "/api/notify", sid = all.acme().store.current!!.sid)["quiet"].toString() != "null" }
        see("Your other accounts").performScrollTo(); see("Tells you everything").performScrollTo().performClick()
        see("on every device you use it on"); rest(300); picture("b22-other")
        assertNotNull(all.acme().prefs.loud)
        assertTrue(all.of("c:dev")!!.loudness.now.value?.quiet == null)
    }
}
