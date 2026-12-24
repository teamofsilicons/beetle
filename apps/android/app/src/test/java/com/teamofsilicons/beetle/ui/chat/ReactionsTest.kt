package com.teamofsilicons.beetle.ui.chat

import com.teamofsilicons.beetle.data.BeetleJson
import com.teamofsilicons.beetle.data.Entry
import com.teamofsilicons.beetle.data.History
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Reactions, by the rules of the web chat (web/tab/tab.js reactable, reactionsNode, react). */
class ReactionsTest {
    private val history = BeetleJson.decodeFromString(
        History.serializer(),
        """{"entries":[
            {"id":"dm-00a","code":"00a","role":"silicon","text":"Shall I book it?","reactions":[{"emoji":"👍","count":2,"mine":false,"names":["Bo","Ana"]},{"emoji":"❤️","count":1,"mine":true,"names":["You"]}]},
            {"id":"a1b2c3","role":"user","text":"Yes"},
            {"id":"local-1","role":"silicon","text":"Only this phone knows of it"},
            {"id":"w1","role":"silicon","text":"","steps":[{"id":"s","kind":"think","label":"Thinking"}]}]}""",
    ).entries

    @Test fun `a message Beetle holds can be given an emoji, one only this phone knows of cannot`() {
        assertEquals(listOf(true, true, false, false), history.map(::reactable))
        assertEquals(6, QUICK_REACTIONS.size)
    }

    @Test fun `a tap gives the emoji, and on the one they gave takes it back`() {
        val e = history[0]
        assertEquals(setOf("❤️"), given(e))
        // One tap on theirs takes that one back; one tap on any other adds it beside it.
        assertEquals(ReactAsk("❤️", remove = true), reactionTap(e, "❤️"))
        assertEquals(ReactAsk("👍"), reactionTap(e, "👍"))
        assertTrue(given(history[1]).isEmpty())
        assertEquals(ReactAsk("👍"), reactionTap(history[1], "👍"))
    }

    @Test fun `more than one can be theirs, and one of Silicon DM's own emoji is a picture`() {
        val e = BeetleJson.decodeFromString(
            Entry.serializer(),
            """{"id":"dm-1","code":"1","role":"other","text":"Lunch?","reactions":[
                {"emoji":"👍","count":3,"mine":true,"names":["You","Bo","Ana"]},
                {"emoji":":party_beetle:","image":"https://dm.example/e/party-beetle.png","count":1,"mine":true,"names":["You"]},
                {"emoji":":plain:","image":"http://dm.example/e/plain.png"},
                {"emoji":"🙏"},
                {"emoji":":wave:","image":"https://dm.example/e/wave.png","count":1,"names":["Bo"]}]}""",
        )
        assertEquals(setOf("👍", ":party_beetle:"), given(e))
        // A tap on either of theirs takes only that one back; any other emoji is added.
        assertEquals(ReactAsk("👍", remove = true), reactionTap(e, "👍"))
        assertEquals(ReactAsk(":party_beetle:", remove = true), reactionTap(e, ":party_beetle:"))
        assertEquals(ReactAsk("🙏"), reactionTap(e, "🙏"))
        assertEquals(listOf(null, "https://dm.example/e/party-beetle.png", null, null, "https://dm.example/e/wave.png"), e.reactions.map(::reactionImage))
        // Someone else's custom emoji, given too: it goes with its picture. One picked from the picker brings its own.
        assertEquals(ReactAsk(":wave:", image = "https://dm.example/e/wave.png"), reactionTap(e, ":wave:"))
        assertEquals(ReactAsk(":new:", image = "https://dm.example/e/new.png"), reactionTap(e, ":new:", "https://dm.example/e/new.png"))
        assertEquals(ReactAsk(":bad:"), reactionTap(e, ":bad:", "http://dm.example/e/bad.png"))
    }

    @Test fun `who gave what lists each person once an emoji, the carbon as You`() {
        val e = BeetleJson.decodeFromString(
            Entry.serializer(),
            """{"id":"dm-2","code":"2","role":"other","text":"Done","reactions":[
                {"emoji":"👍","count":2,"mine":true,"names":["Bo","You"],"who":[{"id":"c:bo","name":"Bo","kind":"carbon"},{"id":"c:me","name":"Dev Carbon","kind":"carbon","me":true}]},
                {"emoji":"🎉","count":1,"mine":false,"names":["pebble"],"who":[{"id":"si:pebble","name":"pebble","kind":"silicon","seed":"s1"}]},
                {"emoji":"🙏","count":2,"mine":true,"names":["You","Ana"]}]}""",
        )
        val rows = reactors(e)
        assertEquals(listOf("Bo 👍", "You 👍", "pebble 🎉", "You 🙏", "Ana 🙏"), rows.map { "${it.name} ${it.emoji}" })
        assertEquals(listOf(false, true, false, true, false), rows.map { it.me })
        assertTrue(rows[2].who.isSilicon)
        assertTrue(reactors(history[1]).isEmpty())
    }

    @Test fun `a sender's own emoji in the words are pictures, and one to three of them alone are drawn big`() {
        val e = BeetleJson.decodeFromString(
            Entry.serializer(),
            """{"id":"dm-3","code":"3","role":"other","text":"Well done :Party_Beetle: and :nope: :wave:","emojis":[
                {"name":"party_beetle","image":"https://dm.example/e/pb.png"},{"name":"wave","image":"https://dm.example/e/wave.png"},{"name":"plain","image":"http://dm.example/e/plain.png"}]}""",
        )
        val pictures = emojiPictures(e.emojis)
        assertEquals(setOf("party_beetle", "wave"), pictures.keys)
        val spots = emojiSpots(e.text, pictures)
        assertEquals(listOf(":Party_Beetle:" to "https://dm.example/e/pb.png", ":wave:" to "https://dm.example/e/wave.png"), spots.map { e.text.substring(it.first) to it.second })
        assertTrue(customOnly(e).isEmpty())
        assertEquals(listOf("https://dm.example/e/wave.png", "https://dm.example/e/pb.png"), customOnly(e.copy(text = " :wave: :party_beetle:\n")))
        // One it has no picture for, or more than three: words as they are.
        assertTrue(customOnly(e.copy(text = ":wave: :nope:")).isEmpty())
        assertTrue(customOnly(e.copy(text = ":wave: :wave: :wave: :wave:")).isEmpty())
        assertTrue(emojiSpots("no :wave: here", emptyMap()).isEmpty())
    }

    @Test fun `a message handed over again is only taken when the thread holds it, and no reactions is none now`() {
        val again = BeetleJson.decodeFromString(Entry.serializer(), """{"id":"dm-00a","code":"00a","role":"silicon","text":"Shall I book it?","changed":true}""")
        assertTrue(again.changed && again.reactions.isEmpty())
        assertFalse(stray(again, held = true))
        assertTrue(stray(again, held = false))
        // A new message is never a stray, held or not.
        assertFalse(stray(history[1], held = false))
    }

    @Test fun `a chip counts only when more than one gave it, and no reactions is none`() {
        assertEquals(listOf("2", null), history[0].reactions.map(::reactionCount))
        assertTrue(history[1].reactions.isEmpty())
        assertFalse(BeetleJson.decodeFromString(Entry.serializer(), """{"id":"x","role":"other","text":"hi","reactions":[{"emoji":"🙏"}]}""").reactions[0].mine)
    }
}
