package com.teamofsilicons.beetle.ui

import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.util.Locale

/** Times as Beetle's lists show them: the time today, then the day this week, then the date. */
object When {
    private val zone: ZoneId get() = ZoneId.systemDefault()
    private val time = DateTimeFormatter.ofLocalizedTime(FormatStyle.SHORT)
    private val day = DateTimeFormatter.ofPattern("EEE", Locale.getDefault())
    private val date = DateTimeFormatter.ofPattern("d MMM", Locale.getDefault())
    private val longDate = DateTimeFormatter.ofPattern("EEEE, d MMMM", Locale.getDefault())

    fun parse(iso: String?): Instant? = iso?.let { runCatching { Instant.parse(it) }.getOrNull() }

    fun short(iso: String?): String {
        val t = parse(iso) ?: return ""
        val at = t.atZone(zone)
        val today = LocalDate.now(zone)
        return when {
            at.toLocalDate() == today -> at.format(time)
            at.toLocalDate().isAfter(today.minusDays(6)) -> at.format(day)
            else -> at.format(date)
        }
    }

    private val exactly = DateTimeFormatter.ofLocalizedDateTime(FormatStyle.MEDIUM, FormatStyle.SHORT)
    private val toTheSecond = DateTimeFormatter.ofLocalizedDateTime(FormatStyle.MEDIUM, FormatStyle.MEDIUM)

    /** The day and the time, as a message's Info says them. */
    fun exact(iso: String?): String? = parse(iso)?.atZone(zone)?.format(exactly)

    /** To the second, with the time as it was written: for looking into a message. */
    fun stamp(iso: String?): String = parse(iso)?.atZone(zone)?.let { "${it.format(toTheSecond)} · $iso" }.orEmpty()

    fun clock(iso: String?): String = parse(iso)?.atZone(zone)?.format(time).orEmpty()

    /** The day by its name and the time, with the year when it isn't this one: "Friday, 1 January, 10:13 PM". */
    fun dayAndTime(iso: String?): String {
        val t = parse(iso)?.atZone(zone) ?: return ""
        return "${t.format(if (t.year == LocalDate.now(zone).year) longDate else DateTimeFormatter.ofPattern("EEEE, d MMMM yyyy", Locale.getDefault()))}, ${t.format(time)}"
    }

    /** "Fri 10:13 PM": a time within days. */
    fun weekday(iso: String?): String = parse(iso)?.atZone(zone)?.let { "${it.format(day)} ${it.format(time)}" }.orEmpty()

    /** The line between days in a chat: "Today", "Yesterday", or the date. */
    fun dayLine(iso: String?): String {
        val d = parse(iso)?.atZone(zone)?.toLocalDate() ?: return ""
        val today = LocalDate.now(zone)
        return when (d) {
            today -> "Today"
            today.minusDays(1) -> "Yesterday"
            else -> d.format(longDate)
        }
    }

    /** The month something is from, as a heading over what was shared then. */
    fun month(iso: String?): String {
        val d = parse(iso)?.atZone(zone)?.toLocalDate() ?: return ""
        val today = LocalDate.now(zone)
        return when {
            d.year == today.year && d.month == today.month -> "This month"
            d.year == today.year -> d.format(DateTimeFormatter.ofPattern("LLLL", Locale.getDefault()))
            else -> d.format(DateTimeFormatter.ofPattern("LLLL yyyy", Locale.getDefault()))
        }
    }

    fun sameDay(a: String?, b: String?): Boolean {
        val x = parse(a)?.atZone(zone)?.toLocalDate()
        val y = parse(b)?.atZone(zone)?.toLocalDate()
        return x != null && x == y
    }

    fun minutesApart(a: String?, b: String?): Long {
        val x = parse(a) ?: return Long.MAX_VALUE
        val y = parse(b) ?: return Long.MAX_VALUE
        return kotlin.math.abs(Duration.between(x, y).toMinutes())
    }

    /** "2 h 14 min", "3 days", "40 min": how long until a limit starts over (web/home.js until). */
    fun until(iso: String?): String {
        val t = parse(iso) ?: return ""
        val s = Duration.between(Instant.now(), t).seconds
        return when {
            s <= 60 -> "under a minute"
            s < 3600 -> "${Math.round(s / 60.0)} min"
            s < 86400 -> {
                val h = s / 3600
                val m = Math.round((s % 3600) / 60.0)
                if (m > 0) "$h h $m min" else "$h h"
            }
            else -> {
                val d = Math.round(s / 86400.0)
                "$d day${if (d == 1L) "" else "s"}"
            }
        }
    }

    fun ago(iso: String?): String {
        val t = parse(iso) ?: return "never"
        val s = Duration.between(t, Instant.now()).seconds
        return when {
            s < 60 -> "just now"
            s < 3600 -> "${s / 60} min ago"
            s < 86400 -> "${s / 3600} h ago"
            else -> short(iso)
        }
    }

    fun duration(ms: Long): String {
        val s = (ms / 1000).coerceAtLeast(0)
        return "%d:%02d".format(s / 60, s % 60)
    }
}

fun bytes(n: Long?): String {
    if (n == null || n <= 0) return ""
    val kb = n / 1024.0
    return when {
        kb < 1 -> "$n B"
        kb < 1024 -> "${Math.round(kb)} KB"
        kb < 1024 * 1024 -> "%.1f MB".format(kb / 1024)
        else -> "%.1f GB".format(kb / 1024 / 1024)
    }
}
