package com.teamofsilicons.beetle.phone

import com.teamofsilicons.beetle.data.Rule
import com.teamofsilicons.beetle.data.RuleWhen
import java.time.Instant

/** How long a Bluetooth rule waits before it may fire again: a car or headset can drop and come back. */
const val BLUETOOTH_QUIET_SECONDS = 3 * 60L

/**
 * The rules that fire when the device [name] connects ([connected]) or disconnects: rules on
 * Bluetooth, not paused, for that event, whose device is part of the name (any case: "honda"
 * fires for "Honda HR-V"), and that didn't fire in the last few minutes.
 */
fun bluetoothFires(rules: List<Rule>, name: String, connected: Boolean, now: Instant): List<Rule> =
    linkFires(rules, "bluetooth", name, connected, now, BLUETOOTH_QUIET_SECONDS) { it.device }

/** The same for anything the phone connects to by name: a Bluetooth device, a Wi-Fi network ([wanted] is the name a rule waits on). */
internal fun linkFires(rules: List<Rule>, kind: String, name: String, connected: Boolean, now: Instant, quiet: Long, wanted: (RuleWhen) -> String?): List<Rule> {
    val event = if (connected) "connect" else "disconnect"
    return rules.filter { r ->
        val w = r.whenOf
        val part = wanted(w)?.trim().orEmpty()
        val last = r.firedAt?.let { runCatching { Instant.parse(it) }.getOrNull() }
        !r.paused && w.kind == kind && (w.event ?: "connect") == event && part.isNotEmpty() &&
            name.contains(part, ignoreCase = true) && (last == null || last.isBefore(now.minusSeconds(quiet)))
    }
}
