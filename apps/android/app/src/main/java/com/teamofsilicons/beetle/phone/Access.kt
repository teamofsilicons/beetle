package com.teamofsilicons.beetle.phone

import com.teamofsilicons.beetle.data.PhoneCap
import com.teamofsilicons.beetle.data.PhoneSilicon
import com.teamofsilicons.beetle.data.Who
import kotlinx.serialization.Serializable

// Who may use what: Beetle guards each part of the phone (a "cap") per silicon, and the phone's
// own Android settings have to be on as well. The words for the first, and the steps for the second.

/** The parts of the phone, in the order they are shown. */
val CAPS = listOf("notify", "location", "bluetooth", "wifi", "triggers", "widgets")

private val LABELS = mapOf("notify" to "Notifications", "location" to "Location", "bluetooth" to "Bluetooth", "wifi" to "Wi-Fi", "triggers" to "Triggers", "widgets" to "Widgets")

/** A part's name: Beetle's own when it sent one, else the phone's. */
fun capLabel(cap: String, caps: List<PhoneCap> = emptyList()): String =
    caps.firstOrNull { it.id == cap }?.label?.takeIf { it.isNotBlank() } ?: LABELS[cap] ?: cap.replaceFirstChar { it.uppercase() }

/** "Location", "Location and Triggers", "Location, Wi-Fi and Triggers" */
fun listed(words: List<String>): String = if (words.size < 2) words.joinToString("") else words.dropLast(1).joinToString(", ") + " and " + words.last()

/** The parts in the order they are shown, each once, by name. */
fun capWords(ids: Collection<String>, caps: List<PhoneCap> = emptyList()): String = listed(ordered(ids).map { capLabel(it, caps) })

fun ordered(ids: Collection<String>): List<String> = CAPS.filter { it in ids } + ids.filter { it !in CAPS }.distinct()

/** Whether a silicon may use a part now: never when it is off or the silicon is blocked; else when it is open to all, or the silicon is on its list. */
fun may(mode: String, mark: String?): Boolean = mode != "off" && mark != "no" && (mode == "all" || mark == "yes")

/**
 * Which parts a silicon still asks the carbon for, as a sentence for the top of Phone tools: the
 * parts open only to an allow list. What a phone gives any app without asking (Bluetooth, Wi-Fi,
 * triggers, widgets) is open to all their silicons unless they say otherwise, so "each asks you
 * first" is true only of the rest. Null when nothing is asked for (all open, or off), or from a
 * Beetle that sends no parts.
 */
fun asksFor(caps: List<PhoneCap>): String? {
    val asked = caps.filter { it.mode == "list" }.map { it.id }
    if (asked.isEmpty()) return null
    if (asked.size == caps.size) return "Each asks you first."
    return "They ask you first for ${listed(ordered(asked).map { capLabel(it, caps).let { l -> if (l == "Wi-Fi" || l == "Bluetooth") l else l.lowercase() } })}."
}

/** What a part's mode means, in a line under the choice. */
fun modeWords(mode: String): String = when (mode) {
    "all" -> "Every silicon of yours may use it, unless you block one."
    "off" -> "No silicon may use it, and none can ask."
    else -> "Only the silicons you allow. The others ask you first."
}

/**
 * How one silicon stands with a part, as the choice shows it: where a part is open to everyone a
 * silicon that was never marked is in (allowed), and "ask" is no choice there.
 */
fun markShown(mode: String, mark: String?): String = if (mode == "all" && (mark == null || mark == "ask")) "yes" else mark ?: "ask"

/** Who has a part, in a few words: "Scout, Mira", "Scout, Mira and 2 more", "Everyone", "Everyone but Scout", "Off", "Nobody yet". */
fun whoHas(cap: PhoneCap, silicons: List<PhoneSilicon>): String {
    fun names(list: List<PhoneSilicon>) = list.map { it.name.ifBlank { it.handle } }
    return when (cap.mode) {
        "off" -> "Off"
        "all" -> {
            val blocked = names(silicons.filter { it.access[cap.id] == "no" })
            when {
                blocked.isEmpty() -> "Everyone"
                blocked.size <= 2 -> "Everyone but " + listed(blocked)
                else -> "Everyone but ${blocked.size}"
            }
        }
        else -> {
            val on = names(silicons.filter { it.access[cap.id] == "yes" })
            when {
                on.isEmpty() -> "Nobody yet"
                on.size <= 2 -> on.joinToString(", ")
                else -> on.take(2).joinToString(", ") + " and ${on.size - 2} more"
            }
        }
    }
}

