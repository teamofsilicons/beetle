package com.teamofsilicons.beetle.home

import com.teamofsilicons.beetle.data.HomeAccount
import com.teamofsilicons.beetle.data.HomeView
import com.teamofsilicons.beetle.data.Provider
import kotlinx.serialization.Serializable

// What the Home says of itself, without a screen: the rings of what is left of an account, the ways a provider can
// be connected, and the words for both. The same as web/home.js and the iPhone's.

/** One way to connect a provider that runs many others' models: a key, a subscription, a server of their own. */
@Serializable
data class ConnectWay(val slot: String = "", val method: String = "", val name: String = "") {
    /** Omni's own names, in plain words: a key is a key, a device code is a sign-in (web/home.js, wayName). */
    val label: String get() = when (method) {
        "local" -> "Your own Ollama server"
        "device_code" -> "ChatGPT subscription"
        "api_key" -> name.replace(Regex("API Key$", RegexOption.IGNORE_CASE), "key")
        else -> name.replace(Regex("\\s*\\(OAuth\\)$", RegexOption.IGNORE_CASE), "")
    }
    /** Whose page the sign-in is on, when there is one. */
    val site: String? get() = when (method) { "device_code" -> "ChatGPT"; "api_key", "local" -> null; else -> label.ifBlank { null } }
}

/** What a provider's accounts did in the last day, hour by hour. */
@Serializable
data class ProviderUsage(val requests: Int = 0, val failed: Int = 0, val tokens: Long = 0, val hours: List<Int> = emptyList())

/**
 * What there is to choose from first; nothing for one that goes straight to its own sign-in. The same
 * subscription by a code or by an address to paste back: the code is the easier one.
 */
val Provider.choices: List<ConnectWay> get() =
    if (known || ways.size < 2) emptyList() else ways.filterNot { w -> w.method == "oauth" && ways.any { it.slot == w.slot && it.method == "device_code" } }

val HomeView.accounts: List<HomeAccount> get() = providers.flatMap { it.accounts }

data class Ring(val label: String, val left: Int, val resetAt: String?)

/**
 * At most two: the limit with the shortest window inside, the one with the longest outside. Of several
 * limits over the same window the one nearest its end.
 */
val HomeAccount.rings: List<Ring> get() {
    val byWindow = sortedMapOf<Double, Ring>()
    for (m in meters) {
        val left = m.leftPct ?: continue
        val span = m.windowSecs?.takeIf { it > 0 } ?: Double.POSITIVE_INFINITY
        if ((byWindow[span]?.left ?: Int.MAX_VALUE) > left) byWindow[span] = Ring(m.label?.ifBlank { null } ?: "Limit", left, m.resetAt)
    }
    val all = byWindow.values.toList()
    return if (all.size > 2) listOf(all.first(), all.last()) else all
}

/** The limit that will run out first. */
val HomeAccount.tightest: Int? get() = meters.mapNotNull { it.leftPct }.minOrNull()

/** The rings in words, for TalkBack. */
val HomeAccount.usageWords: String get() = (listOf(name) + rings.map { "${it.label} ${it.left}% left" }).filter { it.isNotBlank() }.joinToString(", ")

object HomeWords {
    enum class Kind { Bad, Warn }

    /** What is wrong with the Home, or worth knowing, over its accounts. */
    fun note(h: HomeView, problem: String?, name: String = "your Home"): Pair<String, Kind>? = when {
        !h.omni -> "This Beetle can’t run any models yet: Omni isn’t installed on it." to Kind.Bad
        !h.live -> "${name.replaceFirstChar(Char::uppercase)} is offline. Pull down to reconnect." to Kind.Warn
        problem != null -> "$problem Showing what was read last." to Kind.Warn
        !h.limitsAvailable -> "Account limits are unavailable right now." to Kind.Warn
        h.standIn -> "Accounts, replies and activity are simulated in stand-in mode." to Kind.Warn
        else -> null
    }

    fun about(p: Provider): String? = when {
        !p.ready -> p.message.ifBlank { "Not installed on this Home yet" }
        p.accounts.size == 1 -> "One is connected. Add another"
        p.accounts.isNotEmpty() -> "${p.accounts.size} are here. Add another"
        else -> p.about.ifBlank { p.by?.let { "By $it" } }
    }

    fun removing(a: HomeAccount, h: HomeView?, silicons: Boolean, org: String? = null): String {
        val whose = org?.let { "$it’s" } ?: "Your"
        return if (a.connected && silicons && h?.accounts?.count { it.connected } == 1) "It’s the only one in ${org?.let { "$it’s" } ?: "your"} Home, so ${org?.let { "its" } ?: "your"} silicons can’t think until you connect another. The account itself stays yours."
        else "$whose silicons stop using it. The account itself stays yours, and you can connect it again any time."
    }

    /** One line for the foot of the chats and the top of Settings: what matters most. */
    fun short(h: HomeView?): String? {
        if (h == null) return null
        val all = h.accounts
        val on = all.filter { it.connected }
        if (all.isEmpty()) return "Connect an AI account"
        if (on.size < all.size) return if (all.size - on.size == 1) "Sign in to your AI account" else "Sign in to ${all.size - on.size} AI accounts"
        val low = on.mapNotNull { a -> a.tightest?.let { a to it } }.minByOrNull { it.second } ?: return if (on.size == 1) "1 account connected" else "${on.size} accounts connected"
        return if (low.second <= 30) "${low.first.name}: ${low.second}% left" else if (on.size == 1) "${low.second}% left" else "${on.size} accounts, all fine"
    }

    /** "Opus, then GPT-5.1 and 2 more": what a kind of work tries. */
    fun tries(names: List<String>): String = when (names.size) {
        0 -> "Picked for you, from every account"
        1 -> names[0]
        else -> "${names[0]}, then ${names[1]}" + if (names.size > 2) " and ${names.size - 2} more" else ""
    }

    /** What a sign-in that didn't go through says: Beetle's own words, else what its status means. */
    fun why(message: String?, status: String?, site: String): String {
        if (!message.isNullOrBlank()) return message
        val s = status.orEmpty().lowercase()
        return when {
            "expire" in s || "timeout" in s -> "The time for it ran out. Start again, and $site gives you a new one."
            "denied" in s || "reject" in s -> "$site turned it down. Start again, and allow access when it asks."
            "cancel" in s -> "The sign-in was stopped before it was finished."
            else -> "That sign-in didn’t go through. Nothing was changed."
        }
    }
}
