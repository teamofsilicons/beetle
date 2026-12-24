package com.teamofsilicons.beetle.widget

import com.teamofsilicons.beetle.data.SiliconWidget
import com.teamofsilicons.beetle.data.WidgetButton
import com.teamofsilicons.beetle.data.WidgetRow
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.time.Duration
import java.time.Instant

class SiliconLayoutTest {
    private val bus = SiliconWidget(
        key = "scout/bus", title = "Bus 42", note = "Park Rd stop", icon = "bus", value = "7 min", label = "next bus",
        rows = listOf(WidgetRow("a", "8:14", "then 8:29"), WidgetRow("b", "Traffic is light")),
        buttons = listOf(WidgetButton("leaving-now", "Leaving now")),
    )
    private val groceries = SiliconWidget(
        key = "scout/groceries", title = "Groceries",
        rows = listOf("Milk", "Eggs", "Bread", "Rice", "Dal").map { WidgetRow(it.lowercase(), it, check = false) },
        buttons = listOf(WidgetButton("all-done", "All done")),
    )

    @Test fun aSmallSquareShowsTheValueAndItsButtonFirst() {
        assertEquals(Plan(big = true, bigSp = 28, buttons = 1, face = true), SiliconLayout.plan(bus, 150f, 150f))
    }

    @Test fun oneRowHighIsOneLineWithTheValueAtItsEnd() {
        assertEquals(Plan(tiny = true, inline = true), SiliconLayout.plan(bus, 300f, 60f))
        assertEquals(Plan(tiny = true, face = true), SiliconLayout.plan(groceries, 300f, 60f))
    }

    @Test fun tooShortForTheBigValueItGoesBesideTheTitle() {
        assertEquals(Plan(inline = true, buttons = 1), SiliconLayout.plan(bus, 250f, 90f))
    }

    @Test fun aListShowsItsRowsBeforeItsButtonsThenTheRestOfThem() {
        assertEquals(Plan(rows = 5, buttons = 1, face = true), SiliconLayout.plan(groceries, 150f, 230f))
    }

    @Test fun rowsThatDoNotFitAreCountedOnTheLastLine() {
        assertEquals(Plan(rows = 2, more = 3, face = true), SiliconLayout.plan(groceries, 150f, 150f))
        val six = groceries.copy(rows = groceries.rows + WidgetRow("butter", "Butter", check = false))
        assertEquals(Plan(rows = 4, more = 2, buttons = 1, face = true), SiliconLayout.plan(six, 150f, 230f))
        // One row that fits stays a row: a line saying "4 more" alone says too little.
        val one = SiliconLayout.plan(groceries.copy(buttons = emptyList()), 150f, 80f)
        assertEquals(1, one.rows)
        assertEquals(0, one.more)
    }

    @Test fun narrowWidgetsHaveSmallerValuesAndNoButtonsThatWouldNotFit() {
        val p = SiliconLayout.plan(bus, 70f, 150f)
        assertEquals(22, p.bigSp)
        assertEquals(0, p.buttons)
        assertEquals(false, p.face)
        val three = bus.copy(buttons = listOf(WidgetButton("a", "A"), WidgetButton("b", "B"), WidgetButton("c", "C")))
        assertEquals(2, SiliconLayout.plan(three, 150f, 150f).buttons)
        assertEquals(3, SiliconLayout.plan(three, 300f, 150f).buttons)
    }

    @Test fun roomToSpareGoesToTheBarTheRowsAndTheNote() {
        val trip = bus.copy(progress = 0.6, progressLabel = "Packed")
        assertEquals(Plan(big = true, bigSp = 28, buttons = 1, progress = true, rows = 2, note = true, face = true), SiliconLayout.plan(trip, 300f, 330f))
        val bare = SiliconWidget(key = "s/x", title = "Reading", note = "Book 3", progress = 0.25)
        assertEquals(Plan(progress = true, note = true, face = true), SiliconLayout.plan(bare, 300f, 170f))
    }

    @Test fun aCountdownIsWordsWhileDaysAwayThenATickingClockThenNow() {
        val now = Instant.parse("2026-12-08T09:00:00Z")
        val far = now.plus(Duration.ofDays(16).plusHours(3))
        assertEquals(Countdown.Words("16 days", far.minus(Duration.ofDays(16)).plusSeconds(1)), Countdown.of(far, now))
        val soon = now.plus(Duration.ofHours(30))
        assertEquals(Countdown.Words("1 d 6 h", now.plusSeconds(1)), Countdown.of(soon, now))
        assertEquals("2 d", (Countdown.of(now.plus(Duration.ofHours(48)), now) as Countdown.Words).text)
        val today = now.plus(Duration.ofHours(5))
        assertEquals(Countdown.Ticking(today), Countdown.of(today, now))
        assertEquals(today.plusSeconds(1), Countdown.nextChange(today, now))
        assertEquals(Countdown.Done, Countdown.of(now.minusSeconds(5), now))
        assertNull(Countdown.nextChange(now, now))
    }
}
