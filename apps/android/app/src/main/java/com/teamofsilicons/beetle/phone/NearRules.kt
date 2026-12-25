package com.teamofsilicons.beetle.phone

import com.teamofsilicons.beetle.data.NearPlace
import com.teamofsilicons.beetle.data.Rule
import kotlinx.serialization.Serializable
import java.time.Instant
import java.util.Locale
import kotlin.math.asin
import kotlin.math.cos
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt

/** A place a rule on a kind of place watches for: the geofence's id, whose rule it is, and how near counts. */
data class NearFence(val id: String, val rule: String, val place: NearPlace, val radius: Float)

/**
 * What the phone keeps of its rules on a kind of place ("near a flower shop"): where it last asked
 * Beetle for the places around it and what it [wanted] then, what Beetle [found] for each rule, the
 * places it is [inside] of now (a rule fires on coming near, not again while staying), and when
 * each rule last [fired].
 */
@Serializable
data class NearKept(
    val lat: Double = 0.0,
    val lng: Double = 0.0,
    val at: Long = 0,
    val wanted: String = "",
    val found: Map<String, List<NearPlace>> = emptyMap(),
    val inside: Set<String> = emptySet(),
    val fired: Map<String, Long> = emptyMap(),
)

/** Rules on a kind of place, the part that can be tried without a phone. */
object Near {
    /** The geofence around where the phone last asked: leaving it means the places around it are others now. */
    const val AREA = "near|area"
    const val AREA_RADIUS = 800f
    /** Asked again after this long even without moving: shops open and close. */
    const val STALE_MS = 24 * 3600_000L
    /** Android gives an app 100 geofences, and the carbon's own places come first. */
    const val MOST = 40

    /** Every kind of place the rules wait for, also inside several conditions (named "<rule>#0", "#1"…). */
    fun rules(rules: List<Rule>): List<Rule> = Conditions.nears(rules).filter { !it.paused && it.whenOf.kind == "near" && !it.whenOf.what.isNullOrBlank() }

    /** What the rules look for, as words: when they change, the places are asked for again. */
    fun wanted(rules: List<Rule>): String = rules(rules).map { r ->
        val b = r.whenOf.beside
        "${r.id}:${r.whenOf.what}:${withinOf(r)}" + r.whenOf.tags.joinToString("") { ":$it" } + (b?.let { ":by ${it.what} ${it.tags} ${it.within}" } ?: "")
    }.sorted().joinToString("|")

    fun withinOf(r: Rule): Float = (r.whenOf.within ?: 400.0).toFloat().coerceIn(50f, 3000f)
    private fun againOf(r: Rule): Long = (r.whenOf.again ?: 180.0).toLong().coerceIn(1, 10080)

    /** A place as the phone remembers being inside it, for one rule. */
    fun key(rule: String, p: NearPlace): String = "$rule ${p.name}@${String.format(Locale.US, "%.4f,%.4f", p.lat, p.lng)}"

    /** The geofences to watch: around each place Beetle found for each rule, the nearest first, [most] at most. */
    fun fences(rules: List<Rule>, found: Map<String, List<NearPlace>>, most: Int = MOST): List<NearFence> =
        // Given the rules or what [rules] made of them: taken apart once is taken apart.
        rules(rules).flatMap { r -> found[r.id].orEmpty().mapIndexed { i, p -> NearFence("near|${r.id}|$i", r.id, p, withinOf(r)) } }
            .sortedBy { it.place.meters ?: Double.MAX_VALUE }.take(most.coerceAtLeast(0))

    /** A geofence's id back into its rule and which of its places: null for any other geofence. */
    fun parse(id: String): Pair<String, Int>? {
        val parts = id.split('|')
        if (parts.size != 3 || parts[0] != "near") return null
        return parts[2].toIntOrNull()?.let { parts[1] to it }
    }

    /** Whether the places Beetle found are still the ones around: asked for the same, not long ago, and not far from here. */
    fun fresh(k: NearKept?, wanted: String, lat: Double?, lng: Double?, nowMs: Long): Boolean =
        k != null && k.wanted == wanted && nowMs - k.at < STALE_MS && (lat == null || lng == null || meters(lat, lng, k.lat, k.lng) < AREA_RADIUS)

    /** Whether [rule] may fire now: not while paused, and not until its `again` minutes have passed since it [last] did. */
    fun mayFire(rule: Rule, last: Instant?, now: Instant): Boolean =
        !rule.paused && (last == null || !last.plusSeconds(againOf(rule) * 60).isAfter(now))

    /** Metres between two spots on the map. */
    fun meters(lat1: Double, lng1: Double, lat2: Double, lng2: Double): Double {
        val r = 6_371_000.0
        val a = sin(Math.toRadians(lat2 - lat1) / 2).pow(2) + cos(Math.toRadians(lat1)) * cos(Math.toRadians(lat2)) * sin(Math.toRadians(lng2 - lng1) / 2).pow(2)
        return 2 * r * asin(sqrt(a))
    }

    /** "a flower shop", "an ATM": what a rule waits for, as it reads in a sentence. */
    fun a(what: String): String = (if (what.firstOrNull()?.lowercaseChar() in setOf('a', 'e', 'i', 'o', 'u')) "an " else "a ") + what
}
