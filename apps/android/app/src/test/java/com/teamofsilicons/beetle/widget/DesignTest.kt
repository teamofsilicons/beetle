package com.teamofsilicons.beetle.widget

import com.teamofsilicons.beetle.data.BeetleJson
import com.teamofsilicons.beetle.data.PhoneState
import com.teamofsilicons.beetle.data.SiliconWidget
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant

/** A widget's own design, as Beetle sends it (server/widgets.js): read forgivingly, and what follows from it. */
class DesignTest {
    // The guide's example (apps/beetle-interface/GUIDE.md), as the server keeps it, plus a part no app knows.
    private val widget = BeetleJson.decodeFromString(
        SiliconWidget.serializer(),
        """{"key":"pebble/trip","id":"trip","handle":"pebble","title":"Bangalore trip","tone":"blue","rows":[],"buttons":[],"background":"#101418",
            "layout":{"type":"col","gap":8,"pad":4,"children":[
              {"type":"row","spread":true,"align":"center","children":[
                {"type":"text","text":"Bangalore","size":20,"weight":"bold","color":"white"},
                {"type":"countdown","to":"2026-12-14T00:40:00.000Z","color":"amber","weight":"medium"}]},
              {"type":"hologram","children":[{"type":"text","text":"never drawn"}]},
              {"type":"pages","id":"pages1","dots":true,"every":30,"children":[
                {"type":"col","gap":4,"children":[
                  {"type":"text","text":"To do","size":11,"color":"faint"},
                  {"type":"check","id":"book-the-cab","text":"Book the cab","color":"white","checked":false},
                  {"type":"check","id":"pack-chargers","text":"Pack chargers","color":"white","checked":true}]},
                {"type":"row","gap":10,"align":"center","children":[
                  {"type":"progress","value":0.6,"style":"ring","color":"green","size":56,"label":"3/5"},
                  {"type":"chart","kind":"bars","values":[3,5,2,8,6],"color":"blue","grow":true}]},
                {"type":"image","url":"https://example.com/map.png","radius":8,"grow":true}]},
              {"type":"row","gap":6,"children":[
                {"type":"button","id":"cab","label":"Call a cab","icon":"taxi","color":"amber","style":"fill","grow":true},
                {"type":"button","id":"more","icon":"dots-three","style":"soft"}]}]},
            "layouts":{"small":{"type":"col","children":[{"type":"text","text":"BLR","size":28},{"type":"check","id":"book-the-cab","text":"Cab","checked":false}]}}}""",
    )

    @Test fun `every part is read, and one this app does not know is left out`() {
        val root = Design.parse(widget.layout) as Part.Box
        assertEquals("col", root.kind)
        assertEquals(8f, root.gap)
        // The row, the pages and the buttons: the hologram is gone, and the rest still shows.
        assertEquals(3, root.children.size)
        val head = root.children[0] as Part.Box
        assertTrue(head.spread)
        assertEquals("center", head.align)
        assertEquals(Part.Words("Bangalore", size = 20, weight = "bold", color = "white"), head.children[0])
        assertEquals(Instant.parse("2026-12-14T00:40:00Z"), (head.children[1] as Part.Clock).to)
        val pages = root.children[1] as Part.Pages
        assertEquals("pages1", pages.id)
        assertEquals(30, pages.every)
        assertTrue(pages.dots && pages.grow)
        assertEquals(3, pages.children.size)
        val list = pages.children[0] as Part.Box
        assertEquals(Part.Tick("pack-chargers", "Pack chargers", checked = true, color = "white"), list.children[2])
        val numbers = pages.children[1] as Part.Box
        assertEquals(Part.Meter(0.6f, ring = true, color = "green", size = 56f, label = "3/5"), numbers.children[0])
        val chart = numbers.children[1] as Part.Chart
        assertTrue(chart.bars && chart.grow)
        assertEquals(listOf(3f, 5f, 2f, 8f, 6f), chart.values)
        assertEquals(Part.Picture("https://example.com/map.png", radius = 8f, grow = true), pages.children[2])
        val buttons = root.children[2] as Part.Box
        assertEquals(Part.Press("cab", "Call a cab", "taxi", "amber", "fill", grow = true), buttons.children[0])
        assertEquals(Part.Press("more", icon = "dots-three"), buttons.children[1])
        assertEquals(listOf("https://example.com/map.png"), Design.pictures(root))
    }

    @Test fun `what is missing what it needs, or is no part at all, is nothing`() {
        fun part(json: String) = Design.parse(BeetleJson.parseToJsonElement(json))
        assertNull(part("""{"type":"image","url":"http://example.com/a.png"}"""))
        assertNull(part("""{"type":"button","id":"x"}"""))
        assertNull(part("""{"type":"check","text":"no id"}"""))
        assertNull(part("""{"type":"chart","values":[1]}"""))
        assertNull(part("""{"type":"countdown","to":"soon"}"""))
        assertNull(part("""{"type":"progress"}"""))
        assertNull(part("""[1,2]"""))
        assertNull(part("""{"children":[]}"""))
        // Out of range, and of the wrong kind: tidied or dropped, never thrown.
        assertEquals(Part.Words("7", size = 72), part("""{"type":"text","text":7,"size":900,"lines":"many","strike":"yes"}"""))
        assertEquals(Part.Gap(null), part("""{"type":"spacer"}"""))
        assertEquals(Part.Line(), part("""{"type":"divider"}"""))
        assertEquals(Part.Grid(3, listOf(Part.Words("a")), 4f), part("""{"type":"grid","columns":3,"gap":4,"children":["a",{"type":"nope"}]}"""))
        // Hidden dots arrive as no word at all (Beetle drops a false), shown ones as true.
        assertFalse((part("""{"type":"pages","id":"p","children":["a","b"]}""") as Part.Pages).dots)
        assertTrue((part("""{"type":"pages","id":"p","dots":true,"children":["a","b"]}""") as Part.Pages).dots)
        // Pages with one page left are that page.
        assertEquals(Part.Words("only"), part("""{"type":"pages","id":"p","children":[{"type":"text","text":"only"},{"type":"zzz"}]}"""))
        // Nested deeper than anything Beetle sends: cut, not followed forever.
        var deep = """{"type":"text","text":"bottom"}"""
        repeat(30) { deep = """{"type":"col","children":[$deep]}""" }
        assertEquals(Design.MAX_DEPTH, Design.walk(part(deep)).count())
    }

