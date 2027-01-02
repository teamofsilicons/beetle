package com.teamofsilicons.beetle.call

import com.teamofsilicons.beetle.data.CallDevice
import com.teamofsilicons.beetle.data.CallOffer
import com.teamofsilicons.beetle.data.OnCall

// A call sent from one of the carbon's devices to another, which is asked whether to take it
// (server/oncall.js). What is worked out about it, without anything of Android.

/** Where the call here can go: their other devices that can be reached, and Silicon Ring's own app on this phone. */
data class Places(
    val to: List<CallDevice> = emptyList(),
    /** Ring's app is on this phone. */
    val ringHere: Boolean = false,
    /** Ring's app here, as Ring knows it: null when it can't be reached, or it is not certain which one is this phone's. */
    val ring: CallDevice? = null,
) {
    val any: Boolean get() = to.isNotEmpty() || ringHere
}

/** Ring doesn't say which of its Android devices is this phone: with Ring's app here ([ringHere]) and only one of them, it is that one. */
fun placesOf(devices: List<CallDevice>, ringHere: Boolean): Places {
    val mine = devices.filter { ringHere && it.app == "Ring" && it.platform == "android" }.singleOrNull()
    return Places(devices.filter { it.reachable && it.id.isNotBlank() && it !== mine }, ringHere, mine?.takeIf { it.reachable && it.id.isNotBlank() })
}

/** "Pixel 9 · Ring": Ring's app and Beetle can be on the same device. */
fun placeWords(d: CallDevice): String = nameOf(d.name, d.app).let { if (d.app == "Ring" && !d.name.isNullOrBlank()) "$it · Ring" else it }

fun nameOf(name: String?, app: String?): String = name?.ifBlank { null } ?: app?.ifBlank { null } ?: "another device"

/** How long an offer stands here: as Beetle says, and never more than a minute. */
fun offerLasts(expiresInMs: Long?): Long = expiresInMs?.takeIf { it > 0 }?.coerceAtMost(60_000) ?: 60_000

/** What the device that sent the call says when it stays: nothing when it was taken, or taken back by themselves. */
fun notTaken(reason: String?, to: String): String? = when (reason) {
    "declined" -> "Not taken on $to."
    "expired" -> "No answer on $to."
    else -> null
}

/** "Bo", or "Bo and 2 others". */
fun callWith(o: CallOffer): String = o.with.label.ifBlank { "Your call" } + if (o.group && o.count > 0) " and ${o.count} other${if (o.count == 1) "" else "s"}" else ""

/** "From iPhone 17", where the call is now. */
fun offerFrom(o: CallOffer): String? = o.from?.let { it.name?.ifBlank { null } ?: it.app?.ifBlank { null } }?.let { "From $it" }

fun CallOffer.asCall() = OnCall(ringid = ringid, state = "active", with = with, group = group, count = count, device = from, video = video, account = account)
