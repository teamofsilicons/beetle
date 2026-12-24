package com.teamofsilicons.beetle.ui

import com.teamofsilicons.beetle.data.BeetleJson
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** The emoji the picker offers, read from Beetle's own file and searched by words. */
class EmojiSetTest {
    private val set = EmojiSet.parse(BeetleJson.parseToJsonElement(
        """{"dim":8,"categories":["Smileys & Emotion","Animals & Nature","Flags"],"items":[
            ["😀","grinning face",["grinning"],0,["smile","happy"]],
            ["😂","face with tears of joy",["joy"],0,["tears","laugh"]],
            ["🐞","lady beetle",["lady_beetle"],1,["bug","insect"]],
            ["🪲","beetle",["beetle"],1],
            ["bad row"], 7]}""",
    ))

    @Test fun `the file is read by category, and rows it cannot read are left out`() {
        assertEquals(listOf("😀", "😂", "🐞", "🪲", "bad row"), set.items.map { it.emoji })
        assertEquals(listOf("Smileys & Emotion" to 3, "Animals & Nature" to 2), set.byCategory.map { it.first to it.second.size })
        assertTrue(EmojiSet.parse(BeetleJson.parseToJsonElement("[]")).items.isEmpty())
    }

    @Test fun `a search finds by name, description and tag, the named one first`() {
        assertEquals(listOf("🪲", "🐞"), set.search("beetle").map { it.emoji })
        assertEquals(listOf("🐞"), set.search("Lady Beetle").map { it.emoji })
        assertEquals(listOf("😂"), set.search("laugh").map { it.emoji })
        assertEquals(listOf("😀"), set.search("happy smile").map { it.emoji })
        assertTrue(set.search("  ").isEmpty())
        assertTrue(set.search("zebra").isEmpty())
        assertEquals(1, set.search("beetle", most = 1).size)
    }
}
