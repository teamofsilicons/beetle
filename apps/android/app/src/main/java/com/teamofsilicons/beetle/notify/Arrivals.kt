package com.teamofsilicons.beetle.notify

import android.content.Context
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.SystemClock
import androidx.core.app.NotificationCompat
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.ForegroundInfo
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.OutOfQuotaPolicy
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.accounts.own
import com.teamofsilicons.beetle.R
import com.teamofsilicons.beetle.data.Entry
import com.teamofsilicons.beetle.data.History
import com.teamofsilicons.beetle.data.Rail
import com.teamofsilicons.beetle.data.RailItem
import com.teamofsilicons.beetle.data.Repo
import com.teamofsilicons.beetle.data.Who
import com.teamofsilicons.beetle.data.bool
import com.teamofsilicons.beetle.data.decode
import com.teamofsilicons.beetle.data.obj
import com.teamofsilicons.beetle.data.str
import com.teamofsilicons.beetle.net.ApiError
import com.teamofsilicons.beetle.ui.When
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.withTimeoutOrNull
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import kotlinx.serialization.json.JsonObject

/** One line of a chat's notification. [place] is only a stand-in ("New message"), until its words can be read. */
data class Line(val from: Who?, val text: String, val at: Long, val place: Boolean = false)

/** What a push that says "something came" turns out to be. */
sealed interface Arrival {
    /** These lines, in this chat. */
    data class Tell(val title: String, val face: Who, val group: Boolean, val lines: List<Line>) : Arrival
    /** Nothing to tell: muted, their own, read somewhere else by now, or taken back. */
    data object Quiet : Arrival
    /** Beetle has not said yet. Asked again. */
    data object Unknown : Arrival
}

/** What a chat's notification that is up still lacks: the words of what came from [since] on (null: none), or a [face] whose photo did not load. */
data class Missing(val key: String, val since: Long?, val face: Boolean, val posted: Long)

/**
 * From "something came in this chat, at this moment" to what the notification says. A push has no words that
 * Google could read: they come in it locked for this phone alone ([Sealed]), or the phone reads them from Beetle itself.
 * Android gives a push a few seconds, often with no network in the first of them. What can't be read by
 * then goes up as "New message" under the chat's own name and face, and [ArrivedWorker] goes on until it has its words.
 *
 * Read from Beetle, the message is read from the chat (`…/chat?peek=1`, which marks nothing read), and only the chat's
 * name, face and mute from the list of chats. The list alone is not enough: Beetle pushes before its
 * list has the message, so its newest line can still be the one before, the carbon's own, or none.
 */
object Arrivals {
    /** What stands in for a message whose words can't be read yet. */
    const val PLACE = "New message"
    /** As many lines as Android draws in one notification. */
    const val MOST = 8

    /** The messages of [entries] that came at [at] or after, oldest first; without a moment, the newest. */
    fun lines(entries: List<Entry>, at: Long?, chats: List<RailItem> = emptyList()): List<Line> {
        val theirs = entries.filter { !it.mine && it.bubbly && it.errorText == null }
        val new = if (at == null) entries.lastOrNull { it.bubbly }?.takeIf { it in theirs }.let(::listOfNotNull) else theirs.filter { (timeOf(it.at) ?: 0) >= at }
        return new.takeLast(MOST).map { Line(it.from, words(it, chats), timeOf(it.at) ?: at ?: 0) }
    }

    fun timeOf(at: String?): Long? = When.parse(at)?.toEpochMilli()

    /**
     * What came, from what could be read: the chat's messages ([entries], null when they could not be
     * read), the list ([chats], likewise), and the chat as the phone last [knew] it. [others]: the chats it knew, for
     * the names and faces of who wrote, when the list could not be read.
     */
    fun read(key: String, at: Long?, entries: List<Entry>?, chats: List<RailItem>?, knew: RailItem?, others: List<RailItem>? = null): Arrival {
        val listed = chats?.firstOrNull { it.key == key }
        val item = listed ?: knew
        if (item?.muted == true || item?.blocked == true) return Arrival.Quiet
        val last = listed?.last
        val lastAt = timeOf(last?.at ?: listed?.at)
        // The list is only to be believed about this message once it has it.
        val caughtUp = last != null && lastAt != null && (at == null || lastAt >= at)
        if (caughtUp && listed.unread == 0) return Arrival.Quiet
        val people = chats ?: others ?: listOfNotNull(knew)
        if (entries != null) {
            val lines = lines(entries, at, people)
            if (lines.isNotEmpty()) {
                val first = lines.last().from
                val face = item?.who ?: first ?: Who(id = key.substringAfter(':'), kind = if (key.startsWith("s:")) "silicon" else null)
                val group = item?.isGroup == true
                return Arrival.Tell(item?.title?.takeIf { it.isNotBlank() } ?: face.label, face, group, lines.map { it.copy(from = item?.senderOf(it.from, people) ?: it.from ?: face) })
            }
        }
        if (caughtUp) {
            if (last.mine) return Arrival.Quiet
            return Arrival.Tell(listed.title, listed.who, listed.isGroup, listOf(Line(listed.senderOf(last.from, chats), plain(last.text, chats), lastAt)))
        }
        return Arrival.Unknown
    }

