package com.teamofsilicons.beetle.ui

import com.teamofsilicons.beetle.data.BeetleJson
import java.io.File
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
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

    @Test fun `each keeps its place in the file, which is how the finder calls it`() {
        assertEquals(listOf(0, 1, 2, 3, 4), set.items.map { it.place })
        assertTrue("nothing is found without the finder", set.search("beetle").isEmpty())
    }

    private fun web(path: String) = File("../../../$path")
    private val every by lazy { EmojiSet.parse(BeetleJson.parseToJsonElement(web("web/vendor/emoji/emoji.json").readText()), EmojiFinder(web("web/vendor/emoji/emoji.find").readBytes())) }

    /** What the web finds (test/emoji.test.js): the same, in the same order. */
    @Test fun `it finds what the web finds`() {
        val asked = BeetleJson.parseToJsonElement(web("test/standins/emoji-finds.json").readText()).jsonObject
        assertTrue(asked.size > 20)
        for ((q, want) in asked) assertEquals(q, want.jsonArray.map { it.jsonPrimitive.content }, every.search(q, most = 20).map { it.emoji })
    }

    @Test fun `one this phone cannot draw gives its place to the next`() {
        val without = every.copy(items = every.items.filter { it.emoji != "🎉" })
        assertEquals(every.search("party", most = 5).drop(1).map { it.emoji }, without.search("party", most = 4).map { it.emoji })
    }

    @Test(expected = IllegalArgumentException::class) fun `anything else is no finder`() { EmojiFinder("Not found, and some more words".toByteArray()) }
}
