package com.teamofsilicons.beetle.today

import android.app.Application
import android.content.Intent
import android.net.Uri
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.MainActivity
import com.teamofsilicons.beetle.RealApp
import com.teamofsilicons.beetle.data.BeetleJson
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** What Beetle wears on a day that is celebrated, in the real app (see RealApp). */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(application = Application::class, sdk = [35], qualifiers = "w411dp-h850dp-xhdpi")
class TodayTest : RealApp() {
    private fun day(d: String, country: String = "IN") = ask("GET", "/api/dev/today?day=$d&in=$country")
    @After fun today() { ask("GET", "/api/dev/today") }
    private fun sid() = Beetle.accounts.now.value.store.current!!.sid
    private fun settings() {
        window.onActivity { a -> MainActivity::class.java.getDeclaredMethod("onNewIntent", Intent::class.java).apply { isAccessible = true }.invoke(a, Intent(Intent.ACTION_VIEW, Uri.parse("beetle://settings/general"))) }
        rest(300)
    }

    @Test fun `on a phone the lights are up at once, and the picture comes while nobody looks`() {
        ask("PUT", "/api/celebrations", """{"show":"here"}""", signIns("c:dev").first().sid)
        day("2027-10-29")
        open("c:dev")
        see("Scout")
        until { Today.now.now?.look != null }
        rest(1200); picture("d1-first")
        assertNull("the list isn't pushed down while it is looked at", Today.now.row)
        see("Scout").performClick(); rest(600); back()
        see("Happy Diwali, Dev"); rest(1200); picture("d2-row")
        see("Close: Happy Diwali").performClick()
        gone("Happy Diwali, Dev"); rest(500); picture("d3-closed")
        until { ask("GET", "/api/today?zone=Asia/Kolkata", sid = sid())["look"].toString() == "null" }
    }

    @Test fun `an organization keeps its name, and its colours go with the lights`() {
        ask("PUT", "/api/celebrations", """{"show":"here"}""", signIns("c:dev.acme").first().sid)
        day("2028-01-01")
        open("c:dev.acme")
        see("Atlas"); until { Today.now.now?.look != null }
        rest(1500); picture("d4-org")
        see("Acme")
    }

    @Test @Config(qualifiers = "w1100dp-h760dp-land-xhdpi") fun `beside the chats the page has the picture, until it is switched off`() {
        ask("PUT", "/api/celebrations", """{"show":"here"}""", signIns("c:dev").first().sid)
        day("2027-12-25", "US")
        open("c:dev")
        see("Scout"); see("Dev"); until { Today.now.shown > 0 }
        rest(1500); picture("d5-tablet")
        settings(); see("Celebrations").performScrollTo(); rest(); picture("d6-settings")
        see(hasText("Off").and(hasClickAction())).performClick()
        until { Today.now.now?.look == null }
        back(); rest(700); back(); rest(700); see("Pick a chat"); rest(500); picture("d7-off")
    }

    @Test fun `a birthday is pressed, and asked for without a year`() {
        val sid = signIns("c:dev").first().sid
        ask("PUT", "/api/celebrations", """{"birthday":true}""", sid)
        ask("PUT", "/api/celebrations", """{"day":"10-30"}""", sid)
        day("2027-10-30")
        open("c:dev")
        until { Today.now.now?.thing?.kind == "birthday" }
        settings(); see("Celebrate my birthday").performScrollTo(); rest(); picture("d8-birthday")
        see("30"); back(); rest(700); back(); rest(700)
        see("Close:"); rest(); picture("d9-cake")
        val t = Today.now.row!!
        see(hasContentDescription(t.alt)).performClick()
        see(hasContentDescription(t.press!!.alt)); rest(); picture("d10-out")
        settings(); see(hasContentDescription("Celebrate my birthday")).performScrollTo().performClick()
        rest(); ask("GET", "/api/celebrations", sid = sid).let { assertEquals("null", BeetleJson.parseToJsonElement(it["birthday"].toString()).let { b -> (b as kotlinx.serialization.json.JsonObject)["day"].toString() }) }
        see(hasContentDescription("Celebrate my birthday")).performScrollTo().performClick(); rest(); picture("d11-add")
    }

    @Test fun `what it doesn't know is left out`() {
        val d = BeetleJson.decodeFromString(DayHere.serializer(), """{"day":"2030-01-01","again_in":5,"new":1,"look":{"pictures":{"garland":null,"hat":{}},"wash":null,"opening":{"words":"Hi","moves":"spin","shapes":["cube"],"colours":["red"]}},"place":[{"kind":"news","id":"n"},{"kind":"celebration","id":"c","title":"Hi","picture":{"png":"/x.png","width":320,"height":180}}]}""")
        assertEquals("c", d.thing?.id)
        assertNotNull(d.look)
        assertNull(colourOf("red"))
        assertEquals(29, daysIn(2))
    }
}