    /** A message as a line of a notification: its words without Markdown's marks, or what it carries. */
    fun words(e: Entry, chats: List<RailItem> = emptyList()): String {
        val voice = e.attachments.firstOrNull { it.voice }
        val t = plain(e.text.ifBlank { voice?.transcript.orEmpty() }, chats)
        return when {
            t.isEmpty() -> Repo.labelOf(e)
            voice != null && e.text.isBlank() -> "Voice note: $t"
            else -> t
        }
    }

    private val fence = Regex("```[^\\n]*\\n?")
    private val link = Regex("!?\\[([^\\]]*)]\\((?:[^()\\s]|\\([^)]*\\))+\\)")
    private val lead = Regex("(?m)^\\s{0,3}(?:#{1,6}|>)\\s+")
    private val bullet = Regex("(?m)^(\\s*)[-*+]\\s+")
    private val strong = Regex("(\\*\\*|__|~~)(?=\\S)(.+?)(?<=\\S)\\1")
    private val soft = Regex("(?<![\\w*])([*_])(?=\\S)([^*_\\n]+?)(?<=\\S)\\1(?![\\w*])")
    private val tick = Regex("`([^`\\n]+)`")
    private val gaps = Regex("\\n{3,}")
    private val mention = Regex("(?<![\\w@])@((?:c|si):[\\w-]+(?:\\.[\\w-]+)*)")

    /** Markdown as plain words; an "@id" as the name the list has for them. */
    fun plain(text: String, chats: List<RailItem> = emptyList()): String {
        var t = fence.replace(text, "")
        t = link.replace(t) { it.groupValues[1] }
        t = lead.replace(t, "")
        t = bullet.replace(t, "$1• ")
        t = strong.replace(t, "$2")
        t = soft.replace(t, "$2")
        t = tick.replace(t, "$1")
        t = mention.replace(t) { m -> chats.firstOrNull { !it.isGroup && it.id == m.groupValues[1] }?.title?.takeIf { it.isNotBlank() }?.let { "@$it" } ?: m.value }
        return gaps.replace(t, "\n\n").trim().take(2_000)
    }

    /**
     * What the notification held ([before]) with what came: each message once, the newest kept. What stood in for
     * words goes once all that came from its moment on was read ([since]: from when on [add] has everything).
     */
    fun merge(before: List<Line>, add: List<Line>, since: Long? = add.filter { !it.place }.minOfOrNull { it.at }): List<Line> {
        val kept = if (since == null) before else before.filter { !it.place || it.at < since }
        val new = add.filter { n -> kept.none { same(it, n) || (n.place && it.place) } }
        // Words that were missing go where they belong, before what came after them.
        return (kept + new).let { all -> if (kept.size < before.size) all.sortedBy { it.at } else all }.takeLast(MOST)
    }

    /** One message, also where a push had room for only the start of it. */
    private fun same(a: Line, b: Line): Boolean =
        a.at == b.at && (a.text == b.text || ((a.text.endsWith("…") || b.text.endsWith("…")) && a.text.take(40) == b.text.take(40)))

    /** The carbon as one more of the [chats], so a mention of them reads as their name too. */
    fun withMe(chats: List<RailItem>): List<RailItem> = Beetle.repo.me.value?.account?.let { chats + RailItem(key = "me", kind = "carbon", id = it.id, title = it.name) } ?: chats

    // ---------- asking Beetle ----------

    /** For the few seconds of a push: how long Beetle is asked before something has to show. */
    private const val PUSH = 7_000L
    /** One that comes this long after its message was held up on its way: it may have been read elsewhere, so Beetle is asked first. */
    private const val LATE = 60_000L
    /** A chat read for this long with nothing in it from that moment on: it was taken back. */
    private const val TAKEN_BACK = 2_500L
    private const val DAY = 86_400_000L
    private const val HOUR = 3_600_000L

