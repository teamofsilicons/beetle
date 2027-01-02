package com.teamofsilicons.beetle.count

import android.app.Application
import android.content.Intent
import android.net.Uri

import androidx.compose.ui.test.hasContentDescription

import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import com.teamofsilicons.beetle.MainActivity
import com.teamofsilicons.beetle.RealApp
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * The card about counting, in the real app. Beetle's answers about it come from `node test/standins/measure.js --port 4977 --beetle
 * http://127.0.0.1:4940`, in front of the stand-in of the others: BEETLE_MEASURE=http://127.0.0.1:4977.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(application = Application::class, sdk = [35], qualifiers = "w411dp-h850dp-xhdpi")
class CountTest : RealApp() {
    override val at: String? = System.getenv("BEETLE_MEASURE")
    private fun be(kind: String) = ask("POST", "/standin/as", """{"as":"$kind"}""")
    private fun privacy() { window.onActivity { a -> MainActivity::class.java.getDeclaredMethod("onNewIntent", Intent::class.java).apply { isAccessible = true }.invoke(a, Intent(Intent.ACTION_VIEW, Uri.parse("beetle://settings/privacy"))) }; rest(600) }

    @Test fun `it asks first, and a yes counts by names alone`() {
        be("ask"); open("c:dev"); see("Scout")
        until { Count.now.now?.card == "ask" }
        val w = Count.now.now!!.text.card!!
        see(w.title); rest(); picture("c1-ask")
        assertTrue("nothing is counted before", !Count.now.now!!.counting)
        see(hasContentDescription(w.spoken.yes)).performClick()
        see(w.said.yes); rest(300); picture("c2-yes")
        until { Count.now.now?.counting == true }
        see("Scout").performClick(); rest(1500); back(); rest(500)
        Count.now.send()
        var said = ""
        until(20) { said = ask("GET", "/standin").toString(); "\"list\"" in said || "chat" in said }
        for (no in listOf("Scout", "s:scout", "c:dev", "Dev Marlow")) assertTrue("$no went out: $said", no !in said.substringAfter("\"took\""))
        privacy(); picture("c3-settings")
        val s = Count.now.now!!.text.settings!!
        see(s.remove.title).performScrollTo().performClick(); rest(300); picture("c4-remove")
    }

    @Test fun `a no is a no`() {
        be("ask"); open("c:dev"); see("Scout")
        until { Count.now.now?.card == "ask" }
        val w = Count.now.now!!.text.card!!
        see(hasContentDescription(w.spoken.no)).performClick()
        see(w.said.no); rest(300); picture("c5-no")
        assertTrue(!Count.now.now!!.counting && Count.now.now!!.card == null)
    }

    @Test fun `where it only tells, it counts from when it was seen`() {
        be("tell"); open("c:dev"); see("Scout")
        until { Count.now.now?.card == "tell" }
        compose.runOnUiThread { com.teamofsilicons.beetle.Beetle.inFront = true }
        rest(); picture("c6-tell")
        until(20) { Count.now.now?.counting == true }
    }

    @Test fun `an organization that turned it off says so`() {
        be("organization"); open("c:dev"); see("Scout"); privacy(); picture("c7-organization")
        assertTrue(Count.now.now?.counting == false)
    }
}
