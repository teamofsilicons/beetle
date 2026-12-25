package com.teamofsilicons.beetle.phone

import com.teamofsilicons.beetle.data.NearPlace
import com.teamofsilicons.beetle.data.Rule
import com.teamofsilicons.beetle.data.RuleWhen
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId

// A rule's condition made of others: all of these, any of them, not that (server/conditions.js says
// what each is). Worked out on the phone from what it knows of itself, so it holds offline too. What
// the phone can't tell counts as unknown (null), and an unknown never fires a rule.

/** What the phone knows of itself at one moment. Null: it can't tell. */
data class Facts(
    val now: Instant = Instant.now(),
    /** The saved places it is inside of. */
    val inside: Set<String>? = null,
    /** Whether it is near one of the places a `near` condition looks for, by [Conditions.nearKey]. */
    val near: Map<String, Boolean> = emptyMap(),
    /** The Bluetooth devices connected now. */
    val bluetooth: List<String>? = null,
    /** The Wi-Fi network's name, "" when on none; [wifiKnown] is false when it may not be read. */
    val wifi: String? = null,
    val wifiKnown: Boolean = false,
    /** 0 to 1. */
    val battery: Double? = null,
    val charging: Boolean? = null,
    /** The names of the apps installed, in lower case. */
    val apps: Set<String>? = null,
    /** Everything it tells of itself (Beetle's `signals`), by name. */
    val signals: Map<String, JsonElement> = emptyMap(),
    val zone: ZoneId = ZoneId.systemDefault(),
)

object Conditions {
    /** Everything a rule may be made of that is worked out here (KINDS in server/conditions.js), told as the phone registers. */
    val KINDS = listOf("place", "near", "time", "bluetooth", "wifi", "between", "app", "battery", "charging", "signal", "beside", "all", "any", "not")
    private val WEIGHED = setOf("between", "app", "battery", "charging", "signal")

    /** How long after its moment a time still counts, when the phone was off or Beetle asleep at it. */
    val GRACE: Duration = Duration.ofMinutes(30)

    /** A condition that names no `again` still stays quiet this long: a car, a headset or a network can drop and come back in seconds. */
    val QUIET: Duration = Duration.ofMinutes(3)

    /** Kinds worked out here as a whole. The older ones, alone, have watchers of their own (a geofence, an alarm). */
    fun weighed(w: RuleWhen): Boolean = w.group != null || w.kind in WEIGHED

    fun leaves(w: RuleWhen): List<RuleWhen> = if (w.group == null) listOf(w) else w.parts.flatMap(::leaves)

    /** The kinds of place a rule waits for, as Beetle is asked for them: inside several conditions, the rule's id and which one it is ("r_1#0"). */
    fun nears(rules: List<Rule>): List<Rule> = rules.flatMap { r ->
        if (r.whenOf.group == null) listOf(r) else leaves(r.whenOf).filter { it.kind == "near" }.mapIndexed { i, w -> r.copy(id = "${r.id}#$i", whenOf = w) }
    }

    /** What a `near` condition looks for, so what is known of one is told from another's. */
    fun nearKey(w: RuleWhen): String = listOf(w.what, w.within, w.beside?.what, w.beside?.within, w.beside?.tags).joinToString("|")

    /** Whether it holds, or null when the phone can't tell. */
    fun holds(w: RuleWhen, f: Facts): Boolean? {
        when (w.group) {
            "all" -> { val got = w.parts.map { holds(it, f) }; return if (false in got) false else if (got.isEmpty() || null in got) null else true }
            "any" -> { val got = w.parts.map { holds(it, f) }; return if (true in got) true else if (got.isEmpty() || null in got) null else false }
            "not" -> return w.parts.firstOrNull()?.let { holds(it, f) }?.not()
        }
        return when (w.kind) {
            "place" -> f.inside?.let { inside -> w.place?.let { p -> inside.any { it.equals(p, ignoreCase = true) } != (w.event == "exit") } }
            "near" -> f.near[nearKey(w)]
            "bluetooth" -> named(w.device) { d -> f.bluetooth?.let { on -> on.any { it.contains(d, ignoreCase = true) } != (w.event == "disconnect") } }
            "wifi" -> named(w.network) { n -> if (!f.wifiKnown) null else f.wifi.orEmpty().contains(n, ignoreCase = true) != (w.event == "disconnect") }
            "time" -> time(w, f)
            "between" -> between(w, f)
            "battery" -> f.battery?.let { b -> within(b, w.below?.let(::share), w.above?.let(::share)) }
            "charging" -> f.charging?.let { it == (w.on ?: true) }
            "app" -> named(w.name) { n -> f.apps?.let { (n.lowercase() in it) == (w.installed ?: true) } }
            "signal" -> signal(w, f.signals[w.name.orEmpty()])
            else -> null
        }
    }

