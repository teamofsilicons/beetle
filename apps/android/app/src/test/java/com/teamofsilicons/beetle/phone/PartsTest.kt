package com.teamofsilicons.beetle.phone

import com.teamofsilicons.beetle.data.json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId

class PartsTest {
    private val zone = ZoneId.of("Asia/Kolkata")

    @Test fun `times are read as silicons write them`() {
        assertEquals(Instant.parse("2026-12-25T09:00:00Z"), Args.date("2026-12-25T09:00:00Z", zone))
        assertEquals(Instant.parse("2026-12-25T03:30:00Z"), Args.date("2026-12-25T09:00:00+05:30", zone))
        assertEquals(Instant.parse("2026-12-25T03:30:00Z"), Args.date("2026-12-25T09:00", zone))
        assertEquals(Instant.parse("2026-12-25T03:30:00Z"), Args.date("2026-12-25 09:00", zone))
        assertEquals(Instant.parse("2026-12-24T18:30:00Z"), Args.date("2026-12-25", zone))
        assertNull(Args.date("tomorrow", zone))
        assertNull(Args.date("", zone))
    }

    @Test fun `a share is a fifth however it is said`() {
        val a = Args(json("a" to 0.2, "b" to 20, "c" to "20%", "d" to "0.2", "e" to 250, "on" to "yes", "off" to false))
        for (k in listOf("a", "b", "c", "d")) assertEquals(k, 0.2, a.share(k)!!, 1e-9)
        assertEquals(1.0, a.share("e")!!, 0.0)
        assertNull(a.share("nothing"))
        assertEquals(true, a.b("on"))
        assertEquals(false, a.b("off"))
        assertNull(a.b("a"))
    }

    @Test fun `a whole day is midnight to midnight`() {
        fun day(s: String) = LocalDate.parse(s).atStartOfDay(ZoneId.of("UTC")).toInstant().toEpochMilli()
        fun here(s: String) = Args.date(s, zone)!!
        assertEquals(day("2026-12-25") to day("2026-12-26"), Parts.wholeDays(here("2026-12-25"), here("2026-12-26"), zone))
        assertEquals(day("2026-12-25") to day("2026-12-26"), Parts.wholeDays(here("2026-12-25"), here("2026-12-25"), zone))
        assertEquals(day("2026-12-25") to day("2026-12-28"), Parts.wholeDays(here("2026-12-25T10:00"), here("2026-12-27T09:00"), zone))
    }

    @Test fun `an event that repeats is not removed, since that would remove all of them`() {
        Parts.removable(repeats = false)
        val no = assertThrows(PartProblem::class.java) { Parts.removable(repeats = true) }
        assertEquals("failed", no.state)
        assertTrue(no.words, no.words.startsWith("That event repeats"))
    }

    @Test fun `the screen is never set to nothing`() {
        assertEquals(1, Parts.brightnessOf(0.0))
        assertEquals(255, Parts.brightnessOf(3.0))
        assertEquals(0.5, Parts.levelOf(Parts.brightnessOf(0.5)), 0.01)
    }

    @Test fun `a night told twice counts once, by the day it ended`() {
        fun t(s: String) = Args.date(s, zone)!!
        val got = Health.nights(listOf(
            t("2026-12-24T23:00") to t("2026-12-25T03:00"), t("2026-12-24T23:30") to t("2026-12-25T02:30"), t("2026-12-25T03:15") to t("2026-12-25T06:15"),
            t("2026-12-25T22:30") to t("2026-12-25T23:30"),
        ), zone)
        assertEquals(listOf(LocalDate.parse("2026-12-25"), LocalDate.parse("2026-12-26")), got.keys.toList())
        assertEquals(7.0, got.values.first().hours, 0.0)
        assertEquals(t("2026-12-24T23:00"), got.values.first().from)
        assertEquals(1.0, got.values.last().hours, 0.0)
    }

    @Test fun `a picture is made to fit and never blown up`() {
        assertEquals(1280 to 960, Pictures.fit(4000, 3000, 1280))
        assertEquals(960 to 1280, Pictures.fit(3000, 4000, 1280))
        assertEquals(300 to 200, Pictures.fit(300, 200, 1280))
        assertEquals(16, Pictures.idOf("content://media/1").length)
    }
}