    @Test fun `a size has its own design, or the one for every size`() {
        assertEquals("BLR", ((Design.parse(Design.pick(widget, "small")) as Part.Box).children[0] as Part.Words).text)
        assertEquals(widget.layout, Design.pick(widget, "medium"))
        assertEquals(widget.layout, Design.pick(widget, "xlarge"))
        assertTrue(Design.designed(widget))
        val plain = SiliconWidget(key = "a/b", title = "Bus")
        assertNull(Design.pick(plain, "small"))
        assertFalse(Design.designed(plain))
        assertEquals("small", Design.sizeOf(170f, 200f))
        assertEquals("small", Design.sizeOf(170f, 420f))
        assertEquals("medium", Design.sizeOf(340f, 190f))
        assertEquals("large", Design.sizeOf(340f, 400f))
        assertEquals("xlarge", Design.sizeOf(640f, 420f))
    }

    @Test fun `a tick shows at once, in each size's design`() {
        val ticked = Design.ticked(widget, "book-the-cab", true)
        fun ticks(w: SiliconWidget, size: String) = Design.walk(Design.parse(Design.pick(w, size))).filterIsInstance<Part.Tick>().associate { it.id to it.checked }
        assertEquals(mapOf("book-the-cab" to true, "pack-chargers" to true), ticks(ticked, "large"))
        assertEquals(mapOf("book-the-cab" to true), ticks(ticked, "small"))
        assertEquals(mapOf("book-the-cab" to false, "pack-chargers" to true), ticks(widget, "large"))
        // Nothing else changes, and a tick box that is not there changes nothing.
        assertEquals(widget, Design.ticked(widget, "nope", true))
        assertEquals(widget, Design.ticked(ticked, "book-the-cab", false))
    }

    @Test fun `a carousel turns by hand and moves on by itself`() {
        assertEquals(listOf(0, 1, 2, 0, 2), listOf(0, 1, 2, 3, -1).map { Design.page(3, it) })
        val start = Design.Turned()
        // One that only turns by hand stays where it is put, whatever the time.
        assertEquals(Design.Turned(0), Design.settled(start, null, 99_999_999L))
        assertEquals(Design.Turned(-1), Design.turned(start, -1, null, 99_999_999L))
        // Every 30 minutes it is one further: first drawn it stays, then moves by the stretches that passed.
        val half = 30 * 60_000L
        val first = Design.settled(start, 30, half + 5)
        assertEquals(Design.Turned(0, 1), first)
        assertEquals(first, Design.settled(first, 30, half * 2 - 1))
        assertEquals(Design.Turned(2, 3), Design.settled(first, 30, half * 3 + 9))
        // A tap goes one on from the page that shows, even when a move of its own was due and not drawn yet.
        val tapped = Design.turned(first, 1, 30, half * 2 + 1)
        assertEquals(Design.Turned(1, 2), tapped)
        assertEquals(tapped, Design.settled(tapped, 30, half * 2 + 2))
        assertEquals(half * 2, Design.nextPage(30, half + 5))
        // What the widget must be drawn again for: the carousel before the countdown, days away.
        val now = Instant.parse("2026-12-11T10:10:00Z")
        assertEquals(Instant.parse("2026-12-11T10:30:00Z"), Design.nextChange(Design.parse(widget.layout), now))
        assertNull(Design.nextChange(Design.parse(Design.pick(widget, "small")), now))
    }

    @Test fun `colours, and whether words on them are light`() {
        assertEquals(0xFF101418.toInt(), Design.hex("#101418"))
        assertNull(Design.hex("blue"))
        assertNull(Design.hex("#12345"))
        assertTrue(Design.dark(0xFF101418.toInt()))
        assertFalse(Design.dark(0xFFFFFFFF.toInt()))
        assertFalse(Design.dark(0xFFF3AD20.toInt()))
    }

    @Test fun `a spot shows what Beetle says, and with an older Beetle the only widget`() {
        val state = BeetleJson.decodeFromString(PhoneState.serializer(), """{"widgets":[{"key":"pebble/bus","title":"Bus"},{"key":"pebble/trip","title":"Trip"}],"spots":{"12":"pebble/trip"}}""")
        assertEquals("pebble/trip", SiliconWidgets.shownIn("12", state))
        assertNull(SiliconWidgets.shownIn("13", state))
        val old = BeetleJson.decodeFromString(PhoneState.serializer(), """{"widgets":[{"key":"pebble/bus","title":"Bus"}]}""")
        assertNull(old.spots)
        assertEquals("pebble/bus", SiliconWidgets.shownIn("13", old))
        assertNotNull(BeetleJson.decodeFromString(PhoneState.serializer(), """{"spots":{}}""").spots)
    }
}