    private inline fun named(s: String?, of: (String) -> Boolean?): Boolean? = s?.trim()?.takeIf { it.isNotEmpty() }?.let(of)

    /** 0.2 and 20 both mean a fifth. */
    private fun share(v: Double) = if (v > 1) v / 100 else v

    private fun within(v: Double, below: Double?, above: Double?): Boolean? =
        if (below == null && above == null) null else (below == null || v < below) && (above == null || v > above)

    private fun signal(w: RuleWhen, v: JsonElement?): Boolean? {
        if (v == null || v is JsonNull) return null
        if (w.below != null || w.above != null) return (v as? JsonPrimitive)?.doubleOrNull?.let { within(it, w.below, w.above) }
        val want = w.wanted as? JsonPrimitive ?: return null
        if (want is JsonNull) return null
        if (v is JsonArray) return v.any { (it as? JsonPrimitive)?.contentOrNull.equals(want.contentOrNull, ignoreCase = true) }
        val has = v as? JsonPrimitive ?: return null
        val (a, b) = has.flag to want.flag
        if (a != null && b != null) return a == b
        // "headphones is true", when what is known is their name.
        if (b != null) return if (has.isString) has.content.isNotBlank() == b else null
        val (x, y) = has.doubleOrNull to want.doubleOrNull
        if (x != null && y != null) return kotlin.math.abs(x - y) < 1e-9
        return has.content.equals(want.content, ignoreCase = true)
    }

    private val JsonPrimitive.flag: Boolean? get() = if (isString) null else booleanOrNull

    // ---------- time ----------

    private val WEEK = listOf("mon", "tue", "wed", "thu", "fri", "sat", "sun")

    /** "24:00" is the end of the day. */
    fun minutes(s: String?): Int? {
        val p = s?.trim()?.split(':') ?: return null
        val h = p.getOrNull(0)?.toIntOrNull() ?: return null
        val m = p.getOrNull(1)?.toIntOrNull() ?: return null
        return (h * 60 + m).takeIf { h in 0..24 && m in 0..59 && it <= 1440 }
    }

    private fun zoneOf(w: RuleWhen, f: ZoneId): ZoneId = w.tz?.let { runCatching { ZoneId.of(it) }.getOrNull() } ?: f
    private fun on(w: RuleWhen, day: LocalDate): Boolean {
        val days = w.days.map { it.lowercase().take(3) }
        return days.isEmpty() || WEEK[day.dayOfWeek.value - 1] in days
    }
    private fun moment(minutes: Int, day: LocalDate, zone: ZoneId): Instant =
        if (minutes == 1440) day.plusDays(1).atStartOfDay(zone).toInstant() else day.atTime(minutes / 60, minutes % 60).atZone(zone).toInstant()

    /** When it begins and ends on the day it began: one that ends before it begins runs past midnight. */
    private fun span(w: RuleWhen, day: LocalDate, zone: ZoneId): Pair<Instant, Instant>? {
        val a = minutes(w.from) ?: return null
        val b = minutes(w.to) ?: return null
        return moment(a, day, zone) to moment(b, if (b <= a) day.plusDays(1) else day, zone)
    }

