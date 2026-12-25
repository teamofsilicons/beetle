package com.teamofsilicons.beetle.data

import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class MindsTest {
    private val who = Part("prompts/silicon.md", "file", "prompts/silicon.md")
    private val talk = Part("prompts/intuit.md", "file", "prompts/intuit.md")
    private val bp = Blueprint(
        minds = listOf(MindDna("intuit", "fast", listOf(who, talk)), MindDna("worker", "code", listOf(who))),
        files = listOf(MindFile("prompts/silicon.md", "prompt", listOf("intuit", "worker"), "You are a silicon.\nBe kind."), MindFile("prompts/intuit.md", "prompt", listOf("intuit"), "Talk.")),
        genes = listOf(MindGene("beetle:careful", "Careful hands"), MindGene("beetle:guide", "Guide", default = true)),
        apps = BlueprintApps(listOf("dm", "ring", "briefcase"), listOf("write", "present")),
    )
    private fun follower(handle: String, kind: String?, follows: Boolean) = Follower(handle, "si:$handle", minds = listOf(FollowMind("intuit", kind, follows = follows)))

    @Test fun `an untouched form sends nothing extra`() {
        assertNull(Setup().wire())
        assertNull(Setup().model("intuit", "fast", bp).wire())
        assertNull(Setup().apps(listOf("present", "write"), bp).wire())
    }

    @Test fun `only what differs is sent, and putting it back takes it out again`() {
        val s = Setup().model("intuit", "claude/opus", bp).options("intuit", ModelOptions("high", false))
        assertEquals("""{"minds":{"intuit":{"model":"claude/opus","modelOptions":{"effort":"high","fastMode":false}}}}""", s.wire().toString())
        assertTrue(s.modelsChanged && !s.dnaChanged)
        assertNull(s.withoutModels().wire())
        assertEquals(ModelOptions(), s.model("intuit", "gpt/sol", bp).minds["intuit"]!!.options)      // the old model's thinking isn't the new one's
    }

    @Test fun `a new file and the part that reads it go together`() {
        val e = MindEdit(mapOf("intuit" to listOf(who, talk, Part.file("prompts/tone.md"))), mapOf("prompts/tone.md" to ""))
        val s = Setup().edit(e, bp)
        assertEquals("""{"minds":{"intuit":{"dna":["prompts/silicon.md","prompts/intuit.md",{"file":"prompts/tone.md"}]}},"files":{"prompts/tone.md":""}}""", s.wire().toString())
        assertTrue(s.view(bp).mind("intuit")!!.changed)
        assertEquals(listOf("intuit"), s.view(bp).file("prompts/tone.md")!!.minds)
        assertNull(s.edit(MindEdit(mapOf("intuit" to listOf(who, talk))), bp).minds["intuit"])
        assertNull(s.withoutDna().wire())
    }

    @Test fun `text and genes back at their defaults are not a change`() {
        val s = Setup().edit(MindEdit(files = mapOf("prompts/intuit.md" to "Sing."), genes = listOf("beetle:careful", "beetle:guide")), bp)
        assertEquals("Sing.", s.view(bp).file("prompts/intuit.md")!!.text)
        assertEquals("Talk.", s.view(bp).file("prompts/intuit.md")!!.default)
        assertNull(s.edit(MindEdit(files = mapOf("prompts/intuit.md" to "Talk."), genes = listOf("beetle:guide")), bp).wire())
        // None at all is a choice of its own, not the default.
        assertEquals("""{"genes":[]}""", Setup().edit(MindEdit(genes = emptyList()), bp).wire().toString())
    }

    @Test fun `a refusal points at its part of the form`() {
        assertEquals("dna", Setup.section("intuit.dna"))
        assertEquals("dna", Setup.section("genes"))
        assertEquals("models", Setup.section("worker.model"))
        assertEquals("apps", Setup.section("apps"))
        assertNull(Setup.section(null))
        assertNull(Setup.section("handle"))
    }

    @Test fun `who a Home change reaches`() {
        val all = listOf(follower("scout", "fast", true), follower("pebble", "fast", false), follower("moss", "code", true))
        val (follow, own) = reach(all, "fast", "scout")
        assertEquals(listOf("scout"), follow.map { it.handle })
        assertEquals(listOf("pebble"), own.map { it.handle })
        // The one being changed follows from now on, whatever it had before.
        assertEquals(listOf("scout", "pebble"), reach(all, "fast", "pebble").first.map { it.handle })
    }

    @Test fun `a Home change puts the model first, keeps the rest, and can be put back`() {
        val list = HomeList("fast", "Fast", listOf("gpt/sol", "claude/haiku"), ModelOptions(fastMode = true), "r1")
        assertEquals(
            """{"lists":{"fast":{"revision":"r1","models":["claude/haiku","gpt/sol"],"options":{"effort":"low","fastMode":true}}}}""",
            list.change("claude/haiku", ModelOptions("low")).toString(),
        )
        assertEquals(listOf("gpt/sol", "claude/haiku"), list.change(null, ModelOptions("low"))["lists"]!!.jsonObject["fast"]!!.jsonObject.arr("models")!!.decode<List<String>>())
        assertEquals("""{"lists":{"fast":{"revision":"r2","models":["gpt/sol","claude/haiku"],"options":{"fastMode":true}}}}""", list.undo(list.copy(revision = "r2")).toString())
    }

    @Test fun `thinking levels are the model's own, and a kind of work gets the common ones`() {
        assertEquals(listOf("low", "ultra"), Thinking.levels(HomeModel("gpt/astra", efforts = listOf("ultra", "low"))))
        assertFalse("ultra" in Thinking.levels(null))
        assertEquals(emptyList<String>(), Thinking.levels(HomeModel("x", supportsThinking = false)))
        assertEquals("Extra high thinking · Fast mode", Thinking.summary(ModelOptions("xhigh", true)))
        assertEquals("No thinking", Thinking.summary(ModelOptions("low"), HomeModel("x", effectiveEfforts = mapOf("low" to "none"))))
        assertEquals("", Thinking.summary(ModelOptions(fastMode = false)))
        assertEquals(ModelOptions("high", true), Kind("fast", order = listOf(Stop(effort = "low", fast = true, healthy = true)), options = ModelOptions("high")).inherited)
    }

    @Test fun `parts go back as Beetle wrote them, and new ones say what they are`() {
        assertEquals("\"prompts/silicon.md\"", who.wire().toString())
        assertEquals("""{"words":"Be brief."}""", Part.words("Be brief.").wire().toString())
        assertEquals("""{"command":"date"}""", Part.command("date").wire().toString())
        assertEquals("How it talks with you", talk.title)
        assertEquals("Tone of voice", fileName("prompts/tone-of-voice.md"))
        assertEquals("prompts/tone-of-voice.md", newFilePath("  Tone of Voice! "))
        assertNull(newFilePath("!!"))
    }

    @Test fun `someone else's change to another part does not stop mine`() {
        val before = Setup().view(bp)
        val other = Setup().edit(MindEdit(files = mapOf("prompts/silicon.md" to "Else.")), bp).view(bp)
        val mine = MindEdit(files = mapOf("prompts/intuit.md" to "Sing."))
        assertEquals(mine.touches(before), mine.touches(other))
        assertFalse(MindEdit(files = mapOf("prompts/silicon.md" to "Mine.")).let { it.touches(before) == it.touches(other) })
        assertEquals("""{"files":{"prompts/intuit.md":"Sing."},"revision":"r"}""", mine.wire("r").toString())
        assertFalse(mine.wire(null).values.any { it is JsonNull })
    }

    @Test fun `lines that went and came`() {
        assertEquals(listOf(Side.Same to "a", Side.Gone to "b", Side.New to "c", Side.Same to "d"), lineDiff("a\nb\nd", "a\nc\nd"))
        assertEquals(listOf(Side.New to "x"), lineDiff("", "x"))
        assertTrue(lineDiff("a\nb", "a\nb").all { it.first == Side.Same })
    }
}
