package com.teamofsilicons.beetle.ui.chat

import java.util.Locale
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.roundToLong

// How a file on its way up stands, in the web chat's words (web/tab/tab.js uploadWords, submit).
// Nothing here draws: it is the part that can be tried without a phone.

/** One file being uploaded: the bytes that have gone of its [size] (-1: not known), since [began]. */
data class Upload(val sent: Long = 0, val size: Long = -1, val began: Long = 0) {
    /** How much of it has gone, 0 to 1 (0 while its size is not known). */
    val part: Float get() = if (size > 0) (sent.toDouble() / size).coerceIn(0.0, 1.0).toFloat() else 0f
    /** Every byte has gone: Beetle is putting the file away (it hands it on to Silicon DM's store). */
    val finishing: Boolean get() = size > 0 && sent >= size
}

/**
 * "2.1 of 8.4 MB · 25%", with the time left once that is worth saying (more than about 5 s, after
 * the first second and a half); "Starting…" before the first byte and "Finishing…" after the last.
 */
fun uploadWords(u: Upload, nowMs: Long): String {
    if (u.sent <= 0) return "Starting…"
    if (u.finishing) return "Finishing…"
    val small = u.size in 1 until 1_000_000 || (u.size <= 0 && u.sent < 1_000_000)
    fun n(v: Long): String = when {
        small -> (v / 1000.0).roundToLong().toString()
        else -> String.format(Locale.US, if (u.size in 1 until 10_000_000) "%.1f" else "%.0f", v / 1e6)
    }
    val unit = if (small) "KB" else "MB"
    if (u.size <= 0) return "${n(u.sent)} $unit sent"
    val took = (nowMs - u.began) / 1000.0
    val left = if (took > 1.5) ((u.size - u.sent) / (u.sent / took)).roundToLong() else 0
    val time = when {
        left >= 60 -> " · ${ceil(left / 60.0).toLong()} min left"
        left >= 5 -> " · $left s left"
        else -> ""
    }
    return "${n(u.sent)} of ${n(u.size)} $unit · ${floor(u.part * 100.0).toInt()}%$time"
}

/** What a tap on Send says while files are still going up: how far along they are, all together. */
fun stillUploading(going: Collection<Upload>): String {
    val all = going.sumOf { it.size.coerceAtLeast(0) }
    val part = if (all > 0) going.sumOf { it.sent.coerceAtMost(it.size.coerceAtLeast(0)) }.toDouble() / all else 0.0
    return "Still uploading (${floor(part * 100).toInt()}%). One moment."
}
