package com.teamofsilicons.beetle.org

import android.app.Application
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isEnabled
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.RealApp
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.After
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** People from outside an organization who talk to one of its silicons: letting them in, and coming in by a link (see RealApp). */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(application = Application::class, sdk = [35], qualifiers = "w411dp-h850dp-xhdpi")
class GuestsTest : RealApp() {
    private var owner: String? = null
    private fun link(ask: Boolean): String {
        owner = signIns("c:dev.acme").first().sid
        val got = ask("POST", "/api/silicons/atlas.acme/share", """{"action":"link","renew":true,"ask":$ask}""", owner)
        return (got["link"]?.let { l -> runCatching { l.jsonObject["url"]!!.jsonPrimitive.content }.getOrElse { l.jsonPrimitive.content } }) ?: error("no link: $got")
    }
    @After fun off() { owner?.let { ask("POST", "/api/silicons/atlas.acme/share", """{"action":"link","off":true}""", it); ask("DELETE", "/api/silicons/atlas.acme/share/guests/c:rosa", sid = it) } }
    /** Who looks after the silicon says [how] to whoever waits. */
    private fun answer(how: String) {
        val id = ask("GET", "/api/silicons/atlas.acme/share", sid = owner)["asked"]!!.jsonArray.single().jsonObject["id"]!!.jsonPrimitive.content
        ask("POST", "/api/silicons/atlas.acme/share/asked/$id", """{"answer":"$how"}""", owner).let { check("error" !in it) { "$it" } }
    }
    private fun paste(url: String) {
        see("Accounts, settings, sign out").performClick()
        see("Add an account").performClick()
        see("Join with a link").performScrollTo().performClick()
        see(hasSetTextAction().and(hasContentDescription("The link you were sent"))).performScrollTo().performTextInput(url)
    }

    @Test fun `whoever looks after a silicon lets people in from outside`() {
        open("c:dev.acme")
        see("Atlas").performClick(); rest(300); see("Atlas").performClick()
        see("Invite").performClick(); rest(); picture("h1-invite")
        back(); rest(300); see("Atlas").performClick()     // (this Back goes to the page under the sheet)
        see("Who can use it").performScrollTo().performClick(); rest(); picture("h2-who")
    }

    @Test fun `a guest comes in by a link`() {
        val url = link(false)
        open("c:rosa")
        paste(url)
        see(hasText("Accept").and(isEnabled())); rest(); picture("h3-guest")
        see(hasText("Accept").and(isEnabled())).performClick()
        until { Beetle.repo.rail.value.items.any { it.key == "s:atlas.acme" } }
        rest(); picture("h4-in")
    }

    @Test fun `a guest asks first where the link says so`() {
        val url = link(true)
        open("c:rosa")
        paste(url)
        see(hasText("Ask to be let in").and(isEnabled())); rest(); picture("h5-asks")
        see(hasText("Ask to be let in").and(isEnabled())).performClick()
        see("You asked to talk to Atlas"); rest(300); picture("h6-asked")
        answer("yes")
        compose.mainClock.advanceTimeBy(6_000)     // (the page asks again every five seconds)
        see("You can talk to Atlas"); rest(300); picture("h7-let-in")
    }

    @Test fun `a no is said until they close it, and a question can be taken back`() {
        val url = link(true)
        open("c:rosa")
        paste(url)
        see(hasText("Ask to be let in").and(isEnabled())).performClick()
        see("Take it back").performClick(); gone("You asked to talk to Atlas"); back(); rest(700)
        paste(url)
        see(hasText("Ask to be let in").and(isEnabled())).performClick()
        see("You asked to talk to Atlas")
        answer("no"); compose.mainClock.advanceTimeBy(6_000)
        see("You can’t talk to Atlas"); rest(300); picture("h8-no")
        see("OK").performClick(); gone("You can’t talk to Atlas"); back(); rest(700)
        paste(url)
        see(hasText("Ask to be let in").and(isEnabled()))
    }
}
