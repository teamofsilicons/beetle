package com.teamofsilicons.beetle.org

import android.app.Application
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isEnabled
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTextReplacement
import com.teamofsilicons.beetle.RealApp
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** The first time in Beetle, in the real app with a real Beetle behind it (see RealApp). */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(application = Application::class, sdk = [35], qualifiers = "w411dp-h850dp-xhdpi")
class FirstTimeTest : RealApp() {
    private fun field(name: String) = hasSetTextAction().and(hasContentDescription(name))

    @Test fun `somebody new makes their own`() {
        open("c:noor")
        see("How will you use Beetle?"); rest()
        picture("f1-choose")
        see("Individual").performClick()
        see("Make your first silicon"); rest()
        picture("f2-first")
        see("Make a silicon").performClick()
        see("Connect at least one."); rest()
        picture("f3-home")
        see("Make my Home").assertIsNotEnabled()
        back()
        see("Make your first silicon")
    }

    @Test fun `somebody new makes an organization, opens it and invites`() {
        val id = "zeta" + System.nanoTime().toString().takeLast(5)
        val all = open("c:kim")
        see("How will you use Beetle?")
        see("Organization").performClick()
        // (Kim was invited somewhere, so there is something to choose from first.)
        see("Your organizations"); rest()
        picture("f4-yours")
        see("Make a new organization").performClick()
        see(field("Name")).performTextInput("Zeta Works")
        see("zeta-works is free"); rest()
        picture("f5-details")
        see(field("Organization id")).performTextReplacement("acme")
        see("acme is taken"); rest()
        picture("f6-taken")
        see(field("Organization id")).performTextReplacement(id)
        see("$id is free")
        see(hasText("Next").and(isEnabled())).performClick()
        see("They belong to Zeta Works, not to you."); rest()
        picture("f7-look")
        see(hasText("Make Zeta Works")).performClick()
        see("Zeta Works is ready"); rest()
        picture("f8-ready")
        see("Continue").performClick()
        val page = chooseThere("c:kim.$id")
        assertTrue(page, "add=1" in page && "want=c%3Akim.$id" in page)
        see("Who else is in Zeta Works?"); rest()
        assertEquals("c:kim.$id", all.now.value.id)
        see(field("Email or id")).performTextInput("bea@example.com")
        rest()
        picture("f9-invite")
        see(hasText("Send")).performClick()
        see("bea.$id"); see("Copy link"); rest()
        picture("f10-sent")
        see("With a link").performClick(); rest()
        picture("f11-link")
        see("Make link").performClick()
        see("QR code").performClick(); rest()
        picture("f12-made")
        see("Done").performClick()
        see("Make Zeta Works’s first silicon"); rest()
        picture("f13-first")
        see("Make a silicon").performClick()
        see("Make Zeta Works’s Home"); rest()
        picture("f14-home")
        back(); back()
        // Their own one is there, never asked for: it isn't a Beetle of its own.
        assertEquals(1, all.rows().size)
    }

    @Test fun `an invitation is joined`() {
        val all = open("c:lee")
        // Somebody who already uses Beetle finds it in their menu, and nothing in their way.
        see("Make your first silicon")
        see("Accounts, settings, sign out").performClick()
        see("Acme invited you"); rest()
        picture("f15-invited")
        see("Acme invited you").performClick()
        see("When and how much, not what."); rest()
        picture("f16-join")
        see(hasText("Join ", substring = true).and(isEnabled()), last = true).performClick()
        see("on the next page to open it"); rest()
        picture("f17-in")
        see("Continue").performClick()
        chooseThere(all.device.value!!.orgs.first().account.id)
        see("These silicons are for you."); rest()
        picture("f18-hello")
        see("OK").performClick()
        rest()
        picture("f19-there")
    }
}
