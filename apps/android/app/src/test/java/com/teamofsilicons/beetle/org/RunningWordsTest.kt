package com.teamofsilicons.beetle.org

import com.teamofsilicons.beetle.data.BeetleJson
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate

/** Running an organization: what is said, worked out and sent, without the pages. */
class RunningWordsTest {
    private val design = Team("t_1", "Design")
    private val admins = Team("t_2", "Admins", adminTeam = true)
    private fun person(id: String, name: String, role: String = "member", teams: List<MyTeam> = emptyList()) =
        BeetleJson.decodeFromString(Member.serializer(), """{"uuid":"u-$id","id":"c:$id.acme","handle":"$id","name":"$name","role":"$role","teams":[${teams.joinToString(",") { """{"id":"${it.id}","name":"${it.name}"}""" }}]}""")
    private val dev = person("dev", "Dev", "owner")
    private val bo = person("bochen", "Bo Chen", teams = listOf(MyTeam("t_1", "Design")))
    private val zoe = person("zoe", "Zoe")

    @Test fun `who can use one whatever is chosen`() {
        // Who made it counts as long as they are no owner or admin, who can anyway.
        assertNull(makerOf(dev.uuid, listOf(dev, bo), bo.uuid))
        val maker = makerOf(bo.uuid, listOf(dev, bo), bo.uuid)!!
        assertEquals("Owner, always", alwaysCan(maker)(dev)); assertEquals("You, always", alwaysCan(maker)(bo)); assertNull(alwaysCan(maker)(zoe))
        assertEquals("You, owners and admins can always use it.", UseWords.always(maker))
        assertEquals("Owners and admins can always use it.", UseWords.always(null))
    }

    @Test fun `who lost it is said by name`() {
        assertEquals("Saved.", UseWords.lost(emptyList(), "Pebble"))
        assertEquals("Bea can’t use Pebble any more.", UseWords.lost(listOf("Bea"), "Pebble"))
        assertEquals("Bea and Bo can’t use Pebble any more.", UseWords.lost(listOf("Bea", "Bo"), "Pebble"))
        assertEquals("Bea and 2 others can’t use Pebble any more.", UseWords.lost(listOf("Bea", "Bo", "Cy"), "Pebble"))
    }

    @Test fun `why somebody can is said with the team's name`() {
        assertEquals("Design", UseWords.why("team:t_1", listOf(design), "Acme"))
        assertEquals("In a team", UseWords.why("team:gone", listOf(design), "Acme"))
        assertEquals("Everyone in Acme", UseWords.why("everyone", emptyList(), "Acme"))
        assertEquals("By Design", Because.has("team:t_1", listOf(design))); assertEquals("As an owner", Because.has("owner", emptyList())); assertEquals("No", Because.has(null, emptyList()))
    }

    @Test fun `choosing finds people by their team, and who is always in comes first`() {
        val all = listOf(zoe, bo, dev)
        val list = PickList(listOf(design, admins), all, alwaysCan(null), "")
        assertEquals(listOf("Design"), list.teams.map { it.name })          // one that makes admins isn't for choosing
        assertEquals(listOf("Dev", "Bo Chen", "Zoe"), list.people.map { it.title })
        assertEquals(listOf("Bo Chen"), PickList(listOf(design), all, { null }, "desi").people.map { it.title })
        assertEquals(listOf("Design", "Bo Chen"), namesOf(Chosen("chosen", listOf("t_1", "gone"), listOf(bo.uuid)), listOf(design), all))
    }

    @Test fun `what is sent for who can use it`() {
        assertEquals("""{"who":null,"teams":[],"people":[]}""", Chosen().wire().toString())
        assertEquals("""{"who":"chosen","teams":["t_1"],"people":["u"]}""", Chosen("chosen", listOf("t_1"), listOf("u")).wire().toString())
    }

    @Test fun `many days become weeks, counted back from the last`() {
        fun days(n: Int) = (0 until n).map { DayOf(LocalDate.of(2026, 10, 1).plusDays(it.toLong()).toString(), sent = 1, calls = 1, seconds = 60) }
        assertEquals(30, columns(days(30)).size)
        val weeks = columns(days(90))
        assertEquals(13, weeks.size); assertEquals(90, weeks.sumOf { it.sent })
        assertEquals(LocalDate.of(2026, 12, 29), weeks.last().to); assertEquals(7, weeks.last().sent); assertEquals(6, weeks.first().sent)
        assertTrue(columns(listOf(DayOf("no day", 4))).isEmpty())
        assertEquals("1 message, 1 call, 1 min", columns(days(1)).single().says)
    }

    @Test fun `how long it was`() {
        assertEquals("under a minute", minutes(20)); assertEquals("12 min", minutes(700)); assertEquals("2 h", minutes(7200)); assertEquals("2.5 h", minutes(9000))
    }

    @Test fun `leaving needs one's own id typed`() {
        for (s in listOf("dev", "dev.acme", " C:Dev.Acme ", "c:dev")) assertTrue(s, typedMine(s, "dev.acme"))
        for (s in listOf("", "de", "acme", "dev.globex")) assertFalse(s, typedMine(s, "dev.acme"))
    }

    @Test fun `who left keeps a name to be found by`() {
        assertEquals("Ines", Active(id = "c:ines.acme", name = "Ines").title)
        assertEquals("ines.acme", Active(id = "c:ines.acme", name = "").title)
    }
}
