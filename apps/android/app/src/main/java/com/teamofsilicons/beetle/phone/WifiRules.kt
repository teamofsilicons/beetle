package com.teamofsilicons.beetle.phone

import com.teamofsilicons.beetle.data.Rule
import java.time.Instant

/** How long a Wi-Fi rule waits before it may fire again: a network can drop and come back in seconds. */
const val WIFI_QUIET_SECONDS = 3 * 60L

/**
 * The rules that fire when the phone joins the network [name] ([connected]) or leaves it: rules on
 * Wi-Fi, not paused, for that event, whose network is part of the name (any case: "home" fires for
 * "Home 5G"), and that didn't fire in the last few minutes.
 */
fun wifiFires(rules: List<Rule>, name: String, connected: Boolean, now: Instant): List<Rule> =
    linkFires(rules, "wifi", name, connected, now, WIFI_QUIET_SECONDS) { it.network }

/**
 * A network's name as the carbon knows it, from how Android gives it: in quotes when it is text.
 * Null when Android doesn't say ("<unknown ssid>": no network, or Beetle may not know).
 */
fun wifiName(raw: String?): String? {
    val s = raw?.trim().orEmpty()
    if (s.isEmpty() || s == "<unknown ssid>" || s == "0x") return null
    return (if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) s.substring(1, s.length - 1) else s).takeIf { it.isNotBlank() }
}

/**
 * What happened between the network the phone was on ([before], null for none) and the one it is
 * on [now]: it left the first, then joined the second. Each is the network's name and whether it connected.
 */
fun wifiChanges(before: String?, now: String?): List<Pair<String, Boolean>> =
    if (before == now) emptyList() else listOfNotNull(before?.let { it to false }, now?.let { it to true })
