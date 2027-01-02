package com.teamofsilicons.beetle.data

import kotlin.math.max
import kotlin.math.roundToLong

/**
 * Turns of a silicon that only worked, with nothing said between them, are one line of the chat: "Worked 6 min · 24 steps".
 * The same rule in every app (the web's: web/tab/tab.js, `runs`).
 */
object WorkRuns {
    /** It worked and said nothing. A turn that failed or was stopped is not one of these: it is seen on its own. */
    fun only(e: Entry): Boolean = e.role == "silicon" && !e.bubbly && e.steps.isNotEmpty() && !failed(e) && e.stopReason != "cancelled"

    private fun failed(e: Entry): Boolean = when (val x = e.error) {
        null, kotlinx.serialization.json.JsonNull -> false
        is kotlinx.serialization.json.JsonPrimitive -> x.content.isNotEmpty() && x.content != "false"
        else -> true
    }

    /** Two turns, one right after the other, are on one line. */
    fun together(a: Entry, b: Entry): Boolean = only(a) && only(b) && (a.from?.id ?: "") == (b.from?.id ?: "")

    /** The time and the steps of all of them. */
    fun words(turns: List<Entry>): String {
        val n = turns.sumOf { it.steps.size }
        return "Worked${time(turns.map { it.ms ?: 0 })?.let { " $it" } ?: ""} · $n step${if (n == 1) "" else "s"}"
    }

    /** "16s", "6 min", "1 h 5 min"; null when none of them kept it. */
    fun time(ms: List<Long>): String? {
        val all = ms.sum()
        if (all <= 0) return null
        val s = (all / 1000.0).roundToLong()
        if (s < 60) return "${max(1, s)}s"
        val m = (s / 60.0).roundToLong()
        return if (m < 60) "$m min" else "${m / 60} h" + if (m % 60 == 0L) "" else " ${m % 60} min"
    }
}
