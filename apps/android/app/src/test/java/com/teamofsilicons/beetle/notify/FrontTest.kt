package com.teamofsilicons.beetle.notify

import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Test

/** Several windows of Beetle's can be alive; a chat is read only in the one they use. */
class FrontTest {
    private val front = Front()
    private val app = Any()
    private val bubble = Any()

    @Test fun `a bubble over the app takes the front from it, and gives it back`() {
        front.said(app, true)
        assertSame(app, front.window.value)
        front.said(app, false); front.said(bubble, true)
        assertSame(bubble, front.window.value)
        front.said(bubble, false); front.said(app, true)
        assertSame(app, front.window.value)
    }

    @Test fun `the next window can say so before the last one has let go`() {
        front.said(app, true)
        front.said(bubble, true); front.said(app, false)
        assertSame(bubble, front.window.value)
    }

    @Test fun `beside another app in use, none of Beetle's is in front`() {
        front.said(app, true)
        front.said(app, false)
        assertNull(front.window.value)
    }

    @Test fun `a window put away later does not take the front from the one in use`() {
        front.said(bubble, true); front.said(app, true)
        front.said(bubble, false)
        assertSame(app, front.window.value)
    }
}
