package com.teamofsilicons.beetle.data

import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Test

/** Turns that only worked are one line: the same rule, with the same cases, as the web's (test/timeline.test.js). */
class WorkRunsTest {
    private fun worked(id: String, ms: Long? = 20000, steps: Int = 1) = Entry(id = id, role = "silicon", ms = ms, steps = List(steps) { Step(id = "s$it", kind = "tool", label = "Ran tests") })
    private fun runs(vararg list: Entry): List<String> {
        val out = ArrayList<MutableList<Entry>>()
        for (e in list) if (out.isNotEmpty() && WorkRuns.together(out.last().last(), e)) out.last().add(e) else out.add(mutableListOf(e))
        return out.map { r -> r.joinToString("+") { it.id } }
    }
    private fun words(vararg ms: Long?) = WorkRuns.words(ms.map { worked("t", it) })

    @Test fun turnsThatOnlyWorkedAreOneLine() {
        assertEquals(listOf("a+b+c"), runs(worked("a"), worked("b"), worked("c")))
        assertEquals(listOf("a"), runs(worked("a")))
    }

    @Test fun whatIsSaidBetweenKeepsThemApart() {
        assertEquals(listOf("a+b", "u", "c+d"), runs(worked("a"), worked("b"), Entry(id = "u", role = "user", text = "Hi"), worked("c"), worked("d")))
        assertEquals(listOf("a", "s", "b"), runs(worked("a"), worked("s").copy(text = "Done."), worked("b")))
        assertEquals(listOf("a", "f", "b"), runs(worked("a"), worked("f").copy(attachments = listOf(Attachment(kind = "file", name = "plan.pdf"))), worked("b")))
        assertEquals(listOf("a", "k", "b"), runs(worked("a"), Entry(id = "k", role = "call"), worked("b")))
        assertEquals(listOf("a", "n", "b"), runs(worked("a"), Entry(id = "n", role = "divider"), worked("b")))
    }

    @Test fun aTurnThatFailedOrWasStoppedIsSeenOnItsOwn() {
        assertEquals(listOf("a", "x", "b+c"), runs(worked("a"), worked("x").copy(error = JsonPrimitive("No room left")), worked("b"), worked("c")))
        assertEquals(listOf("a", "x", "b"), runs(worked("a"), worked("x").copy(stopReason = "cancelled"), worked("b")))
        assertEquals(listOf("a+b"), runs(worked("a").copy(stopReason = "end_turn"), worked("b")))
    }

    @Test fun inAGroupOnlyTurnsOfTheSameSiliconGoTogether() {
        val (nova, sol) = Who(id = "si:nova") to Who(id = "si:sol")
        assertEquals(listOf("a+b", "c", "d"), runs(worked("a").copy(from = nova), worked("b").copy(from = nova), worked("c").copy(from = sol), worked("d").copy(from = nova)))
    }

    @Test fun theLineSaysTheTimeAndTheStepsOfAllOfThem() {
        assertEquals("Worked 16s · 2 steps", WorkRuns.words(listOf(worked("a", 16000, 2))))
        assertEquals("Worked 1s · 1 step", words(400))
        assertEquals("Worked 6 min · 2 steps", words(200000, 160000))
        assertEquals("Worked 59s · 1 step", words(59400))
        assertEquals("Worked 1 min · 1 step", words(59600))
        assertEquals("Worked 2 min · 1 step", words(90000))
        assertEquals("Worked 1 h · 1 step", words(3599000))
        assertEquals("Worked 1 h 5 min · 2 steps", words(3600000, 300000))
        assertEquals("Worked · 2 steps", words(null, null))
        assertEquals("Worked 30s · 2 steps", words(null, 30000))
    }
}
