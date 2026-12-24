package com.teamofsilicons.beetle

import com.teamofsilicons.beetle.data.turnElsewhere
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** A turn of the silicon's other sessions (no carbon named) is never this chat's; this chat's own is. */
class TurnElsewhereTest {
    private fun ev(text: String) = Json.parseToJsonElement(text).jsonObject

    @Test fun turnsOfOtherSessionsAreNotThisChats() {
        assertTrue(ev("""{"type":"turn.end","session":"pulse","entry":{"id":"t1","role":"silicon","text":"pulse 10:52Z"}}""").turnElsewhere)
        assertTrue(ev("""{"type":"turn.text","carbon":null,"delta":"x"}""").turnElsewhere)
        assertFalse(ev("""{"type":"turn.end","carbon":"c:ana","entry":{"id":"t2","role":"silicon","text":""}}""").turnElsewhere)
        assertFalse(ev("""{"type":"message","entry":{"id":"dm-1","role":"silicon","text":"hi"}}""").turnElsewhere)
    }
}
