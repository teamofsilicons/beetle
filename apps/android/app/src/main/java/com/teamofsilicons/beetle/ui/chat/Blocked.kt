package com.teamofsilicons.beetle.ui.chat

import com.teamofsilicons.beetle.data.BeetleJson
import com.teamofsilicons.beetle.data.Blocked
import com.teamofsilicons.beetle.data.Entry
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import java.time.Instant
import java.time.ZoneId
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.util.Locale

/**
 * A silicon that can't think: its provider is signed out, or has reached its limit ([Blocked], as
 * Beetle says it on the chat's first page and on the silicon's stream). Where "Thinking…" would be,
 * the chat then says so, for as long as something the person wrote is unanswered: nothing on opening
 * a chat that is all answered, and gone by itself once Beetle says the silicon can think again
 * (web/tab/tab.js stuckOver, stuckWords).
 */
object Stuck {
    /** `blocked` as an event or a page carries it: null, absent or unreadable is "it can think". */
    fun read(e: JsonElement?): Blocked? =
        (e as? JsonObject)?.let { runCatching { BeetleJson.decodeFromJsonElement(Blocked.serializer(), it) }.getOrNull() }

    private fun failed(e: Entry): Boolean = e.error.let { it != null && it !is JsonNull && (it as? JsonPrimitive)?.content !in listOf("", "false") }

    /**
     * Whether to say it, and for which failed turns: their ids (their own error lines give way to the
     * one line), or null when there is nothing to say. [entries]: the thread as Beetle holds it, oldest
     * first. [working]: a turn is live (the working indicator shows instead). [onTheWay]: a message of
     * the person's is still being sent, so what becomes of it is not known yet; one marked "Not
     * delivered" never reached the silicon and is not counted either way.
     */
    fun over(blocked: Blocked?, working: Boolean, onTheWay: Boolean, entries: List<Entry>): Set<String>? {
        if (blocked == null || working || onTheWay) return null
        val gone = HashSet<String>()
        for (e in entries.asReversed()) {
            // The silicon's turns with nothing said: failed ones, and ones that only worked.
            if (e.role == "silicon" && !e.bubbly) { if (failed(e)) gone.add(e.id); continue }
            return if (e.mine) gone else null
        }
        return null
    }

    fun listed(words: List<String>): String = if (words.size < 3) words.joinToString(" and ") else words.dropLast(1).joinToString(", ") + " and " + words.last()

    private val time = DateTimeFormatter.ofLocalizedTime(FormatStyle.SHORT)

    /** "Pebble can’t answer right now: Claude wants you to sign in again." and the like. [clock]: a time of day as the phone writes it. */
    fun words(
        b: Blocked, name: String, zone: ZoneId = ZoneId.systemDefault(), now: Instant = Instant.now(), locale: Locale = Locale.getDefault(),
        clock: (ZonedDateTime) -> String = { it.format(time) },
    ): String {
        val who = if (b.providers.isEmpty()) "its AI account" else listed(b.providers)
        val many = b.providers.size > 1
        if (b.reason != "limit") {
            if (!b.canFix) return "$name can’t answer right now: its ${if (b.providers.isEmpty()) "AI" else who} ${if (many) "accounts need" else "account needs"} a new sign-in." + if (b.custodian.isNullOrBlank()) "" else " ${b.custodian} can do that."
            return "$name can’t answer right now: $who ${if (many) "want" else "wants"} you to sign in again. Once you have, write to $name again."
        }
        val at = b.resets?.let { runCatching { Instant.parse(it) }.getOrNull() }?.atZone(zone)
        val back = when {
            at == null -> ""
            at.toLocalDate() == now.atZone(zone).toLocalDate() -> " ${if (many) "They’re" else "It’s"} back at ${clock(at)}."
            else -> " ${if (many) "They’re" else "It’s"} back on ${at.format(DateTimeFormatter.ofPattern("EEE, MMM d", locale))} at ${clock(at)}."
        }
        return "$name can’t answer right now: ${if (b.canFix) "your" else "its"} ${if (b.providers.isEmpty()) "AI" else who} ${if (many) "accounts have reached their limits" else "account has reached its limit"}.$back"
    }

    /** The one small way out, for someone who can take it: it opens the Home. */
    fun button(b: Blocked): String? = if (!b.canFix) null else if (b.reason == "limit") "Use another account" else "Sign in"
}