    /** When Beetle last could not be reached: one more push right after doesn't wait as long, or the next would come too late. */
    @Volatile private var missedAt = 0L
    /** Chats that were read and had nothing from that moment on, and since when. */
    private val empty by own { ConcurrentHashMap<String, Long>() }

    /**
     * Tells of a push, with what it [said], or of what this phone saw come itself; [hush]: without a sound. When
     * the words can't be had before Android ends the push's few seconds, a job goes on ([ArrivedWorker]).
     */
    suspend fun arrived(key: String, at: Long?, hush: Boolean, said: Sealed? = null) {
        // An earlier message of this chat may still lack its words: they are read together.
        val since = at?.let { t -> Beetle.notifier.missing().firstOrNull { it.key == key }?.since?.let { minOf(it, t) } ?: t }
        val late = at != null && System.currentTimeMillis() - at > LATE
        var told = said != null && !late && tell(key, at, hush, said)
        if (!told || said?.whole != true || since != at) {
            val now = SystemClock.elapsedRealtime()
            val settled = ask(key, since, hush, if (told || said != null) 3_000 else if (missedAt > 0 && now - missedAt < 20_000) 1_500 else PUSH)
            if (!settled) missedAt = SystemClock.elapsedRealtime()
            if (!settled && !told) told = said != null && tell(key, at, hush, said)
            if (!settled && !told) return standIn(key, at, hush, said?.chat)
        }
        again()
    }

    /** What a push said itself. False when it has no words that are new. */
    private suspend fun tell(key: String, at: Long?, hush: Boolean, said: Sealed): Boolean {
        val chats = Beetle.repo.rail.value.items
        return when (val a = read(key, at, said.entries, null, Beetle.repo.item(key) ?: said.chat, withMe(chats))) {
            is Arrival.Tell -> { Beetle.notifier.messages(key, a.title, a.group, a.face, a.lines, hush, since = if (said.whole) at else a.lines.first().at); true }
            Arrival.Quiet -> true
            Arrival.Unknown -> false
        }
    }

    /** A message in an account that is not on screen, as the stream says it. Where Beetle pushes, that tells of it. */
    suspend fun beside(ev: JsonObject) {
        // (One that waits in Requests is told of by `invitations`.)
        if (Beetle.phone.pushes || ev.bool("seen") || ev.bool("request") || ev.obj("chat")?.bool("muted") == true || Beetle.accounts.muted(Beetle.seat)) return
        val key = ev.str("key") ?: return
        val e = ev.obj("entry")?.let { runCatching { it.decode<Entry>() }.getOrNull() } ?: return
        if (!e.mine && e.bubbly && !e.changed) arrived(key, timeOf(e.at), hushed())
    }

    /** Whether what this phone found by itself, with no push to say so, comes without a sound now. */
    fun hushed(): Boolean = Beetle.seat.loudness.quiet || Tellings.hush(Beetle.here.how, Beetle.phone.pushes, Beetle.phone.state.value.attention?.phone == "always")

    /** Asks Beetle for what came in [key]'s chat from [at] on and shows it, trying again for as long as [within]. True when that is settled. */
    private suspend fun ask(key: String, at: Long?, hush: Boolean, within: Long): Boolean =
        patiently(within, SystemClock::elapsedRealtime) { left -> look(key, at, hush, left.coerceIn(1_000, 4_000)) }

    /**
     * Asks again and again until it is settled or [within] is up: soon at first, for a phone that just woke is often refused the
     * network for a moment, then every [most].
     */
    internal suspend fun patiently(within: Long, clock: () -> Long, most: Long = 1_500, ask: suspend (left: Long) -> Boolean): Boolean {
        val till = clock() + within
        var pause = 250L
        while (true) {
            if (ask(till - clock())) return true
            if (clock() + pause >= till) return false
            delay(pause)
            pause = minOf(pause * 2, most)
        }
    }

