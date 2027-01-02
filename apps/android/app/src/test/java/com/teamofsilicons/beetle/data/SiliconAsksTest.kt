package com.teamofsilicons.beetle.data

import android.app.Application
import com.teamofsilicons.beetle.accounts.Fresh
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** A silicon asks for a new silicon: what the list, the card and the create form make of it. */
@RunWith(RobolectricTestRunner::class)
@Config(application = Application::class, sdk = [35])
class SiliconAsksTest {
    @Before fun start() { Fresh.start() }

    private fun ask(id: String, state: String = "waiting", card: Boolean = true, more: String = "") =
        """{"id":"$id","at":"2027-01-02T03:00:00.000Z","state":"$state","title":"Scout asks to make Pebble","says":"You asked me.","card":$card,"made":null,"later":{"a":1},
            "silicon":{"id":"si:scout","name":"Scout","handle":"scout","uuid":"u-1","pfp":null},"wish":{"id":"si:pebble","name":"Pebble","about":"Plans the week","why":"You asked me.","seed":"s-1","pfp":null}$more}"""
    private fun list(vararg of: String, blocked: String = "") = BeetleJson.parseToJsonElement("""{"items":[${of.joinToString(",")}],"blocked":[$blocked]}""")

    @Test fun `what waits and what has a card`() {
        SiliconAsks.took(list(ask("sr_1"), ask("sr_2", "declined", more = ""","blocked":true"""), ask("sr_3", card = false), blocked = """{"id":"si:scout","name":"Scout"}"""))
        val now = SiliconAsks.now.value
        assertEquals(listOf("sr_1", "sr_3"), now.waiting.map { it.id })
        assertEquals(listOf("sr_1", "sr_2"), now.cards("si:scout").map { it.id })
        assertTrue(now.cards("si:moss").isEmpty())
        assertEquals(listOf("Scout"), now.blocked.map { it.label })
        assertTrue(now.items[0].silicon.isSilicon)
        assertEquals("s-1", now.items[0].who.creature)
        // An answer that is no list (an older Beetle's) leaves what is there.
        SiliconAsks.took(BeetleJson.parseToJsonElement("""{"error":"no"}"""))
        SiliconAsks.took(null)
        assertEquals(3, SiliconAsks.now.value.items.size)
        SiliconAsks.forget()
        assertEquals(SiliconAsked(), SiliconAsks.now.value)
    }

    @Test fun `what came of it`() {
        fun of(s: String) = BeetleJson.decodeFromString(SiliconAsk.serializer(), s)
        val made = of(ask("sr_1", "made").replace(""""made":null""", """"made":{"handle":"pebble-2","id":"si:pebble-2","name":"Pebble"}"""))
        assertTrue(made.over && !made.waits && !made.making)
        assertEquals("pebble-2", made.made!!.handle)
        assertEquals("si:pebble-2", made.who.id)
        assertTrue(of(ask("sr_1", "making")).making)
        of(ask("sr_1", "making", more = ""","stopped":true""")).let { assertTrue(it.over && !it.making) }
    }

    @Test fun `the link of a notification`() {
        val base = "https://beetle.example"
        assertEquals("sr_1", SiliconAsk.linked("$base/#/requests/sr_1", base))
        assertNull(SiliconAsk.linked("$base/#/s/scout", base))
        assertNull(SiliconAsk.linked("https://elsewhere.example/#/requests/sr_1", base))
    }

    /** What was asked for goes on the form, and comes off it as it was sent when nothing is changed. */
    @Test fun `the form filled in`() {
        val sent = BeetleJson.parseToJsonElement(
            """{"minds":{"intuit":{"model":"claude/opus","modelOptions":{"effort":"high"},"dna":["prompts/silicon.md",{"file":"prompts/instructions.md"},{"words":"Be kind."}]}},
                "files":{"prompts/instructions.md":"You are Pebble."},"genes":["beetle:memory"],"apps":["write","calc"]}""",
        ).jsonObject
        val s = Setup.of(sent)
        assertEquals(sent, s.wire())
        assertEquals(listOf("file", "file", "words"), s.minds["intuit"]!!.dna!!.map { it.kind })
        assertTrue(s.modelsChanged && s.dnaChanged)
        assertEquals(Setup(), Setup.of(null))
        assertFalse(Setup.of(json("later" to 1)).dnaChanged)
    }
}
