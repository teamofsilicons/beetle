package com.teamofsilicons.beetle.data

import com.teamofsilicons.beetle.ui.When
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import java.time.Instant

// The calls of a chat, among its messages where they happened, and one of them opened: who was on it, its recording and
// what was said. Beetle's server says what each was, in words, the same for all of its apps (server/calllog.js).

/** A call between the messages of a chat (`GET …/calls`, and `call.log` of the feed as it changes). */
@Serializable
data class CallCard(
    val ringid: String = "",
    val at: String = "",
    val ended: String? = null,
    val state: String = "ended",
    /** going, answered, missed, declined, or unanswered (one they placed). */
    val how: String = "answered",
    /** They placed it. */
    val mine: Boolean = false,
    val video: Boolean = false,
    val group: Boolean = false,
    /** How long it was, when somebody talked. */
    val ms: Long? = null,
    /** "Missed call from Ana", "You called the group"; and under it "4 min", "No answer". */
    val text: String = "",
    val note: String = "",
    /** What calling again is called: "Call back", "Call again", "Call group". */
    val back: String? = null,
    val voicemail: Boolean = false,
    /** It goes on, and they can come onto it. */
    val join: Boolean = false,
) {
    val over: Boolean get() = state == "ended"
    /** Nobody talked: the card itself offers to call. */
    val offers: String? get() = back?.takeIf { it.isNotBlank() && how in listOf("missed", "declined", "unanswered") }
    val words: String get() = listOf(text, note).filter { it.isNotBlank() }.joinToString(", ")
}

@Serializable
data class CallCards(val calls: List<CallCard> = emptyList())

object CallLog {
    /**
     * Where the calls of a chat go among its messages, of which these are the times, oldest first: the calls
     * right before each of them by its place, and after the last of them under their count.
     */
    fun among(calls: List<CallCard>, times: List<String?>): Map<Int, List<CallCard>> {
        if (calls.isEmpty()) return emptyMap()
        val out = HashMap<Int, MutableList<CallCard>>()
        val at = calls.map { When.parse(it.at) ?: Instant.MIN }
        var next = 0
        for ((i, time) in times.withIndex()) {
            if (next == calls.size) return out
            val t = When.parse(time) ?: continue
            while (next < calls.size && at[next] <= t) out.getOrPut(i) { ArrayList() }.add(calls[next++])
        }
        while (next < calls.size) out.getOrPut(times.size) { ArrayList() }.add(calls[next++])
        return out
    }

    /** The calls there are of a chat, with [new] put in their place by time. One that was there already is as it is now. */
    fun with(new: List<CallCard>, list: List<CallCard>): List<CallCard> {
        val ids = new.map { it.ringid }.toSet()
        return (list.filter { it.ringid !in ids } + new.filter { it.ringid.isNotEmpty() && it.at.isNotEmpty() }).sortedWith(compareBy({ it.at }, { it.ringid }))
    }

    /** The same once Beetle has said which there are of a stretch of time: none besides those. */
    fun with(all: List<CallCard>, from: String, until: String?, list: List<CallCard>): List<CallCard> =
        with(all, list.filter { it.at < from || (until != null && it.at >= until) })
}

@Serializable
data class CallStay(val from: String = "", val to: String? = null)

/** Somebody a call was about. */
@Serializable
data class CallPerson(
    val id: String = "",
    val name: String = "",
    val pfp: String? = null,
    val kind: String? = null,
    val uuid: String? = null,
    val seed: String? = null,
    val me: Boolean = false,
    /** When they came and left, as often as they did. */
    val stays: List<CallStay> = emptyList(),
    val placed: Boolean = false,
    val removed: Boolean = false,
    /** What became of who never was on it: "No answer", "Declined". */
    val note: String = "",
) {
    val who: Who get() = Who(id = id, name = name, pfp = pfp, kind = kind, uuid = uuid, seed = seed, me = me)

    /** "Called · 2:20 AM – 2:45 AM", and again where they came back. */
    val words: String get() {
        val times = stays.map { s ->
            val from = When.clock(s.from)
            val to = s.to?.let { When.clock(it) }
            if (to == null) "since $from" else if (from == to) from else "$from – $to"
        }
        return listOf(if (placed) "Called" else "", if (times.isEmpty()) note else times.joinToString(", "), if (removed) "Removed" else "").filter { it.isNotBlank() }.joinToString(" · ")
    }
}

/** How the recording of a call is now. */
@Serializable
data class CallRecording(
    /** ready, making, archived, restoring or failed. */
    val state: String = "",
    val ms: Long? = null,
    @SerialName("ready_by") val readyBy: String? = null,
) {
    /** What there is to say while it can't be played. */
    val words: String? get() = when (state) {
        "ready" -> null
        "making" -> "The recording is being made. It is here in a moment."
        "archived" -> "The recording is in Silicon Ring’s archive. Getting it back takes up to 12 hours."
        "restoring" -> "The recording is on its way from Silicon Ring’s archive." + When.weekday(readyBy).let { if (it.isEmpty()) "" else " It is here by $it." }
        else -> "This call could not be recorded."
    }
}

@Serializable
data class CallRecorded(val recording: CallRecording? = null)

@Serializable
data class CallVoicemail(
    val ms: Long? = null,
    val text: String = "",
    /** Its words are still being written down. */
    val waiting: Boolean = false,
    val ready: Boolean = false,
    val from: Who? = null,
    val mine: Boolean = false,
)

/** Something said on a call, and when from its start. */
@Serializable
data class CallLine(val id: Long = 0, val ms: Long = 0, val from: Who = Who(), val text: String = "") {
    val name: String get() = if (from.me) "You" else from.label
}

/** A call, opened (`GET /api/calls/:ringid/past`): what Silicon Ring lets this person have of it. */
@Serializable
data class CallPast(
    val call: CallCard = CallCard(),
    val people: List<CallPerson> = emptyList(),
    val recording: CallRecording? = null,
    val voicemail: CallVoicemail? = null,
    val lines: List<CallLine> = emptyList(),
) {
    /** What is copied and shared: what the call was, and each line with who said it and when. */
    val copied: String get() = "${call.text}\n${said(call)}\n\n" + lines.joinToString("") { "[${clock(it.ms)}] ${it.from.label}: ${it.text}\n" }

    /** The lines with all of these words in them, by whoever said them. All of them for no words. */
    fun found(q: String): List<CallLine> {
        val words = q.trim().split(Regex("\\s+")).filter { it.isNotEmpty() }
        if (words.isEmpty()) return lines
        return lines.filter { l -> words.all { w -> l.text.contains(w, true) || l.name.contains(w, true) || l.from.label.contains(w, true) } }
    }

    /** What its recording or voicemail is called as a file, before what kind of file it is. */
    fun file(title: String, voicemail: Boolean = false): String =
        if (voicemail) "Voicemail from ${this.voicemail?.from?.label ?: "Someone"}" else "${if (title.isBlank()) "Call" else "Call with $title"} ${call.at.take(10)}"

    companion object {
        /** "Friday, 1 January, 10:13 PM · 4 min". */
        fun said(c: CallCard): String = listOf(When.dayAndTime(c.at), c.note).filter { it.isNotBlank() }.joinToString(" · ")

        /** "4:05", "1:04:05". */
        fun clock(ms: Long): String {
            val s = (ms / 1000).coerceAtLeast(0)
            return if (s < 3600) "%d:%02d".format(s / 60, s % 60) else "%d:%02d:%02d".format(s / 3600, s / 60 % 60, s % 60)
        }
    }
}
