package com.teamofsilicons.beetle.org

import android.app.Application
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isEnabled
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import com.teamofsilicons.beetle.RealApp
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** Coming into an organization by a link, what one may only ask for, and "Add an account" (see RealApp). */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(application = Application::class, sdk = [35], qualifiers = "w411dp-h850dp-xhdpi")
class ComingInTest : RealApp() {
    private fun field(name: String) = hasSetTextAction().and(hasContentDescription(name))
    /** Acme's links, by their state. */
    private fun links(): Map<String, String> {
        val dev = signIns("c:dev.acme").first()
        return ask("GET", "/api/org/invites", sid = dev.sid)["links"]!!.jsonArray.map { it.jsonObject }.associate {
            val asks = it["ask"]?.jsonPrimitive?.content == "true"
            (if (asks) "asks" else it["state"]!!.jsonPrimitive.content) to it["url"]!!.jsonPrimitive.content
        }
    }
    private fun paste(url: String) {
        see("Accounts, settings, sign out").performClick()
        see("Add an account").performClick()
        see("Join with a link").performScrollTo().performClick()
        see(field("The link you were sent")).performScrollTo().performTextInput(url)
    }

    @Test fun `a link whose admins are asked first`() {
        val urls = links()
        // (What an earlier run asked and left is taken back first.)
        ask("DELETE", "/api/org-links/${urls.getValue("asks").substringAfterLast('/')}/join", sid = signIns("c:sam").first().sid)
        open("c:sam")
        paste(urls.getValue("asks"))
        see("sam is free"); rest()
        picture("g1-asks")
        see(hasText("Ask to join", substring = true).and(isEnabled())).performClick()
        see("Take it back"); rest()
        picture("g2-asked")
        see("Take it back").performClick(); gone("You asked to join")
    }

    @Test fun `a link that has ended says so`() {
        val urls = links()
        open("c:sam")
        paste(urls.entries.first { it.key !in listOf("on", "asks") }.value)
        see("link"); rest()
        picture("g3-over")
    }

    @Test @Config(qualifiers = "w320dp-h568dp-xhdpi") fun `who may only ask for a silicon asks for one, on a small phone with large text`() {
        RuntimeEnvironment.setFontScale(1.3f)
        open("c:theo.acme")
        see("New"); rest()
        picture("g4-theo")
        see(hasContentDescription("New", substring = true)).performClick(); rest()
        picture("g5-plus")
        see("Ask for a silicon").performClick()
        see(field("Name")).performTextInput("Scribe")
        see(field("What should it do?")).performScrollTo().performTextInput("Writes down what customers ask, every evening."); rest()
        picture("g5b-ask")
        see(hasText("Ask").and(isEnabled())).performClick()
        see("You asked for Scribe"); rest()
        picture("g5c-asked")
    }

    @Test @Config(qualifiers = "w320dp-h568dp-xhdpi") fun `the first pages on a small phone with large text`() {
        RuntimeEnvironment.setFontScale(1.3f)
        open("c:noor")
        rest(1500)
        picture("g6-small")
    }

    @Test @Config(qualifiers = "w1100dp-h800dp-land-mdpi") fun `a tablet, with several accounts and an invitation`() {
        open("c:dev", "c:dev.acme")
        see("Accounts, settings, sign out").performClick()
        see("Add an account").performClick()
        see("Initech invited you"); rest()
        picture("g7-add")
        see("Make a new organization").performClick()
        see("Your handle"); rest()
        picture("g8-make")
        see("Next").assertIsNotEnabled()
    }
}
