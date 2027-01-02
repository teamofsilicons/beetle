package com.teamofsilicons.beetle.ui

import android.app.Application
import android.view.KeyEvent
import androidx.activity.ComponentActivity
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** With a document beside the chat, Esc belongs to whichever of the two has the cursor. */
@RunWith(RobolectricTestRunner::class)
@Config(application = Application::class, sdk = [35])
class EscInADocumentTest {
    private val esc = KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_ESCAPE)

    @Test fun `Esc goes to the document only while the cursor is in it`() {
        val window = Robolectric.buildActivity(ComponentActivity::class.java).setup().get()
        var inPage = true   // (a web page takes no focus on the JVM)
        val escs = Escs(window, leaves = false) { inPage }
        var closed = 0
        escs.add { closed++; true }

        escs.document = true
        assertFalse("left to the document", escs.key(esc)); assertEquals(0, closed)
        inPage = false
        assertTrue("taken by the chat", escs.key(esc)); assertEquals(1, closed)
        // A page that isn't a document, as Home: Esc closes it.
        escs.document = false; inPage = true
        assertTrue(escs.key(esc)); assertEquals(2, closed)
    }
}
