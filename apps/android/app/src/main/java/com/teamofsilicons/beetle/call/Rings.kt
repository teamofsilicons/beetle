package com.teamofsilicons.beetle.call

import android.app.Application
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.os.SystemClock
import androidx.core.content.ContextCompat
import com.teamofsilicons.beetle.data.OnCall
import com.teamofsilicons.beetle.data.Prefs
import com.teamofsilicons.beetle.data.SessionStore
import com.teamofsilicons.beetle.data.obj
import com.teamofsilicons.beetle.data.str
import com.teamofsilicons.beetle.net.Api
import com.teamofsilicons.beetle.net.ApiError
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch
import kotlinx.serialization.json.jsonObject

/**
 * Who rings for a call coming in on this phone: Silicon Ring's own app, or Beetle. Ring's app can be
 * here and signed out, and then it would never ring, so Beetle is asked (server/oncall.js) when the
 * app comes up, after a sign-in, and when Ring's app comes or goes. What it said is kept: a call that
 * comes by push rings at once.
 */
class Rings(private val app: Application, private val api: Api, private val prefs: Prefs, private val store: SessionStore, private val scope: CoroutineScope) {
    @Volatile private var askedAt = 0L

    val here: Boolean get() = ringsHere(prefs.ringHere, ringAppSince(app), prefs.ringSaid)

    /** Asks again; whether calls ring in Beetle then. With no answer, what it said last stands. */
    suspend fun ask(): Boolean {
        if (store.current == null) return here
        val ringApp = ringAppSince(app)
        askedAt = SystemClock.elapsedRealtime()
        try {
            val said = api.get("/api/calls/rings?platform=android&ring_app=${ringApp != null}").jsonObject
            // Without `ring`, Ring itself could not be asked: that tells nothing new.
            if (ringApp == null) prefs.ringSaid = null
            else if (said.obj("ring") != null) said.str("by")?.let { prefs.ringSaid = "$ringApp:$it" }
        } catch (_: ApiError) { }
        return here
    }

    /** The app came to the front, or someone signed in: once in a while is enough. */
    fun check() {
        if (askedAt > 0 && SystemClock.elapsedRealtime() - askedAt < 15_000) return
        scope.launch { ask() }
    }

    /** Ring's app was put on this phone, or taken off it, while Beetle runs. */
    fun watch() {
        val changes = IntentFilter().apply { addAction(Intent.ACTION_PACKAGE_ADDED); addAction(Intent.ACTION_PACKAGE_REMOVED); addDataScheme("package") }
        ContextCompat.registerReceiver(app, object : BroadcastReceiver() {
            override fun onReceive(context: Context, intent: Intent) {
                if (intent.data?.schemeSpecificPart == Calls.RING_PACKAGE) scope.launch { ask() }
            }
        }, changes, ContextCompat.RECEIVER_EXPORTED)
    }

    companion object {
        /** When Ring's app was put here; null when it is not. */
        fun ringAppSince(context: Context): Long? = try {
            context.packageManager.getPackageInfo(Calls.RING_PACKAGE, 0).firstInstallTime
        } catch (_: PackageManager.NameNotFoundException) {
            null
        }
    }
}

/**
 * Whether calls ring in Beetle: as the carbon chose; else always without Ring's app ([ringApp], when
 * it was put here), and with it only when Beetle [said] that this very install does not ring for them.
 */
fun ringsHere(choice: Boolean?, ringApp: Long?, said: String?): Boolean = choice ?: (ringApp == null || said == "$ringApp:beetle")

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
