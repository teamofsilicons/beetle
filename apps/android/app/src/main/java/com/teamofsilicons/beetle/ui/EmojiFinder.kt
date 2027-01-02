package com.teamofsilicons.beetle.ui

import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.text.Normalizer
import kotlin.math.sqrt

/**
 * Finds an emoji by its name, its tags and what it means, on this phone and within a millisecond. What it knows is in
 * emoji.find (web/vendor/emoji/build.py says how that is made and laid out): every word that leads to an emoji, and 64
 * numbers for what each word and each emoji means. Nothing typed leaves the phone, and no model runs on it: a phrase
 * means the sum of its words.
 *
 * It is web/emoji-find.js in Kotlin, as the Apple and Windows apps have it in their languages: all of them change
 * together, and are held to the same finds (test/standins/emoji-finds.json).
 */
class EmojiFinder(file: ByteArray) {
    private val d: Int
    private val e: Int
    private val v: Int
    private val starts: IntArray
    private val posts: IntArray
    private val rare: IntArray
    private val to: IntArray
    private val strong: IntArray
    private val like: ByteArray
    private val emoji: ByteArray
    private val words: ByteArray
    private val text: ByteArray
    /** How long each emoji's row of numbers is. */
    private val long: FloatArray

    init {
        require(file.size > 20 && String(file, 0, 4, Charsets.US_ASCII) == "BEF1") { "Not an emoji.find" }
        val b = ByteBuffer.wrap(file).order(ByteOrder.LITTLE_ENDIAN)
        b.position(4)
        fun small() = b.short.toInt() and 0xffff
        d = small(); e = small(); v = b.int
        val p = b.int
        val t = b.int
        starts = IntArray(v + 1) { b.int }
        posts = IntArray(v + 1) { b.int }
        rare = IntArray(v) { small() }
        to = IntArray(p) { small() }
        strong = IntArray(p) { b.get().toInt() and 0xff }
        fun bytes(n: Int) = ByteArray(n).also { b.get(it) }
        like = bytes(e)
        emoji = bytes(e * d)
        words = bytes(v * d)
        text = bytes(t)
        long = FloatArray(e) { sqrt(square(emoji, it).toDouble()).toFloat() }
    }

    private fun square(of: ByteArray, i: Int): Int { var n = 0; for (k in i * d until (i + 1) * d) n += of[k] * of[k]; return n }
    private fun size(i: Int) = starts[i + 1] - starts[i]

    /** The words that begin with [k]. They are sorted. */
    private fun range(k: String): IntRange {
        fun first(past: Boolean): Int {
            var lo = 0
            var hi = v
            while (lo < hi) {
                val mid = (lo + hi) / 2
                val n = minOf(size(mid), k.length)
                // Less than `k`, the same as far as it goes, or more.
                var order = 0
                for (i in 0 until n) { order = text[starts[mid] + i] - k[i].code; if (order != 0) break }
                if (order == 0 && n < k.length) order = -1
                if (order < 0 || (past && order == 0)) lo = mid + 1 else hi = mid
            }
            return lo
        }
        return first(false) until first(true)
    }

    /** Whether several words, so far, may be a name or a phrase known here: ":ship i" goes on, ":done see you" is a sentence. */
    fun begins(q: String): Boolean = key(q).let { k -> k.isNotEmpty() && range(k).any { rare[it] >= 32768 } }

    /** What the words mean, as one row of numbers; null when none is known. One still being typed counts as the three most used that begin with it. */
    private fun meaning(q: String): DoubleArray? {
        val sum = DoubleArray(d)
        var any = false
        fun put(i: Int, much: Double) {
            val n = square(words, i)
            if (n == 0) return
            val by = much / sqrt(n.toDouble())
            for (k in 0 until d) sum[k] += words[i * d + k] * by
            any = true
        }
        fun look(k: String, open: Boolean) {
            val r = range(k)
            if (r.isEmpty()) return
            if (size(r.first) == k.length) { put(r.first, 1.0); return }
            if (!open || k.length < 2) return
            val best = ArrayList<IntArray>(4)
            for (i in r) {
                val n = rare[i] and 32767
                val at = best.indexOfFirst { n < it[0] }.let { if (it < 0) best.size else it }
                if (at < 3) { best.add(at, intArrayOf(n, i)); if (best.size > 3) best.removeAt(3) }
            }
            best.forEachIndexed { n, it -> put(it[1], 1.0 / (n + 1)) }
        }
        val whole = key(q)
        val all = parts(q)
        if (all.size < 2 || !range(whole).isEmpty()) look(whole, true) else all.forEachIndexed { n, w -> look(w, n == all.size - 1) }
        return if (any) sum else null
    }

    /**
     * The places (in emoji.json) of those that fit, best first: its name, then its tags and what people mean by the
     * word, then what means nearly the same.
     */
    fun find(q: String, most: Int = 40): List<Int> {
        val k = key(q)
        if (k.isEmpty()) return emptyList()
        val score = FloatArray(e)
        fun byWord(key: String, much: Double) {
            for (i in range(key)) {
                val whole = size(i) == key.length
                val done = key.length.toDouble() / size(i)
                for (p in posts[i] until posts[i + 1]) {
                    // A name, or what people mean by it, typed in full: that first, in its order. Else a begun name before a begun tag.
                    val n = strong[p]
                    val s = much * when {
                        whole -> if (n == 255) 3.0 else if (n >= 180) 1 + (n - 180) / 75.0 else n / 255.0
                        else -> (0.3 + 0.35 * done) * (n / 255.0) + if (n == 255) 0.1 else 0.0
                    }
                    if (s > score[to[p]]) score[to[p]] = s.toFloat()
                }
            }
        }
        byWord(k, 1.0)
        val all = parts(q)
        if (all.size > 1) all.forEach { if (it.length > 2) byWord(it, 0.5) }
        val m = meaning(q)
        val far = sqrt(m?.sumOf { it * it } ?: 0.0)
        val found = ArrayList<Pair<Double, Int>>()
        for (i in 0 until e) {
            var s = score[i].toDouble()
            if (m != null && long[i] > 0) {
                var dot = 0.0
                for (n in 0 until d) dot += m[n] * emoji[i * d + n]
                val near = dot / (far * long[i])
                if (near > 0.4) s += (near - 0.4) * 0.9
            }
            if (s > 0) found.add(s + like[i] / 1000.0 to i)
        }
        found.sortWith(compareByDescending<Pair<Double, Int>> { it.first }.thenBy { it.second })
        return found.take(most).map { it.second }
    }

    companion object {
        private val MARKS = Regex("\\p{M}+")
        private val GAPS = Regex("[\\s_-]+")

        /** Letters, digits and + alone: "ship it", "Ship_it" and "shipit" are one. -1 is a name of its own. */
        fun key(s: String): String {
            val plain = Normalizer.normalize(s, Normalizer.Form.NFD).replace(MARKS, "").lowercase()
            return if (plain.trim() == "-1") "-1" else plain.filter { it in 'a'..'z' || it in '0'..'9' || it == '+' }
        }
        private fun parts(q: String): List<String> = q.split(GAPS).map(::key).filter { it.isNotEmpty() }
    }
}
