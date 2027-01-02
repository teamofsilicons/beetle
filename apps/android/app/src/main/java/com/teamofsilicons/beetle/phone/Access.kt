package com.teamofsilicons.beetle.phone

import com.teamofsilicons.beetle.data.Device
import com.teamofsilicons.beetle.data.PhoneCap
import com.teamofsilicons.beetle.data.PhoneSilicon
import com.teamofsilicons.beetle.data.PhoneState
import com.teamofsilicons.beetle.data.Who
import com.teamofsilicons.beetle.data.json
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject

// Who may use what: Beetle guards each part of the phone (a "cap") per silicon, and the phone's
// own Android settings have to be on as well. The words for the first, and the steps for the second.

/** The parts of the phone, in the order they are shown. */
val CAPS = listOf("notify", "location", "bluetooth", "wifi", "triggers", "widgets", "sensors", "apps", "calendar", "reminders", "contacts", "health", "photos", "media", "device", "clipboard")

private val LABELS = mapOf(
    "notify" to "Notifications", "location" to "Location", "bluetooth" to "Bluetooth", "wifi" to "Wi-Fi", "triggers" to "Triggers", "widgets" to "Widgets",
    "sensors" to "Sensors", "apps" to "Installed apps", "calendar" to "Calendar", "reminders" to "Reminders", "contacts" to "Contacts", "health" to "Health", "photos" to "Photos",
    "media" to "Media", "device" to "Device settings", "clipboard" to "Clipboard", "terminal" to "Terminal", "files" to "Files", "control" to "Control apps", "screen" to "Screen", "automation" to "Automation",
)

/**
 * One silicon and one part, as Beetle takes it: [from] is this phone's own id, where it is said of this
 * phone (it then turns on by itself what Android still has off), and [target] what Beetle calls the
 * device it is said of ([here]: this one). Said of neither, it is for all of them.
 */
fun accessBody(cap: String, value: String, from: String?, here: String?, target: String?): JsonObject =
    json(cap to value, "from" to from, "target" to (target ?: here.takeIf { from != null }))

/** What Beetle is told when they answer a silicon's request: with the parts they were shown, so a yes covers those and no more. */
fun answerBody(answer: String, from: String, shown: List<String>?): JsonObject =
    json("answer" to answer, "from" to from, "caps" to shown?.ifEmpty { null })

// ---------- always allow, ask each time, deny ----------

const val ALWAYS = "always"
const val EACH = "ask"
const val DENY = "deny"

/** The words for a choice, the same in every Beetle. */
fun choiceWords(choice: String?): String = when (choice) {
    ALWAYS -> "Always allow"
    EACH -> "Ask each time"
    DENY -> "Deny"
    "folders" -> "Always in folders…"
    else -> "Not chosen yet"
}

/** What can be chosen for a part. To ask is a notification itself, so for those there is no asking each time. */
fun choicesFor(cap: String): List<String> = if (cap == "notify") listOf(ALWAYS, DENY) else listOf(ALWAYS, EACH, DENY)

/** The choice as it shows: a part open to all their silicons is allowed until they choose. */
fun choiceShown(mode: String, choice: String?): String? = choice ?: if (mode == "all") ALWAYS else null

/** One choice for one silicon and one part, as Beetle takes it: always said of one device ([target], else [here]). */
fun choiceBody(cap: String, choice: String, from: String?, here: String?, target: String?): JsonObject =
    json("from" to from, "target" to (target ?: here), "choices" to json(cap to choice))

/** The same choice in the marks from before there were three, which the rest of the app still reads. */
fun markOf(choice: String): String = when (choice) { DENY -> "no"; ALWAYS, EACH, "folders" -> "yes"; else -> "ask" }

/** [s] once [choice] was made of [cap] on this phone: at once, before Beetle answers. */
fun choseOf(s: PhoneSilicon, cap: String, choice: String): PhoneSilicon =
    s.copy(access = s.access + (cap to markOf(choice)), choices = s.choices.orEmpty() + (cap to choice))

/** [d] once [choice] was made of [handle] and [cap] on it. */
fun choseOn(d: Device, handle: String, cap: String, choice: String): Device =
    saidOn(d, handle, cap, markOf(choice)).copy(choices = d.choices.orEmpty() + (handle to d.choices?.get(handle).orEmpty() + (cap to choice)))

/** Who has which choice, in a line: "Always allow: Scout · Deny: Mira and Ada"; only the choice where it is the same for all. */
fun choicesLine(all: List<Pair<String, String?>>): String {
    val groups = listOf(ALWAYS, "folders", EACH, DENY).map { c -> c to all.filter { it.second == c }.map { it.first } }.filter { it.second.isNotEmpty() }
    if (groups.isEmpty()) return choiceWords(null)
    if (groups.size == 1 && groups[0].second.size == all.size) return choiceWords(groups[0].first)
    return groups.joinToString(" · ") { (c, who) -> "${choiceWords(c)}: ${listed(if (who.size > 3) who.take(2) + "${who.size - 2} more" else who)}" }
}

/** A button under what a silicon wants now: what it says, and what Beetle is told ([yes]: this one goes ahead). */
enum class PermitAnswer(val id: String, val words: String, val yes: Boolean) {
    Always(ALWAYS, "Always allow", true),
    Each("each", "Ask each time", true),
    Deny(DENY, "Deny", false),
    Once("once", "Allow this one", true),
    No("no", "Don’t allow", false);

