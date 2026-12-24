package com.teamofsilicons.beetle.ui

import androidx.compose.ui.graphics.toArgb
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** The creature for a seed must be the one Beetle's server and web draw (web/avatar.js): these numbers are that file's own. */
class CreatureTest {
    private fun hex(c: androidx.compose.ui.graphics.Color) = "#%06x".format(c.toArgb() and 0xffffff)
    private fun sum(look: Creature.Look) = look.cells.fold(0L) { n, c -> (n * 31 + c.r * 7 + c.c * 13 + (c.color.toArgb() and 0xffffff)) % 1000000007L }

    private class Web(val seed: String, val cells: Int, val colors: List<String>, val x: Double, val y: Double, val size: Double, val sum: Long)
    private val web = listOf(
        Web("00000000-0000-4000-8000-000000000000", 90, listOf("#3e9ce0", "#ec515d", "#f288bd"), 2.0, 2.5, 12.0, 441955772),
        Web("3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b", 82, listOf("#f6be23", "#eb70b8", "#24db98"), 2.0, 1.5, 12.0, 142012256),
        Web("a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d", 84, listOf("#35acd4", "#ef7639", "#f391c2"), 2.5, 2.0, 12.0, 307425841),
        Web("silicon", 93, listOf("#ed6745", "#e73c47", "#e03e6e"), 0.0, 0.0, 15.0, 292929658),
        Web("si:scout", 87, listOf("#47bfeb", "#4089e7", "#6d79e3"), 2.0, 1.5, 12.0, 769455679),
        Web("00000010-0000-4000-8000-000000000000", 114, listOf("#969ca6", "#6c727f", "#494f5a"), 0.5, 1.0, 14.0, 638592716),
    )
    private val grey = listOf("00000010-0000-4000-8000-000000000000", "00000013-0000-4000-8000-000000000000", "0000001c-0000-4000-8000-000000000000")

    @Test fun aSeedDrawsTheSameCreatureAsTheWeb() {
        for (w in web) {
            val look = Creature.look(w.seed)
            assertEquals(w.seed, w.cells, look.cells.size)
            assertEquals(w.seed, w.colors, look.colors.map(::hex))
            assertEquals(w.seed, w.x, look.left, 0.0)
            assertEquals(w.seed, w.y, look.top, 0.0)
            assertEquals(w.seed, w.size, look.size, 0.0)
            assertEquals(w.seed, w.sum, sum(look))
        }
    }

    @Test fun theGreyPaletteIsToldApart() {
        grey.forEach { assertEquals("mono", Creature.palette(it)); assertFalse(Creature.colourful(it)); assertEquals("mono", Creature.look(it).palette) }
        web.take(5).forEach { assertTrue(Creature.colourful(it.seed)); assertEquals(Creature.palette(it.seed), Creature.look(it.seed).palette) }
    }

    @Test fun aNewSeedIsNeverGrey() {
        // Offered three grey ones first, it takes the fourth.
        val offered = (grey + "3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b").iterator()
        assertEquals("3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b", Creature.newSeed { offered.next() })
        assertFalse(offered.hasNext())
        // And the random ones it picks itself are lowercase uuids (v4) in colour, as the server takes them.
        val uuid = Regex("^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$")
        repeat(300) { val s = Creature.newSeed(); assertTrue(s, uuid.matches(s)); assertTrue(s, Creature.colourful(s)) }
    }
}
