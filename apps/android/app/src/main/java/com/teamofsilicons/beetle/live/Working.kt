package com.teamofsilicons.beetle.live

import android.app.ForegroundServiceStartNotAllowedException
import android.content.Context
import android.content.Intent
import android.os.Build
import android.util.Log
import androidx.core.content.ContextCompat
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.accounts.Seat
import com.teamofsilicons.beetle.data.Entry
import com.teamofsilicons.beetle.data.Who
import com.teamofsilicons.beetle.notify.Notifier
import java.util.concurrent.ConcurrentHashMap

/**
 * Silicons at work on something the carbon just asked. While Beetle is on screen the chat shows it;
 * once the carbon leaves, [WorkingService] follows the work as a Live Update (a chip in the status
 * bar, the steps in the shade) until the answer comes, and shows the answer as a notification.
 */
object Working {
    /** [seat]: the account that waits for it. */
    data class Wait(val seat: Seat, val key: String, val title: String, val who: Who, val since: Long) { val id: String get() = idOf(seat, key) }

    /** What a wait goes by here: several accounts can wait for silicons of one name. */
    private fun idOf(seat: Seat, key: String) = if (seat.slot.isEmpty()) key else "${seat.slot}|$key"

    private const val PATIENCE = 15 * 60_000L          // after this, the background look tells of the answer instead
    private val waits = ConcurrentHashMap<String, Wait>()

    /**
     * Whether [e], as it comes in live, is an answer. A message handed over again, because it was
     * edited, pinned or given an emoji, is not: it is an older one, and nobody is told of it.
     */
    fun answers(e: Entry): Boolean = !e.mine && e.bubbly && !e.changed

    /** The carbon sent [key]'s silicon something: an answer is on its way. */
    fun expect(key: String, title: String, who: Who) {
        if (!key.startsWith("s:")) return
        // A muted silicon works unseen: no Live Update follows it from the shade.
        val seat = Beetle.seat
        if (seat.repo.item(key)?.muted == true) return
        waits[idOf(seat, key)] = Wait(seat, key, title, who, System.currentTimeMillis())
    }

    /** The answer came (or the work stopped). */
    fun answered(key: String) { waits.remove(idOf(Beetle.seat, key)) }

    fun pending(): List<Wait> {
        val now = System.currentTimeMillis()
        waits.values.removeAll { now - it.since > PATIENCE }
        return waits.values.sortedBy { it.since }
    }

    fun waitOf(key: String): Wait? = waits[idOf(Beetle.seat, key)]

    /** Beetle left the screen: if a silicon is still on the carbon's message, follow it from the shade. */
    fun onBackground(context: Context) {
        if (pending().isEmpty() || !Notifier.allowed(context)) return
        try {
            ContextCompat.startForegroundService(context, Intent(context, WorkingService::class.java))
        } catch (e: Exception) {
            // Android may not let it start from the background; the background look tells of the answer later.
            if (Build.VERSION.SDK_INT >= 31 && e is ForegroundServiceStartNotAllowedException) Log.i("BeetleWorking", "Not allowed to follow from the background")
            else Log.w("BeetleWorking", "Could not follow the work", e)
        }
    }

    /** Beetle is on screen again: the chat shows the work, so the shade need not. */
    fun onForeground(context: Context) {
        runCatching { context.stopService(Intent(context, WorkingService::class.java)) }
    }

    /** The account's sign-in is gone: nothing of its silicons is followed any more. Those of the others still are. */
    fun forget(context: Context) {
        val seat = Beetle.seat
        if (!waits.values.removeAll { it.seat === seat }) return
        onForeground(context)
        if (!Beetle.foreground) onBackground(context)
    }
}
