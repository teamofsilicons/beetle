package com.teamofsilicons.beetle.notify

import com.teamofsilicons.beetle.data.InboxItem
import com.teamofsilicons.beetle.data.RailItem

/** A chat's notification as it goes up: what it says, and how. */
data class Telling(
    val lines: List<Line>,
    /** Without a sound, and nothing comes down over what is on screen. */
    val quiet: Boolean,
    /** It is quiet because they are somewhere else: the same message sounds when Beetle sends it again without that word. */
    val hushed: Boolean,
)

/** A chat's notification that is up: how new the newest message it tells of is, and when it went up. */
data class Shown(val id: Int, val at: Long, val posted: Long)

/** One from a silicon that is up. */
data class ShownItem(val notification: Int, val item: String, val kind: String, val seq: Long, val hushed: Boolean)

/**
 * Whether a notification has room for all of [text], drawn at the size they chose ([scale]): Android cuts it off
 * after some lines without a word. Counted low, so what is allowed from there was there to read.
 */
fun shownWhole(text: String, scale: Float = 1f): Boolean {
    val big = maxOf(1f, scale)
    val wide = (38 / big).toInt()
    return text.lineSequence().sumOf { maxOf(1, (it.length + wide - 1) / wide) } <= (8 / big).toInt()
}

/**
 * Whether what comes is told, and whether it sounds (the parity contract, section 19): one place sounds, the
 * one the carbon used last, and what is read or answered somewhere goes from this phone too.
 */
object Tellings {
    /** Several that come within this long make one sound. */
    const val TOGETHER = 3_000L

    /**
     * Whether a message was seen as it came: the feed says so ([marked]). A Beetle that never [told] this app how
     * loud to be marks nothing: with that one, the chat [open] in front of them is read as it always was.
     */
    fun seen(marked: Boolean, open: Boolean, told: Boolean): Boolean = marked || (open && !told)

    /** Whether one in the chat that is [open], with nobody at it, makes the app's soft sound: no notification says it. */
    fun softly(open: Boolean, seen: Boolean, mine: Boolean, how: String?): Boolean = open && !seen && !mine && how == "aloud"

    /**
     * A chat's notification held [held] (posted [hushed], or not) and [add] came, [hush]: without a sound.
     * Null when there is nothing to change. [since]: from when on [add] is all that came ([Arrivals.merge]).
     */
    fun of(held: List<Line>, hushed: Boolean, add: List<Line>, hush: Boolean, since: Long? = add.filter { !it.place }.minOfOrNull { it.at }): Telling? {
        val now = Arrivals.merge(held, add, since)
        // Told twice of one message (two pushes that each found it): it shows once.
        val new = now.filter { l -> held.none { it === l } }
        // Told quietly before, and now it is to be heard: it goes up once more.
        val aloud = hushed && !hush
        val stood = held.count { h -> h.place && now.none { it === h } }
        if (new.isEmpty() && stood == 0 && !aloud) return null
        // The words of a message already told of ("New message") come without a second sound.
        val words = !aloud && new.none { it.place } && stood >= new.size
        return Telling(now, quiet = hush || words, hushed = if (words) hushed else hush)
    }

    /**
     * Whether what this phone found by itself comes without a sound. The feed says so while it is open ([how]);
     * after that, Beetle's own push says how loud, unless there is none, or they want their phone to sound always.
     */
    fun hush(how: String?, pushes: Boolean, always: Boolean): Boolean = if (how != null) how != "aloud" else pushes && !always

    /** What of [shown] goes, now that the whole list says [items]: chats with nothing unread, and chats that are gone. */
    fun read(shown: List<Shown>, items: List<RailItem>, now: Long): List<Shown> {
        val byId = items.associateBy { Notifier.idOf(it.key) }
        return shown.filter { s ->
            val item = byId[s.id] ?: return@filter now - s.posted > SETTLES
            // The list can be a moment behind the message it was told of.
            item.unread == 0 && ((Arrivals.timeOf(item.last?.at ?: item.at) ?: 0) + 1_000 >= s.at || now - s.posted > SETTLES)
        }
    }
    private const val SETTLES = 60_000L

    /**
     * What came while there was no connection: chats with something unread that is newer than what the app knew
     * of, and from when on. Not the one [looked] at.
     */
    fun news(before: List<RailItem>, after: List<RailItem>, looked: String?): List<Pair<String, Long>> = after.mapNotNull { i ->
        val at = Arrivals.timeOf(i.last?.at) ?: return@mapNotNull null
        val was = before.firstOrNull { it.key == i.key }?.let { Arrivals.timeOf(it.last?.at) }
        if (i.unread > 0 && !i.muted && !i.blocked && i.last?.mine == false && i.key != looked && (was == null || at > was)) i.key to (was?.plus(1) ?: at) else null
    }

    /**
     * What of [shown] is answered (here or on another device) or gone. [items]: what Beetle still has from the oldest
     * of them on, [upTo] the last it spoke of; [requests]: what is still asked for.
     */
    fun settled(shown: List<ShownItem>, items: List<InboxItem>, upTo: Long, requests: Set<String>): List<ShownItem> = shown.filter { s ->
        if (s.kind == "access") return@filter s.item !in requests
        val item = items.firstOrNull { it.id == s.item }
        if (item == null) s.seq in 1..upTo else item.answered != null
    }
}
