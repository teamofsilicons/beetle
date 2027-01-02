package com.teamofsilicons.beetle.org

import java.text.Normalizer
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlin.math.roundToInt

// What the pages about organizations say and check, apart from how they are drawn (web/org-parts.js, web/org-invite.js).

/** As Silicon Organizations has both an organization's id and a handle in it. */
object OrgId {
    private val VALID = Regex("^[a-z0-9_-]{3,30}$")
    const val RULE = "Use 3 to 30 of a-z, 0-9, - and _."
    fun valid(id: String): Boolean = VALID.matches(id)

    /** The id a name suggests. */
    fun slug(text: String): String = Normalizer.normalize(text, Normalizer.Form.NFKD).replace(Regex("[\\u0300-\\u036f]"), "").lowercase()
        .replace(Regex("[^a-z0-9_-]+"), "-").replace(Regex("^-+"), "").take(30).replace(Regex("-+$"), "")

    /** What is typed into its box, as it is kept. */
    fun clean(typed: String): String = typed.lowercase().replace(Regex("^(c|si):"), "").replace(Regex("\\s"), "-").replace(Regex("[^a-z0-9_-]"), "").take(30)
}

/** "Design, Support and Sales". */
fun listed(words: List<String>): String = if (words.size < 2) words.firstOrNull().orEmpty() else "${words.dropLast(1).joinToString(", ")} and ${words.last()}"

fun plural(n: Int, one: String, many: String = one + "s"): String = "$n ${if (n == 1) one else many}"

/** Who it comes from, and the teams it gives: "Alex invited you to Design". */
fun invitedBy(by: String?, teams: List<String>): String = listOf(
    if (by.isNullOrBlank()) "" else "$by invited you",
    if (teams.isEmpty()) "" else "${if (by.isNullOrBlank()) "To" else "to"} ${listed(teams)}",
).filter { it.isNotEmpty() }.joinToString(" ")

// ---------- what an organization can see ----------

/** What it sees, what it might see, and what it never sees (docs/sensitive-words.md, 7): a title and a text each. */
fun theySee(name: String): List<Pair<String, String>> = listOf(
    "When and how much, not what." to "Owners and admins see when you use Beetle here, on what kind of device, which silicons you talk to and how much, and when you’re on calls. They don’t see your messages.",
    "With one exception." to "A silicon keeps a log of its work, and what you wrote to it can be in there. Whoever looks after that silicon can open the log, and opening it is noted.",
    "Your individual account stays yours." to "$name sees nothing in it.",
)

/** The silicons of one Home share their files: said wherever somebody decides something by it. */
fun oneHome(name: String) = "$name’s silicons share one Home and can read each other’s files."
const val TELL_ONLY = "So tell a silicon only what people who use the others may know too."

// ---------- inviting ----------

private val EMAIL = Regex("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$")
private val PERSON = Regex("^(c:)?[a-z0-9][\\w.-]{1,78}$", RegexOption.IGNORE_CASE)
/** An email address, or somebody's id. */
fun isWho(to: String): Boolean = EMAIL.matches(to) || PERSON.matches(to)

/** The handle somebody gets unless another is typed: what stands before the @, or their own id. */
fun handleFrom(to: String): String = OrgId.slug(to.trim().removePrefix("c:").substringBefore('@').substringBefore('.'))

/** Those in a list that was pasted. */
fun whoIn(text: String): List<String> = text.split(Regex("[\\s,;<>]+")).filter { it.isNotEmpty() && isWho(it) }

/** What an invitation's address says, whoever's Beetle it was copied from: the kind of link and what it is for, or null. */
fun linkIn(text: String?): Pair<String, String>? =
    Regex("#/(org/join|org/invite|invite|join)/([\\w.~%-]{6,200})").find(text.orEmpty().trim())?.let { it.groupValues[1] to it.groupValues[2] }

/** "in 4 days", "within the hour". */
fun timeLeft(until: Instant, now: Instant = Instant.now()): String {
    val hours = (until.toEpochMilli() - now.toEpochMilli()) / 3_600_000.0
    return if (hours < 1) "within the hour" else if (hours < 24) "in ${plural(hours.roundToInt(), "hour")}" else "in ${plural((hours / 24).roundToInt(), "day")}"
}

fun instant(iso: String?): Instant? = runCatching { Instant.parse(iso) }.getOrNull()

/** "14 January", with the year where it is another one. */
fun day(at: Instant?): String {
    val d = at?.atZone(ZoneId.systemDefault())?.toLocalDate() ?: return ""
    return d.format(DateTimeFormatter.ofPattern(if (d.year == LocalDate.now().year) "d MMMM" else "d MMMM yyyy", Locale.getDefault()))
}

/** One line about a link: "Into Design · Used 3 of 10 · Ends in 4 days · Asks first". */
fun OrgLink.words(gives: Boolean = true, now: Instant = Instant.now()): String {
    val end = instant(endsAt)
    return listOfNotNull(
        if (gives && teams.isNotEmpty()) "Into ${listed(teams.map { it.name })}" else null,
        if (max != null) "Used $used of $max" else if (used > 0) "Used ${plural(used, "time")}" else null,
        if (end == null) "Doesn’t end" else if (end > now) "Ends ${timeLeft(end, now)}" else "Ended",
        if (ask) "Asks first" else null,
    ).joinToString(" · ")
}