    companion object {
        fun of(id: String?): PermitAnswer? = entries.firstOrNull { it.id == id }
    }
}

/** What a silicon can do most harm with: asking each time stands first there. */
private val HARD = setOf("terminal", "files", "control", "automation")

/** The buttons, in their order: the first time the choice itself, later Allow or not for this one. */
fun permitAnswers(part: String?, choice: String?): List<PermitAnswer> = when {
    choice == EACH -> listOf(PermitAnswer.Once, PermitAnswer.No, PermitAnswer.Always)
    part == "notify" -> listOf(PermitAnswer.Always, PermitAnswer.Deny)
    part in HARD -> listOf(PermitAnswer.Each, PermitAnswer.Always, PermitAnswer.Deny)
    else -> listOf(PermitAnswer.Always, PermitAnswer.Each, PermitAnswer.Deny)
}

/** The same buttons for a silicon that asks to use parts ([caps]) before it does anything. */
fun requestAnswers(caps: List<String>): List<PermitAnswer> = permitAnswers(caps.firstOrNull { it in HARD } ?: caps.singleOrNull(), null)

/** What shows once a change of who may use what didn't get there: all of that as Beetle last said it ([confirmed]), the rest as it is. */
fun undone(shown: PhoneState, confirmed: PhoneState): PhoneState =
    shown.copy(silicons = confirmed.silicons, caps = confirmed.caps, allCaps = confirmed.allCaps, devices = confirmed.devices)

/** [d] once [value] was said of [handle] and [cap] on it: at once, before Beetle answers. */
fun saidOn(d: Device, handle: String, cap: String, value: String): Device =
    d.copy(access = d.access + (handle to d.access[handle].orEmpty() + (cap to value)), marks = d.marks + (handle to d.marks[handle].orEmpty() + (cap to value)))

/** Whether [got] is told of this phone, which Beetle calls [here]: not when it is another one of the same sign-in. */
fun aboutHere(got: PhoneState, here: String?): Boolean = got.here == here || (here == null && got.devices.count { !it.computer } < 2)

/** What Android leaves of a part, where it is less than its name says. */
fun limits(cap: String): String? = when (cap) {
    "media" -> "Play, pause, skip and volume. Android tells an app what is playing only if it may read all your notifications, and Beetle does not ask for that."
    "clipboard" -> "Copying for you at any time, and reading only with Beetle open."
    "health" -> "Read only, from Health Connect."
    "photos" -> "Only the photos or the album you choose."
    "apps" -> "Only which apps you have, not what is in them."
    else -> null
}

private val TO = mapOf(
    "notify" to "notify you", "location" to "see your location", "bluetooth" to "see your Bluetooth devices", "wifi" to "see your Wi-Fi network", "triggers" to "set triggers", "widgets" to "make widgets",
    "sensors" to "read the sensors", "apps" to "see which apps you have", "calendar" to "use your calendar", "contacts" to "see your contacts", "health" to "read your health data",
    "photos" to "see photos you pick", "media" to "control what is playing", "device" to "change device settings", "clipboard" to "use the clipboard",
)

/** "Pebble would like to use your calendar, to plan your week.": Beetle writes it ([AccessRequest.says]); this is for one from before it did. */
fun asks(who: String, caps: Collection<String>, why: String): String {
    val what = "$who would like to ${listed(ordered(caps).map { TO[it] ?: capLabel(it).lowercase() })}"
    val reason = why.trim().trimEnd('.')
    return when {
        reason.isEmpty() -> "$what."
        LEADS.any { reason.startsWith(it, ignoreCase = true) } -> "$what, ${reason.replaceFirstChar { it.lowercase() }}."
        else -> "$what. “$reason”"
    }
}
private val LEADS = listOf("to ", "so ", "for ", "because ", "when ", "while ", "if ")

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
    /** The newer parts this phone has, each "on" or "ask" (Android still has it off). One that is not here, the phone has not. */
    val parts: Map<String, String> = emptyMap(),
    /** Which photos silicons may see was chosen. */
    val photosChosen: Boolean = true,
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
    /** One question of Android's for each of these. */
    Movement, Calendar, Contacts, Health,
    /** Which photos, or which album: Beetle's own question, and Android's picker. */
    Photos,
}

/**
 * What [caps] still need from Android on this phone that can be asked for now, in order. A step
 * that only makes sense after another (all the time, after while open) shows once that one is done,
 * so whoever walks through them asks again after each.
 */
fun stepsFor(caps: Collection<String>, can: PhoneCan, exactOffered: Boolean = true, photosOffered: Boolean = true): List<Step> {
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
        "sensors" -> if (can.parts[cap] == "ask") steps += Step.Movement
        "calendar" -> if (can.parts[cap] == "ask") steps += Step.Calendar
        "contacts" -> if (can.parts[cap] == "ask") steps += Step.Contacts
        "health" -> if (can.parts[cap] == "ask") steps += Step.Health
        "photos" -> if (!can.photosChosen && !photosOffered) steps += Step.Photos
    }
    return steps.toList()
}

/** The parts among [caps] whose own Android setting is still off on this phone (alarms to the minute are never missed). */
fun lacking(caps: Collection<String>, can: PhoneCan): List<String> = ordered(caps).filter { stepsFor(listOf(it), can).isNotEmpty() }
