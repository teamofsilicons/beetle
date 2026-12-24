package com.teamofsilicons.beetle.ui.chat

import com.teamofsilicons.beetle.data.Live
import com.teamofsilicons.beetle.data.Step
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** The few words under a working silicon's dots, as the web chat says them (web/tab/tab.js updateLive). */
class LiveLabelTest {
    // A thought stays "in_progress" on the phone: Beetle only says it is over when the turn ends.
    private val think = Step(id = "a", kind = "think", label = "Thinking", status = "in_progress")
    private val read = Step(id = "t1", kind = "read", label = "Reading genes/guide.md", status = "completed")
    private val edit = Step(id = "t3", kind = "edit", label = "Editing memories/people.md", status = "in_progress")

    @Test fun `nothing before the first step`() {
        assertNull(liveLabel(Live(id = "t")))
        assertNull(liveLabel(Live(id = "t", text = "Hello")))
    }

    @Test fun `the newest step is the one on the go`() {
        assertEquals("Thinking…", liveLabel(Live(steps = listOf(think))))
        assertEquals("Editing memories/people.md…", liveLabel(Live(steps = listOf(think, read, edit))))
        // Also when it is finished and the thought before it never was.
        assertEquals("Reading genes/guide.md…", liveLabel(Live(steps = listOf(think, read))))
    }

    @Test fun `once it writes, the words say how much it took`() {
        assertEquals("Working · 3 steps", liveLabel(Live(steps = listOf(think, read, edit), text = "(no ")))
        assertEquals("Working · 1 step", liveLabel(Live(steps = listOf(think), text = "Hi")))
    }

    @Test fun `a label never ends in two sets of dots`() {
        assertEquals("Planning…", liveLabel(Live(steps = listOf(Step(id = "p", kind = "plan", label = "Planning… "))))  )
        assertEquals("Looking for an app: notes…", liveLabel(Live(steps = listOf(Step(id = "x", label = "Looking for an app: notes.")))))
        assertEquals("search…", liveLabel(Live(steps = listOf(Step(id = "x", kind = "search")))))
        assertEquals("Working…", liveLabel(Live(steps = listOf(Step(id = "x")))))
    }
}
