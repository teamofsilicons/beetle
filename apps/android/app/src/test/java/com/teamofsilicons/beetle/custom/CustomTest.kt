package com.teamofsilicons.beetle.custom

import com.teamofsilicons.beetle.data.BeetleJson
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class CustomTest {
    private fun read(json: String) = standardOf(BeetleJson.parseToJsonElement(json).jsonObject)

    @Test fun theTripFromTheDocs() {
        val s = read(
            """{ "version": 12, "scope": "carbon", "standard": { "theme": { "accent": "violet", "bubble": "violet" }, "hidden": ["model"],
              "actions": [
                { "id": "trip", "label": "Trip", "icon": "airplane-tilt", "place": "header", "opens": "trip" },
                { "id": "save", "label": "Save to trip", "icon": "bookmark-simple", "place": "message", "tells": true } ],
              "panels": [ { "id": "trip", "title": "Goa", "place": "sheet", "layout": { "type": "col", "gap": 16, "children": [
                { "type": "text", "key": "gate", "text": "Gate not announced yet" }, { "type": "progress", "key": "packed", "value": 0.4 } ] } } ] } }""",
        )
        assertEquals(12L, s.version)
        assertEquals("violet", s.theme["accent"])
        assertTrue("model" in s.hidden)
        assertEquals(listOf("trip"), s.at("header").map { it.id })
        assertEquals("trip", s.at("header").single().opens)
        assertNull(s.at("message").single().opens)
        assertEquals(2, s.panel("trip")!!.layout!!.children.size)
        assertEquals(0.4f, s.panel("trip")!!.layout!!.children[1].num("value"))
    }

    /** What a newer Beetle may say is skipped, never an error. */
    /** The three examples of docs/standard-interface.md as they are written there now, so that page and this app can't drift apart. */
    @Test fun everyExampleInTheDocsIsReadWhole() {
        val doc = java.io.File("../../../docs/standard-interface.md")
        org.junit.Assume.assumeTrue("the app on its own, without Beetle's folder", doc.isFile)
        val examples = Regex("```json\\n([\\s\\S]*?)```").findAll(doc.readText().substringAfter("## Three examples")).map { BeetleJson.parseToJsonElement(it.groupValues[1]) }
            .filterIsInstance<kotlinx.serialization.json.JsonObject>().filter { "panels" in it }.toList()
        assertEquals(3, examples.size)
        for (e in examples) {
            val s = standardOf(kotlinx.serialization.json.JsonObject(mapOf("version" to kotlinx.serialization.json.JsonPrimitive(1), "standard" to e)))
            assertEquals((e["actions"] as kotlinx.serialization.json.JsonArray).size, s.actions.size)
            assertEquals((e["panels"] as kotlinx.serialization.json.JsonArray).size, s.panels.size)
            s.panels.forEach { p -> assertTrue(p.id, p.layout!!.children.isNotEmpty()) }
            s.actions.mapNotNull { it.opens }.forEach { assertTrue(it, s.panel(it) != null) }
        }
    }

    @Test fun whatIsSaidOfATap() {
        fun said(json: String) = noteOf(BeetleJson.parseToJsonElement(json).jsonObject, "Scout")
        assertEquals("Scout is starting. It will hear this.", said("""{ "ok": true, "told": true, "later": true, "by": "si:scout" }"""))
        assertEquals("Scout is paused.", said("""{ "ok": true, "told": false, "why": "Scout is paused." }"""))
        assertNull(said("""{ "ok": true, "told": true, "by": "si:scout" }"""))
    }

    @Test fun unknownThingsAreLeftOut() {
        val s = read(
            """{ "version": 3, "standard": { "theme": { "accent": "blue", "sky": 4 }, "hidden": ["model", "somethingnew"],
              "actions": [ { "id": "a", "label": "A", "place": "ceiling", "tells": true }, { "id": "b", "label": "B", "opens": "gone" }, { "id": "c", "label": "C", "sends": "hi" }, "junk" ],
              "panels": [ { "id": "p", "title": "P", "place": "hologram" }, { "title": "no id" }, { "id": "q", "title": "Q", "layout": { "type": "shimmer", "children": [ { "type": "text", "text": "in it" } ] } } ] } }""",
        )
        assertEquals(listOf("c"), s.actions.map { it.id })
        assertEquals(listOf("q"), s.panels.map { it.id })
        assertEquals("in it", s.panel("q")!!.layout!!.children.single().str("text"))
    }

    @Test fun aSidebarNobodyOpensGetsItsOwnButton() {
        val s = read(
            """{ "version": 1, "scope": "group", "standard": { "actions": [ { "id": "t", "label": "To-dos", "opens": "todos" } ],
              "panels": [ { "id": "todos", "title": "To-dos", "place": "sidebar" }, { "id": "notes", "title": "Notes", "place": "sidebar" }, { "id": "x", "title": "X", "place": "sheet" } ] } }""",
        )
        assertTrue(s.group)
        assertEquals(listOf("notes"), s.panels.filter { it.lone }.map { it.id })
    }

    @Test fun anOldBeetleSaysNothing() = assertEquals(Standard(version = 7), read("""{ "version": 7, "css": "", "js": "" }"""))

    @Test fun rowsAreReadForgivingly() {
        val v = BeetleJson.parseToJsonElement("""[ { "id": "k3v9", "text": "Book the hall", "detail": "before Friday", "checked": true, "by": "c:ana" }, "Just words", { "text": "  " }, 7, null ]""")
        val rows = rowsOf(v)
        assertEquals(listOf("Book the hall", "Just words", "7"), rows.map { it.text })
        assertEquals(Listed("k3v9", "Book the hall", "before Friday", true, "c:ana"), rows[0])
        assertEquals(emptyList<Listed>(), rowsOf(BeetleJson.parseToJsonElement("""{ "a": 1 }""")))
        assertEquals("""{"id":"k3v9","text":"Book the hall","detail":"before Friday","by":"c:ana"}""", rows[0].wire(check = false).toString())
    }

    @Test fun countdowns() {
        assertEquals("2d 4h", leftWords(2 * 86_400 + 4 * 3_600 + 59))
        assertEquals("3h 12m", leftWords(3 * 3_600 + 12 * 60))
        assertEquals("4:07", leftWords(247))
        assertEquals("9s", leftWords(9))
        assertEquals("0s", leftWords(-4))
    }
}
