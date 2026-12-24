package com.teamofsilicons.beetle.widget

import com.teamofsilicons.beetle.data.SiliconWidget
import java.time.Duration
import java.time.Instant

/**
 * What of a silicon's widget fits the size the home screen gives it. The title always shows; then,
 * in this order, the big value (or countdown), up to three rows when rows are what it is about, its
 * buttons, the progress bar, more rows, and the note. A widget too short for the big value shows
 * it beside the title instead; rows that don't fit are counted ("2 more").
 */
internal data class Plan(
    /** One line: the title, with the value at its end. */
    val tiny: Boolean = false,
    /** The value (or countdown) beside the title, for want of room under it. */
    val inline: Boolean = false,
    val big: Boolean = false,
    val bigSp: Int = 28,
    val note: Boolean = false,
    val progress: Boolean = false,
    val rows: Int = 0,
    /** Rows that didn't fit, counted on a line of their own ("2 more"). */
    val more: Int = 0,
    val buttons: Int = 0,
    /** The silicon's face at the end of the title line. */
    val face: Boolean = false,
)

internal object SiliconLayout {
    // dp, as the widget draws them (SiliconWidget.kt).
    const val PAD = 12f
    const val HEADER = 22f
    const val NOTE = 17f
    const val LABEL = 16f
    const val BIG_GAP = 6f
    const val PROGRESS = 33f
    const val ROWS_GAP = 6f
    const val ROW = 26f
    const val BUTTONS = 40f
    const val BUTTON_MIN = 60f
    const val BUTTON_GAP = 6f

    fun bigHeight(sp: Int, label: Boolean) = BIG_GAP + sp * 1.32f + (if (label) LABEL else 0f)

    fun plan(w: SiliconWidget, width: Float, height: Float): Plan {
        val innerW = width - PAD * 2
        val innerH = height - PAD * 2
        val hasBig = !w.value.isNullOrBlank() || !w.countdown.isNullOrBlank()
        val face = innerW >= 126f
        if (innerH < HEADER + 30f) return Plan(tiny = true, inline = hasBig, face = face && !hasBig)
        val sp = if (innerW < 110f) 22 else 28
        var room = innerH - HEADER
        val big = hasBig && room >= bigHeight(sp, !w.label.isNullOrBlank())
        if (big) room -= bigHeight(sp, !w.label.isNullOrBlank())

        // Rows a widget is about (a list, with nothing big) come before its buttons, up to three.
        var rows = 0
        fun rowsFit(want: Int) {
            if (want <= rows) return
            val gap = if (rows == 0) ROWS_GAP else 0f
            val more = minOf(want - rows, ((room - gap) / ROW).toInt().coerceAtLeast(0))
            if (more > 0) { room -= gap + more * ROW; rows += more }
        }
        if (!hasBig) rowsFit(minOf(w.rows.size, 3))

        val byWidth = ((innerW + BUTTON_GAP) / (BUTTON_MIN + BUTTON_GAP)).toInt()
        var buttons = 0
        if (w.buttons.isNotEmpty() && byWidth > 0 && room >= BUTTONS) { buttons = minOf(w.buttons.size, byWidth); room -= BUTTONS }
        val progress = w.progress != null && room >= PROGRESS
        if (progress) room -= PROGRESS
        rowsFit(w.rows.size)
        // Rows that don't fit are counted on the last line, in place of one that would.
        val more = if (rows in 2 until w.rows.size) { rows -= 1; w.rows.size - rows } else 0
        val note = !w.note.isNullOrBlank() && room >= NOTE
        return Plan(inline = hasBig && !big, big = big, bigSp = sp, note = note, progress = progress, rows = rows, more = more, buttons = buttons, face = face && (big || !hasBig))
    }
}

/** A countdown as it shows: words while it is days away, a ticking clock within a day, then "Now". */
internal sealed interface Countdown {
    /** Days away: "16 days", "2 d 5 h", until [changesAt]. */
    data class Words(val text: String, val changesAt: Instant) : Countdown
    /** Within a day: the clock ticks on its own (H:MM:SS), until [target]. */
    data class Ticking(val target: Instant) : Countdown
    data object Done : Countdown

    companion object {
        fun of(target: Instant, now: Instant): Countdown {
            val left = Duration.between(now, target)
            if (left.isZero || left.isNegative) return Done
            if (left < Duration.ofHours(24)) return Ticking(target)
            val hours = left.toHours()
            val days = hours / 24
            if (days >= 3) return Words("$days days", target.minus(Duration.ofDays(days)).plusSeconds(1))
            val h = hours % 24
            return Words(if (h == 0L) "$days d" else "$days d $h h", target.minus(Duration.ofHours(hours)).plusSeconds(1))
        }

        /** When a widget counting down to [target] must be drawn again; null once it says "Now". */
        fun nextChange(target: Instant, now: Instant): Instant? = when (val c = of(target, now)) {
            is Words -> c.changesAt
            is Ticking -> c.target.plusSeconds(1)
            Done -> null
        }
    }
}