/** What one silicon may use now, in a few words: "Location, Wi-Fi", "Everything", "Nothing yet". */
fun hasWhat(s: PhoneSilicon, caps: List<PhoneCap>): String {
    val has = caps.filter { may(it.mode, s.access[it.id]) }
    return when {
        has.isEmpty() -> "Nothing yet"
        has.size == caps.size -> "Everything"
        else -> has.joinToString(", ") { capLabel(it.id, caps) }
    }
}

/** What this phone lets Beetle do, as Android says it now. */
data class PhoneCan(
    val notify: Boolean = false,
    /** off, foreground (only while Beetle is open) or always. */
    val location: String = "off",
    /** Precise location: Android names the Wi-Fi network only with it. */
    val precise: Boolean = false,
    /** The phone's own location switch. */
    val locationOn: Boolean = true,
    /** Android can watch places (Google Location Accuracy is on). */
    val places: Boolean = true,
    val hasBluetooth: Boolean = true,
    val bluetooth: Boolean = false,
    val hasWifi: Boolean = true,
    val exactAlarms: Boolean = false,
    val sdk: Int = 36,
) {
    /** Beetle can see the Wi-Fi network's name, in the background too: to Android that is where the phone is. */
    val wifi: Boolean get() = hasWifi && location == "always" && precise && locationOn
}

/**
 * Parts of the phone a silicon was allowed somewhere else (the web, another phone), or has already,
 * that this phone still has off in Android's own settings: Beetle asks to turn them on, over the page.
 * [silicon] waits on them (null when a part was opened to all); [notes] are their notifications' keys.
 */
@Serializable
data class PhoneOwed(val caps: List<String> = emptyList(), val silicon: Who? = null, val notes: List<String> = emptyList()) {
    /** With what another notice asks for as well: every part once, and the silicon that asked last. */
    fun adding(more: Collection<String>, silicon: Who?, note: String): PhoneOwed =
        PhoneOwed(ordered((caps + more).distinct()), silicon ?: this.silicon, (notes + note).distinct())
}

/** One thing to ask Android (and so the carbon) for. */
enum class Step {
    /** Notifications allowed. */
    Notifications,
    /** Location while Beetle is open, precise. */
    Location,
    /** Location all the time: Beetle's own word on why, then Android's page. */
    Always,
    /** The phone's location switch and Google Location Accuracy, which Play services offers to turn on. */
    Accuracy,
    /** "Nearby devices", for Bluetooth (Android 12+). */
    Nearby,
    /** Alarms to the minute: nice to have, so offered once and never again. */
    ExactAlarms,
}

/**
 * What [caps] still need from Android on this phone that can be asked for now, in order. A step
 * that only makes sense after another (all the time, after while open) shows once that one is done,
 * so whoever walks through them asks again after each.
 */
fun stepsFor(caps: Collection<String>, can: PhoneCan, exactOffered: Boolean = true): List<Step> {
    val steps = LinkedHashSet<Step>()
    fun location(precise: Boolean) {
        when {
            can.location == "off" || (precise && !can.precise) -> steps += Step.Location
            can.location == "foreground" -> steps += Step.Always
            !can.locationOn || (!precise && !can.places) -> steps += Step.Accuracy
        }
    }
    for (cap in ordered(caps)) when (cap) {
        "notify" -> if (!can.notify) steps += Step.Notifications
        "location" -> location(precise = false)
        "bluetooth" -> if (can.hasBluetooth && !can.bluetooth && can.sdk >= 31) steps += Step.Nearby
        "wifi" -> if (can.hasWifi) location(precise = true)
        "triggers" -> if (!can.exactAlarms && !exactOffered && can.sdk >= 31) steps += Step.ExactAlarms
    }
    return steps.toList()
}

/** The parts among [caps] whose own Android setting is still off on this phone (alarms to the minute are never missed). */
fun lacking(caps: Collection<String>, can: PhoneCan): List<String> = ordered(caps).filter { stepsFor(listOf(it), can).isNotEmpty() }
