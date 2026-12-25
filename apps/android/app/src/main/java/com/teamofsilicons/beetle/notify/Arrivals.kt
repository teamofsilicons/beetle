package com.teamofsilicons.beetle.notify

import android.content.Context
import android.content.pm.ServiceInfo
import android.os.Build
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
import androidx.work.workDataOf
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.R
import com.teamofsilicons.beetle.data.Entry
import com.teamofsilicons.beetle.data.History
import com.teamofsilicons.beetle.data.Rail
import com.teamofsilicons.beetle.data.RailItem
import com.teamofsilicons.beetle.data.Repo
import com.teamofsilicons.beetle.data.Who
import com.teamofsilicons.beetle.ui.When
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.withTimeoutOrNull
import java.util.concurrent.TimeUnit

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

/**
 * From "something came in this chat, at this moment" to what the notification says. A push carries no
 * words, so they never pass through Google: the phone reads them from Beetle itself.
 *
 * The message is read from the chat (`…/chat?peek=1`, which marks nothing read), and only the chat's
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
     * read), the list ([chats], likewise), and the chat as the phone last [knew] it.
     */
    fun read(key: String, at: Long?, entries: List<Entry>?, chats: List<RailItem>?, knew: RailItem?): Arrival {
        val listed = chats?.firstOrNull { it.key == key }
        val item = listed ?: knew
        if (item?.muted == true) return Arrival.Quiet
        val last = listed?.last
        val lastAt = timeOf(last?.at ?: listed?.at)
        // The list is only to be believed about this message once it has it.
        val caughtUp = last != null && lastAt != null && (at == null || lastAt >= at)
        if (caughtUp && listed.unread == 0) return Arrival.Quiet
        val people = chats ?: listOfNotNull(knew)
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

    /** What the notification held ([before]) with what came: each message once, stand-ins gone once there are words, the newest kept. */
    fun merge(before: List<Line>, add: List<Line>): List<Line> {
        val real = add.any { !it.place }
        val kept = if (real) before.filter { !it.place } else before
        val new = add.filter { n -> kept.none { (it.at == n.at && it.text == n.text) || (n.place && it.place) } }
        return (kept + new).takeLast(MOST)
    }

    /** The carbon as one more of the [chats], so a mention of them reads as their name too. */
    fun withMe(chats: List<RailItem>): List<RailItem> = Beetle.repo.me.value?.account?.let { chats + RailItem(key = "me", kind = "carbon", id = it.id, title = it.name) } ?: chats

    // ---------- asking Beetle ----------

    /**
     * Tells of a push, or of what this phone saw come itself; [hush]: without a sound. When Beetle can't be asked
     * before Android ends the push's few seconds, a job takes over ([ArrivedWorker]).
     */
    suspend fun arrived(key: String, at: Long?, hush: Boolean) {
        if (withTimeoutOrNull(8_000) { find(key, at, hush, rounds = 3) } != true) ArrivedWorker.start(Beetle.app, key, at, hush)
    }

    /** Whether what this phone found by itself, with no push to say so, comes without a sound now. */
    fun hushed(): Boolean = Tellings.hush(Beetle.here.how, Beetle.phone.pushes, Beetle.phone.state.value.attention?.phone == "always")

    /** Asks up to [rounds] times and shows what came. True when that is settled. */
    internal suspend fun find(key: String, at: Long?, hush: Boolean, rounds: Int, each: Long = 5_000): Boolean {
        val owner = Beetle.store.current ?: return true
        repeat(rounds) { i ->
            if (i > 0) delay(700L * i)
            val (entries, rail) = coroutineScope {
                val chat = async { withTimeoutOrNull(each) { runCatching { Beetle.api.get("${ReplyReceiver.pathOf(key)}/chat?peek=1", History.serializer()).entries }.getOrNull() } }
                val list = async { withTimeoutOrNull(each) { runCatching { Beetle.api.get("/api/rail", Rail.serializer()) }.getOrNull() } }
                chat.await() to list.await()
            }
            if (owner != Beetle.store.current) return true
            // The whole list was read: what was read elsewhere meanwhile goes from the shade.
            rail?.let { Beetle.notifier.sweep(it) }
            when (val a = read(key, at, entries, rail?.items?.let(::withMe), Beetle.repo.item(key))) {
                is Arrival.Tell -> { Beetle.notifier.messages(key, a.title, a.group, a.face, a.lines, hush); return true }
                Arrival.Quiet -> return true
                Arrival.Unknown -> {}
            }
        }
        return false
    }

    /** Beetle is out of reach for now: that something came, in which chat. Its words take this line's place. */
    internal suspend fun standIn(key: String, at: Long?, hush: Boolean) {
        val known = Beetle.repo.item(key)
        if (known?.muted == true) return
        val title = known?.title?.takeIf { it.isNotBlank() } ?: "Beetle"
        val who = known?.who ?: Who(id = key, name = title)
        Beetle.notifier.messages(key, title, known?.isGroup == true, who, listOf(Line(who, PLACE, at ?: System.currentTimeMillis(), place = true)), hush)
    }
}

/** A message whose words could not be read in the moment its push had: read as soon as there is a way to Beetle. */
class ArrivedWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val key = inputData.getString("key") ?: return Result.success()
        val at = inputData.getLong("at", 0).takeIf { it > 0 }
        val hush = inputData.getBoolean("hush", false)
        // Signed out, or someone else signed in meanwhile: not theirs to see.
        if (Beetle.store.current?.accountId != inputData.getString("for")) return Result.success()
        if (Arrivals.find(key, at, hush, rounds = 3, each = 12_000)) return Result.success()
        if (runAttemptCount == 0) Arrivals.standIn(key, at, hush)
        return if (runAttemptCount < 8) Result.retry() else Result.success()
    }

    /** Before Android 12 such a job runs as a foreground service, which has to say something. */
    override suspend fun getForegroundInfo(): ForegroundInfo {
        val n = NotificationCompat.Builder(applicationContext, Notifier.WORKING).setSmallIcon(R.drawable.ic_stat_beetle)
            .setContentTitle("Getting a message").setOngoing(true).setSilent(true).build()
        return if (Build.VERSION.SDK_INT >= 29) ForegroundInfo(ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_NONE) else ForegroundInfo(ID, n)
    }

    companion object {
        private const val ID = 41

        fun start(context: Context, key: String, at: Long?, hush: Boolean) {
            val owner = Beetle.store.current ?: return
            val work = OneTimeWorkRequestBuilder<ArrivedWorker>()
                .setInputData(workDataOf("key" to key, "at" to (at ?: 0L), "for" to owner.accountId, "hush" to hush))
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .setExpedited(OutOfQuotaPolicy.RUN_AS_NON_EXPEDITED_WORK_REQUEST)
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 15, TimeUnit.SECONDS)
                .build()
            runCatching { WorkManager.getInstance(context).enqueueUniqueWork("beetle-arrived-$key", ExistingWorkPolicy.APPEND_OR_REPLACE, work) }
        }
    }
}