    private fun between(w: RuleWhen, f: Facts): Boolean? {
        val zone = zoneOf(w, f.zone)
        val today = f.now.atZone(zone).toLocalDate()
        if (minutes(w.from) == null || minutes(w.to) == null) return null
        return listOf(today, today.minusDays(1)).any { d -> on(w, d) && span(w, d, zone)!!.let { (a, b) -> f.now >= a && f.now < b } }
    }

    /** A moment holds from when it comes, for as long as it is still worth acting on. */
    private fun time(w: RuleWhen, f: Facts): Boolean? {
        w.at?.let { at -> val t = runCatching { Instant.parse(at) }.getOrNull() ?: return null; return f.now >= t && f.now < t + GRACE }
        val m = minutes(w.time) ?: return null
        val zone = zoneOf(w, f.zone)
        val today = f.now.atZone(zone).toLocalDate()
        return listOf(today, today.minusDays(1)).any { d -> on(w, d) && moment(m, d, zone).let { t -> f.now >= t && f.now < t + GRACE } }
    }

    /** The next moment after [now] at which a time in it begins or ends to hold: when the phone looks at it again. */
    fun nextLook(w: RuleWhen, now: Instant, zone: ZoneId = ZoneId.systemDefault()): Instant? {
        val marks = leaves(w).flatMap { leaf ->
            leaf.at?.let { at -> val t = runCatching { Instant.parse(at) }.getOrNull(); return@flatMap if (t == null) emptyList() else listOf(t, t + GRACE) }
            if (leaf.kind != "time" && leaf.kind != "between") return@flatMap emptyList()
            val z = zoneOf(leaf, zone)
            val today = now.atZone(z).toLocalDate()
            (-1L..8L).map { today.plusDays(it) }.filter { on(leaf, it) }.flatMap { d ->
                if (leaf.kind == "between") span(leaf, d, z)?.toList().orEmpty() else minutes(leaf.time)?.let { moment(it, d, z) }?.let { listOf(it, it + GRACE) }.orEmpty()
            }
        }
        return marks.filter { it > now }.minOrNull()
    }

    // ---------- when a rule begins to hold ----------

    /** One rule against the last look: what it is now, for the next look, and whether it fires. */
    data class Look(val held: Boolean?, val fires: Boolean)

    /**
     * It fires as it begins to hold: it did not when the phone last looked ([before]), and does now.
     * What holds already as a rule arrives (no [before]) is not news, and what can't be told now
     * leaves things as they were. After it fired it stays quiet for its `again` minutes; beginning
     * to hold within them is not saved up for later.
     */
    fun look(r: Rule, before: Boolean?, f: Facts, last: Instant? = r.firedAt?.let { runCatching { Instant.parse(it) }.getOrNull() }): Look {
        val now = holds(r.whenOf, f) ?: return Look(before, false)
        val quiet = r.whenOf.again?.let { Duration.ofMinutes(it.toLong().coerceIn(1, 10080)) } ?: QUIET
        return Look(now, now && before == false && !r.paused && (last == null || last + quiet <= f.now))
    }

    /** Another condition than last time is another rule: what was known of the old one says nothing. */
    fun heldKey(r: Rule): String = "${r.id}|${r.whenOf.hashCode()}"

    /**
     * The places it is inside of: as its last location says ([at] that moment), but for those whose
     * geofence told since ([news]: when, above zero for arriving and below for leaving).
     */
    fun insideNow(inside: Set<String>?, at: Long, news: Map<String, Long>): Set<String>? {
        val since = news.filter { kotlin.math.abs(it.value) > at }
        if (inside == null && since.isEmpty()) return null
        return inside.orEmpty() - since.filter { it.value < 0 }.keys + since.filter { it.value > 0 }.keys
    }

    /** What the phone is near of what [r] waits for, nearest first: told with the rule as it fires. */
    fun reached(r: Rule, k: NearKept?): NearPlace? {
        if (k == null) return null
        return nears(listOf(r)).flatMap { n -> k.found[n.id].orEmpty().filter { Near.key(n.id, it) in k.inside } }.minByOrNull { it.meters ?: Double.MAX_VALUE }
    }
}
