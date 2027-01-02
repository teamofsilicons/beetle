package com.teamofsilicons.beetle.call

import android.content.Context
import android.content.pm.PackageManager
import com.teamofsilicons.beetle.data.OnCall

/**
 * Whether a call coming in rings in Beetle on this phone: it does, whether Silicon Ring's own app is here too or not,
 * until the carbon turns it off here. Nothing chosen (null) is not off.
 */
fun ringsHere(choice: Boolean?): Boolean = choice ?: true

/** Under the switch in Settings. */
fun ringsWords(on: Boolean): String = if (on) "Calls ring here, and you can answer them here" else "Off: calls ring everywhere else you use Beetle"

/** Silicon Ring's own app is on this phone: a call can be handed to it. */
fun ringAppHere(context: Context): Boolean = try {
    context.packageManager.getPackageInfo(Calls.RING_PACKAGE, 0)
    true
} catch (_: PackageManager.NameNotFoundException) {
    false
}

/**
 * The call they are on, to be moved here: none while this phone has one. One Beetle says is on this
 * phone, while it is not, was cut off as Beetle closed, and can be gone back to; not one let go of
 * here ([over]), which Beetle has yet to hear of.
 */
fun elsewhere(on: List<OnCall>, client: String, busy: Boolean, over: Set<String> = emptySet()): OnCall? =
    if (busy) null else on.firstOrNull { it.state != "voicemail" && it.ringid.isNotBlank() && !(isHere(it, client) && it.ringid in over) }

/** Whether Beetle says the call is on this very phone. */
fun isHere(c: OnCall, client: String): Boolean = c.here || c.client == client

/** "On a call with Scout and 2 others · iPhone 17"; without the device when it is this one ([here]). */
fun onCallWords(c: OnCall, here: Boolean = false): String {
    val others = if (c.group && c.count > 0) " and ${c.count} other${if (c.count == 1) "" else "s"}" else ""
    return "${if (here) "Still on" else "On"} a call with ${c.with.label.ifBlank { "someone" }}$others" + (c.device?.name?.takeIf { it.isNotBlank() && !here }?.let { " · $it" } ?: "")
}

fun movedTo(device: String?): String = "Moved to ${device?.takeIf { it.isNotBlank() } ?: "another device"}"
