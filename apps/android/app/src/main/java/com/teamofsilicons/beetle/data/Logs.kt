package com.teamofsilicons.beetle.data

import kotlinx.serialization.Serializable
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

// A silicon's logs (web/logs.js): everything Beetle kept of what its runner logged, newest last.
// Nothing here touches Android, so it is tried by unit tests.

/** One line; [p] is its place in the log, by which a line that came two ways is shown once. */
@Serializable
data class LogLine(val at: String = "", val level: String = "out", val line: String = "", val p: String = "")

/** A page of lines, oldest first. [older]: where the page before is asked for; none at the log's start. */
@Serializable
data class LogPage(val items: List<LogLine> = emptyList(), val older: String? = null, val begins: String? = null)

/** The lines on screen, and where the ones before them are. */
class LogBook(private val most: Int = MOST) {
    var lines: List<LogLine> = emptyList()
        private set
    /** Where the lines before those shown are; null at the log's start. */
    var older: String? = null
        private set
    /** When the very first line kept was logged. */
    var begins: String? = null
        private set
    private val seen = HashSet<String>()

    private fun fresh(items: List<LogLine>) = items.filter { it.p.isEmpty() || seen.add(it.p) }

    /** The newest page, from scratch: on opening, and whenever the filter changes. */
    fun start(page: LogPage) {
        seen.clear()
        lines = fresh(page.items)
        older = page.older
        begins = page.begins
    }

    /** The page before what is shown, put above it. */
    fun earlier(page: LogPage) {
        lines = fresh(page.items) + lines
        older = page.older
        begins = page.begins ?: begins
    }

    /** A line as it is logged: whether it is shown (it matches [q] and is not here already). */
    fun add(x: LogLine, q: String = ""): Boolean {
        if (!matches(x, q)) return false
        if (x.p.isNotEmpty() && !seen.add(x.p)) return false
        lines = lines + x
        // Following the newest, the oldest lines go; the ones before what is left are read from its place.
        if (lines.size > most + 200) {
            val at = (lines.size - most until lines.size).firstOrNull { lines[it].p.isNotEmpty() }
            if (at != null) {
                lines.subList(0, at).forEach { if (it.p.isNotEmpty()) seen.remove(it.p) }
                older = lines[at].p
                lines = lines.subList(at, lines.size).toList()
            }
        }
        return true
    }

    /**
     * The live stream dropped and is back: the newest page read again. When it reaches back to a line
     * already shown, what was logged meanwhile goes in after it, in order (true). When it does not, the
     * gap is too wide to patch and the page becomes what is shown, from the newest again (false).
     */
    fun catchUp(page: LogPage): Boolean {
        val last = lines.lastOrNull { it.p.isNotEmpty() }?.p
        val joins = last != null && (page.items.any { it.p.isNotEmpty() && it.p in seen } || page.older == null || notAfter(page.older, last))
        if (!joins) { start(page); return false }
        val missed = page.items.filter { it.p.isNotEmpty() && it.p !in seen && !notAfter(it.p, last!!) }
        missed.forEach { seen.add(it.p) }
        lines = lines + missed
        return true
    }

    companion object {
        const val MOST = 4000

        fun matches(x: LogLine, q: String): Boolean {
            val w = q.trim().lowercase()
            return w.isEmpty() || x.line.lowercase().contains(w) || x.level.lowercase() == w
        }

        private fun placeOf(p: String?): Pair<Long, Long>? {
            val m = Regex("^(-?\\d+):(\\d+)$").find(p ?: "") ?: return null
            return (m.groupValues[1].toLongOrNull() ?: return null) to (m.groupValues[2].toLongOrNull() ?: return null)
        }

        /** Whether place [a] is at or before place [b] in the log. */
        fun notAfter(a: String?, b: String?): Boolean {
            val x = placeOf(a) ?: return false
            val y = placeOf(b) ?: return false
            return x.first < y.first || (x.first == y.first && x.second <= y.second)
        }

        /** How a line is coloured: trouble red, a warning amber, the runner's own notes grey, the rest plain. */
        fun tone(level: String): String = when (level.lowercase()) {
            "error" -> "error"
            "warning", "warn" -> "warning"
            "start", "stop", "event", "turn" -> "quiet"
            else -> "plain"
        }

        /** "Logs begin 12 Dec, 08:27": said once the first line kept is on screen. The year only when it is another one. */
        fun beginWords(begins: String?, zone: ZoneId = ZoneId.systemDefault(), now: Instant = Instant.now()): String {
            val at = runCatching { Instant.parse(begins) }.getOrNull()?.atZone(zone) ?: return "Start of the logs"
            val year = if (at.year == now.atZone(zone).year) "" else " ${at.year}"
            return "Logs begin ${at.dayOfMonth} ${at.format(DateTimeFormatter.ofPattern("MMM", Locale.getDefault()))}$year, ${at.format(DateTimeFormatter.ofPattern("HH:mm"))}"
        }

        /** The day a line belongs under, and its time to the second. */
        fun dayOf(iso: String, zone: ZoneId = ZoneId.systemDefault()): String =
            runCatching { Instant.parse(iso).atZone(zone).toLocalDate().toString() }.getOrDefault("")
        fun dayWords(iso: String, zone: ZoneId = ZoneId.systemDefault()): String =
            runCatching { Instant.parse(iso).atZone(zone).format(DateTimeFormatter.ofPattern("EEE, d MMM yyyy", Locale.getDefault())) }.getOrDefault("")
        fun timeWords(iso: String, zone: ZoneId = ZoneId.systemDefault()): String =
            runCatching { Instant.parse(iso).atZone(zone).format(DateTimeFormatter.ofPattern("HH:mm:ss")) }.getOrDefault("")
    }
}