    /** One look at Beetle, as long as [each]. [mend]: only what is up and lacks its words, which has made its sound. */
    private suspend fun look(key: String, at: Long?, hush: Boolean, each: Long, mend: Boolean = false): Boolean {
        val owner = Beetle.store.current ?: return true
        var refused = false
        val (entries, rail) = coroutineScope {
            val chat = async {
                withTimeoutOrNull(each) {
                    try { Beetle.api.getFresh("${ReplyReceiver.pathOf(key)}/chat?peek=1", History.serializer()).entries } catch (e: ApiError) {
                        // The chat is not theirs any more: nothing of it is told.
                        if (e.status == 403 || e.status == 404 || e.status == 410) refused = true
                        null
                    } catch (e: CancellationException) { throw e } catch (_: Exception) { null }
                }
            }
            val list = async { withTimeoutOrNull(each) { runCatching { Beetle.api.getFresh("/api/rail", Rail.serializer()) }.getOrNull() } }
            chat.await() to list.await()
        }
        if (owner != Beetle.store.current) return true
        // The whole list was read: what was read elsewhere meanwhile goes from the shade.
        rail?.let { Beetle.notifier.sweep(it) }
        val a = read(key, at, entries, rail?.items?.let(::withMe), Beetle.repo.item(key), withMe(Beetle.repo.rail.value.items))
        val asked = "$key $at"
        if (a == Arrival.Unknown) {
            if (entries == null && !refused) return false
            val first = empty.getOrPut(asked) { SystemClock.elapsedRealtime() }
            if (SystemClock.elapsedRealtime() - first < TAKEN_BACK) return false
        }
        empty.remove(asked)
        if (a is Arrival.Tell) Beetle.notifier.messages(key, a.title, a.group, a.face, a.lines, hush, since = at, mend = mend)
        else Beetle.notifier.unsaid(key)
        return true
    }

    /** Beetle is out of reach for now: that something came, in which chat. Its words take this line's place. */
    private suspend fun standIn(key: String, at: Long?, hush: Boolean, chat: RailItem?) {
        val known = Beetle.repo.item(key) ?: chat
        if (known?.muted == true) return
        val title = known?.title?.takeIf { it.isNotBlank() } ?: "Beetle"
        val who = known?.who ?: Who(id = key, name = title)
        // A push that doesn't say when: what came just before it is what it tells of.
        Beetle.notifier.messages(key, title, known?.isGroup == true, who, listOf(Line(who, PLACE, at ?: (System.currentTimeMillis() - 30_000), place = true)), hush)
        ArrivedWorker.start(Beetle.app)
    }

    /** Something may have changed (a push came, the screen went on, the app opened): what still lacks its words or its face is asked for anew. */
    fun again() { if (lacking().isNotEmpty()) ArrivedWorker.start(Beetle.app) }

    /** What is up and lacks something, for as long as it is worth asking. */
    private fun lacking(): List<Missing> = System.currentTimeMillis().let { now -> Beetle.notifier.missing().filter { (it.since != null && now - it.since < DAY) || (it.face && now - it.posted < HOUR) } }

    /** Gives everything that is up the words and the faces it lacks. True when nothing lacks any more. */
    internal suspend fun mend(): Boolean {
        if (Beetle.store.current == null) return true
        val all = lacking()
        coroutineScope {
            all.map { m -> async { if (m.since == null || look(m.key, m.since, hush = true, each = 8_000, mend = true)) { if (m.face) Beetle.notifier.faces(m.key) } } }.awaitAll()
        }
        if (all.isEmpty()) return true
        // Android shows what was just posted a moment later.
        delay(300)
        return lacking().isEmpty()
    }
}

/**
 * Goes on for what could not be read in the moment its push had, all chats at once: as soon as there is a way to Beetle, and then
 * again and again, until nothing that is up says "New message". What is up is its list, so one that is swiped away is done.
 */
class ArrivedWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        delay(300)
        val all = coroutineScope {
            Beetle.accounts.all.value.filter { it.open }.map { seat -> async(seat.bound) { Arrivals.patiently(50_000, SystemClock::elapsedRealtime, most = 8_000) { Arrivals.mend() } } }.awaitAll()
        }
        return if (all.all { it }) Result.success() else Result.retry()
    }

    /** Before Android 12 such a job runs as a foreground service, which has to say something. */
    override suspend fun getForegroundInfo(): ForegroundInfo {
        val n = NotificationCompat.Builder(applicationContext, Beetle.notifier.channel(Notifier.WORKING)).setSmallIcon(R.drawable.ic_stat_beetle)
            .setContentTitle("Getting a message").setOngoing(true).setSilent(true).build()
        return if (Build.VERSION.SDK_INT >= 29) ForegroundInfo(ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_NONE) else ForegroundInfo(ID, n)
    }

    companion object {
        private const val ID = 41

        /** From the start: at once when there is a network, whatever an earlier one had come to. */
        fun start(context: Context) {
            val work = OneTimeWorkRequestBuilder<ArrivedWorker>()
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .setExpedited(OutOfQuotaPolicy.RUN_AS_NON_EXPEDITED_WORK_REQUEST)
                .setBackoffCriteria(BackoffPolicy.LINEAR, 30, TimeUnit.SECONDS)
                .build()
            runCatching { WorkManager.getInstance(context).enqueueUniqueWork("beetle-arrived", ExistingWorkPolicy.REPLACE, work) }
        }
    }
}
