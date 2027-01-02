package com.teamofsilicons.beetle.today

import android.content.Context
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.accounts.Seat
import com.teamofsilicons.beetle.accounts.own
import com.teamofsilicons.beetle.data.BeetleJson
import com.teamofsilicons.beetle.data.decode
import com.teamofsilicons.beetle.data.json
import com.teamofsilicons.beetle.net.Api
import com.teamofsilicons.beetle.net.ApiError
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable
import java.time.LocalDate
import java.util.TimeZone

// What Beetle wears on a day that is celebrated (docs/celebrations.md; web/celebrate.js). Beetle says what and when, this app
// draws it: it knows no festival, no country and no date. What it doesn't know it leaves out, and on most days there is nothing.

@Serializable
data class DayPicture(val png: String = "", val width: Int = 0, val height: Int = 0)
@Serializable
data class DayPictures(val garland: DayPicture? = null, val charm: DayPicture? = null)
@Serializable
data class Opening(val words: String = "", val moves: String? = null, val shapes: List<String> = emptyList(), val colours: List<String> = emptyList())
@Serializable
data class DayLook(val pictures: DayPictures = DayPictures(), val title: String? = null, val opening: Opening? = null)
@Serializable
data class Press(val picture: DayPicture, val alt: String = "", val label: String = "")
@Serializable
data class DayThing(val kind: String = "", val id: String = "", val title: String = "", val picture: DayPicture? = null, val alt: String = "", val press: Press? = null)
private val KINDS = setOf("celebration", "birthday")
@Serializable
data class DayHere(val day: String = "", val again_in: Long = 3600, val look: DayLook? = null, val place: List<DayThing> = emptyList()) {
    /** The first that this app knows. */
    val thing: DayThing? get() = place.firstOrNull { it.kind in KINDS && it.picture != null }
}

/** The day of one account. */
class Today(private val seat: Seat) {
    private val kept = seat.shared(KEPT)
    /** The last answer. What was seen earlier today is there at once. */
    var now by mutableStateOf(remembered())
        private set
    /** What stands at the top of the list on a phone. Its room is made and taken only while nobody looks at the list. */
    var row by mutableStateOf(now?.thing)
        private set
    /** How many pages have the picture on screen now. */
    var shown by androidx.compose.runtime.mutableIntStateOf(0)
    private var looking = false
    private var inFront = false
    private var askedAt = 0L
    /** When the first answer was asked for, by the phone's clock: 0 before. */
    var since = 0L
        private set
    private var next: Job? = null
    private val zone: String get() = Api.enc(TimeZone.getDefault().id)
    private val clock: Long get() = android.os.SystemClock.elapsedRealtime()

    private fun remembered(): DayHere? = kept.getString("now", null)?.takeIf { kept.getString("on", null) == LocalDate.now().toString() }?.let { runCatching { BeetleJson.decodeFromString(DayHere.serializer(), it) }.getOrNull() }

    /** Beetle is in front of them, with this account. Never asked before that: the first asking of a day counts as seeing it. */
    fun came() {
        inFront = true
        if (now != null && remembered() == null) { now = null; settle() }
        if (now == null || askedAt == 0L || clock - askedAt > 600_000) ask() else again()
    }
    fun went() { inFront = false; next?.cancel(); next = null }
    /** The feed says that it is another now. */
    fun changed() { if (inFront) ask() else askedAt = 0 }

    private fun ask() {
        next?.cancel()
        if (since == 0L) since = clock
        next = seat.scope.launch {
            val got = try { seat.api.get("/api/today?zone=$zone").decode<DayHere>() } catch (_: ApiError) { null } catch (_: IllegalArgumentException) { null }
            if (got != null) { askedAt = clock; until = clock + got.again_in * 1000 + 500; took(got) } else until = clock + 60_000
            again()
        }
    }
    private var until = 0L
    /** Asks once more when the day is over, as long as they look. */
    private fun again() {
        next?.cancel()
        if (!inFront) return
        next = seat.scope.launch { kotlinx.coroutines.delay((until - clock).coerceAtLeast(1_000)); next = null; ask() }
    }

    private fun took(got: DayHere) {
        now = got
        kept.edit().putString("on", LocalDate.now().toString()).putString("now", BeetleJson.encodeToString(DayHere.serializer(), got)).apply()
        settle()
    }

    /** Whether the list with its chats is in front of them. */
    fun looks(at: Boolean) { looking = at; settle() }
    private fun settle() { if (!looking) row = now?.thing }
    /** What is in the row is over, and its room is still there. */
    val over: Boolean get() = row != null && row?.id != now?.thing?.id

    /** Away with all of it, on all their devices. They pressed it themself, so the room goes at once. */
    fun close(x: DayThing) {
        now?.let { took(it.copy(look = null, place = emptyList())) }
        row = null
        seat.scope.launch { try { seat.api.post("/api/today/close?zone=$zone", json("id" to x.id)) } catch (_: ApiError) { ask() } }
    }

    /** The first time today that this phone shows it. */
    fun opens(): Opening? {
        val n = now ?: return null
        val o = n.look?.opening ?: return null
        if (kept.getString("opened", null) == n.day) return null
        kept.edit().putString("opened", n.day).apply()
        return o
    }

    companion object {
        /** Where it is kept for an account: taken away with its sign-in (Seat.clean). */
        const val KEPT = "beetle-today"
        private val of: Today by own { Today(Beetle.seat) }
        val now: Today get() = of
    }
}
