package com.teamofsilicons.beetle.data

import android.content.Context
import android.util.Log
import androidx.compose.runtime.mutableStateMapOf
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.accounts.own
import com.teamofsilicons.beetle.conv.Shortcuts
import com.teamofsilicons.beetle.net.Api
import com.teamofsilicons.beetle.net.ApiError
import com.teamofsilicons.beetle.notify.ReplyReceiver
import com.teamofsilicons.beetle.ui.chat.Upload
import com.teamofsilicons.beetle.ui.chat.videoQuery
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import java.io.File
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope

/**
 * Everything the carbon has sent that Beetle does not have yet. A message is here from the moment
 * Send is pressed (the thread shows it at once, with a clock) until Beetle answers for it: its files
 * go up first, from Beetle's own copies ([Locals]), then the message itself. It is kept on the phone
 * as it changes, so it is still on its way after the chat is left, the app closed or the phone
 * restarted; with no connection it waits and goes by itself once there is one, app open or not. Each
 * keeps its nonce, so one that went after all arrives only once, and a file that went up is not sent
 * again. All of it runs on the main thread but the requests themselves. Each account has its own.
 */
object Outbox {
    private const val WORK = "beetle-outbox"

    /** A message went: its chat, its nonce, and what Beetle made of it (its own files still drawn from the phone's copies). */
    data class Sent(val key: String, val nonce: String, val entry: Entry?)

    val sent by own { MutableSharedFlow<Sent>(extraBufferCapacity = 64) }

    /** The saved outbox of a chat changed (a file went up, a message failed or waits): a chat on screen reads it again. */
    val changed by own { MutableSharedFlow<String>(extraBufferCapacity = 64) }

    /** Files going up now, by their path on the phone: how many bytes have gone. A bubble draws its progress from this. */
    val progress by own { mutableStateMapOf<String, Upload>() }

    private val jobs by own { HashMap<String, Job>() }
    /**
     * Those that go in turn, after what was written before them in their chat: after a break they would all go at
     * the same moment, and arrive as it happens. Their files go up meanwhile. With a connection all along, words
     * don't wait for a long video.
     */
    private val inTurn by own { HashSet<String>() }
    private val uploads by own { mutableMapOf<String, Deferred<Attachment>>() }

    /** What Beetle's chat route takes for [o] (server/routes-chat.js). */
    fun body(o: Outgoing): JsonObject = json(
        "text" to o.text,
        "attachments" to JsonArray(o.attachments.map { a -> when { a.gif != null -> json("gif" to a.gif.encode()); a.sticker != null -> json("sticker" to json("id" to a.sticker.id)); else -> json("ref" to a.ref) } }),
        "reply_to" to o.replyTo,
        "nonce" to o.nonce,
        "model" to o.model,
    )

    /** Where a file of [key]'s chat goes up, with what the server is told of it: a voice note, a video's size and length. */
    fun uploadPath(key: String, a: Attachment): String {
        val base = "${ReplyReceiver.pathOf(key)}/chat/upload"
        return when {
            a.voice -> "$base?voice=1&duration=${a.duration}"
            a.kind == "video" -> base + videoQuery(a.width, a.height, 0, a.duration.takeIf { it > 0 })
            else -> base
        }
    }

    private fun items(key: String) = Beetle.drafts.outbox(key)
    private fun item(key: String, nonce: String) = items(key).firstOrNull { it.nonce == nonce }

    /** The saved outbox of [key], with one message changed (or gone, for null). */
    private fun update(key: String, nonce: String, change: (Outgoing) -> Outgoing?) {
        Beetle.drafts.saveOutbox(key, items(key).mapNotNull { if (it.nonce == nonce) change(it) else it })
        changed.tryEmit(key)
    }

    /** Sent by the carbon just now: kept, shown, and on its way. */
    fun add(key: String, batch: List<Outgoing>): Boolean {
        if (!Beetle.drafts.saveOutbox(key, items(key) + batch)) return false
        changed.tryEmit(key)
        Shortcuts.used(Beetle.app, key)
        // What still waits for a connection is tried again first, and this goes behind it.
        if (held(key)) go(key) else batch.forEach { start(key, it.nonce) }
        later(Beetle.app, fresh = true)   // the app closed before it went: it still goes, without being opened again
        return true
    }

    /** Sends [nonce] of [key] unless it is being sent already. With [turn], after what was written before it. */
    fun start(key: String, nonce: String, turn: Boolean = false): Job {
        if (turn) inTurn += nonce
        jobs[nonce]?.takeIf { it.isActive }?.let { return it }
        val job = Beetle.scope.launch { try { run(key, nonce) } finally { if (jobs[nonce] === coroutineContext[Job]) jobs.remove(nonce); inTurn -= nonce } }
        if (job.isActive) jobs[nonce] = job
        return job
    }

    fun retry(key: String, nonce: String) {
        update(key, nonce) { it.copy(failed = false, waiting = false, error = null) }
        start(key, nonce)
    }

    /** Taken back before it went: its sending stops and its files leave the phone. */
    fun discard(key: String, nonce: String) {
        jobs.remove(nonce)?.cancel()
        item(key, nonce)?.attachments?.forEach { Locals.forget(Beetle.app, it.local) }
        update(key, nonce) { null }
    }

    /** Beetle has it after all (the thread read from it holds the message): nothing more to send. */
    fun arrived(key: String, nonce: String) {
        if (item(key, nonce) == null) return
        jobs.remove(nonce)?.cancel()
        update(key, nonce) { null }
    }

    /** The app started (or signed in): whatever was on its way when it last closed goes now, and files nothing refers to are cleared out. */
    fun resume() {
        DraftSync.resume()
        Changes.resume()
        for (key in Beetle.drafts.outboxKeys()) items(key).filter { !it.failed }.let { all ->
            all.forEach { start(key, it.nonce, turn = all.size > 1 || it.waiting) }
        }
        Beetle.scope.launch(Dispatchers.IO) { runCatching { Locals.sweep(Beetle.app, Beetle.drafts.keptFiles()) } }
    }

    private suspend fun run(key: String, nonce: String) {
        val owner = Beetle.store.current ?: return
        val route = "${ReplyReceiver.pathOf(key)}/chat?account=${Api.enc(owner.accountId)}"
        var tries = 0
        while (owner == Beetle.store.current) {
            val o = item(key, nonce) ?: return
            try {
                val ready = upload(key, o)
                if (owner != Beetle.store.current) return
                if (nonce in inTurn) {
                    val before = items(key).takeWhile { it.nonce != nonce }.filter { !it.failed }.map { it.nonce }
                    val turn = afterThose(before, { jobs[it]?.join() }, { n -> item(key, n)?.waiting == true })
                    if (owner != Beetle.store.current) return
                    if (!turn) { waits(key, nonce); return }
                }
                val e = Beetle.api.post(route, body(ready)).decode<Entry>()
                if (owner != Beetle.store.current) return
                // Its own pictures stay drawn from the phone's copies: nothing blinks as the message settles.
                val shown = e.copy(nonce = e.nonce ?: nonce, attachments = e.attachments.mapIndexed { i, a -> ready.attachments.getOrNull(i)?.local?.let { a.copy(local = it) } ?: a })
                update(key, nonce) { null }
                Beetle.repo.answered(key)                  // writing is an answer: a chat request is one no longer
                sent.emit(Sent(key, nonce, shown))
                return
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (owner != Beetle.store.current) return
                val err = e as? ApiError
                if (err == null) Log.w("BeetleOutbox", "Could not send a message", e)
                tries++
                // Offline, or Beetle busy: tried again a few times; anything else is the message's own trouble.
                val soft = err != null && Pending.soft(err)
                if (soft) inTurn += nonce
                if (soft && tries < 4) { delay(1500L * tries); continue }
                if (soft) waits(key, nonce) else {
                    update(key, nonce) { it.copy(failed = true, waiting = false, error = err?.saying ?: "It couldn’t be sent.") }
                }
                return
            }
        }
    }

    /** No connection (or Beetle busy): it waits, and goes by itself once it can. */
    private fun waits(key: String, nonce: String) {
        update(key, nonce) { it.copy(waiting = true, failed = false, error = null) }
        later(Beetle.app)
    }

    /** Puts up each file of [o] Beetle does not have yet, saving as it goes; answers [o] with all of them up. */
    private suspend fun upload(key: String, o: Outgoing): Outgoing {
        var cur = o
        for ((i, a) in o.attachments.withIndex()) {
            if (a.ref != null || a.gif != null || a.sticker != null) continue
            val up = uploadFile(key, a)
            cur = cur.copy(attachments = cur.attachments.toMutableList().also { it[i] = up })
            update(key, o.nonce) { it.copy(attachments = cur.attachments) }
        }
        return cur
    }

    // Pressing Send while a draft file is going up reuses the same transfer.
    suspend fun uploadFile(key: String, a: Attachment): Attachment {
        val path = a.local
        if (path == null || !Locals.owns(Beetle.app, path) || !File(path).isFile) {
            throw ApiError(400, "gone", "${a.name.ifBlank { "A file" }} is no longer on this phone.", "Attach it again.")
        }
        val owner = Beetle.store.current ?: throw CancellationException()
        val id = "$key|$path"
        uploads[id]?.let { return it.await() }
        val job = Beetle.scope.async(start = CoroutineStart.LAZY) {
            val file = File(path)
            val size = file.length()
            val began = System.currentTimeMillis()
            var told = 0L
            val progress = progress                         // (what is told comes on another thread, which works for no account)
            progress[path] = Upload(0, size, began)
            try {
                val route = uploadPath(key, a)
                val url = route + (if ('?' in route) "&" else "?") + "account=" + Api.enc(owner.accountId)
                val r = Beetle.api.upload(url, a.mime ?: "application/octet-stream", a.name.ifBlank { file.name }, size, onSent = { sent ->
                    // Many times a second is enough; the last byte is always told ("Finishing…").
                    val now = System.currentTimeMillis()
                    if (now - told >= 80 || sent >= size) { told = now; progress[path] = Upload(sent, size, began) }
                }) { file.inputStream() }
                val got = r.jsonObject["attachment"]!!.decode<Attachment>()
                check(got.ref != null)
                got.copy(local = path, width = got.width ?: a.width, height = got.height ?: a.height, duration = if (got.duration > 0) got.duration else a.duration)
            } finally {
                if (uploads[id] === coroutineContext[Job]) {
                    uploads.remove(id)
                    progress.remove(path)
                }
            }
        }
        uploads[id] = job
        return job.await()
    }

    /**
     * Sends what waits as soon as there is a connection (now, if there is one). [fresh]: something new was
     * said, which does not wait out the pause an older one had come to.
     */
    fun later(context: Context, fresh: Boolean = false) {
        val work = OneTimeWorkRequestBuilder<OutboxWorker>()
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .setBackoffCriteria(BackoffPolicy.LINEAR, 10, TimeUnit.SECONDS)
            .build()
        runCatching { WorkManager.getInstance(context).enqueueUniqueWork(WORK, if (fresh) ExistingWorkPolicy.REPLACE else ExistingWorkPolicy.KEEP, work) }
    }

    fun cancel(context: Context) {
        jobs.values.toList().forEach { it.cancel() }
        uploads.values.toList().forEach { it.cancel() }
        jobs.clear()
        uploads.clear()
        progress.clear()
        Changes.cancel()
        if (Beetle.accounts.only) runCatching { WorkManager.getInstance(context).cancelUniqueWork(WORK) }
    }

    /** Whether anything waits for a connection, in any chat. */
    fun waiting(): Boolean = Beetle.drafts.outboxKeys().any { key -> items(key).any { it.waiting } }

    /**
     * Tries each waiting message once more. True when something still waits for a better moment (no
     * connection after all, or Beetle busy); a message Beetle refuses is marked not delivered instead.
     */
    suspend fun flush(): Boolean = withContext(Dispatchers.Main.immediate) {
        // One sent while these go is waited for too: nothing is left behind when the app is closed.
        for (round in 1..5) { nudge().ifEmpty { break }.forEach { it.join() }; if (waiting()) break }
        waiting()
    }

    /** There is a connection: whatever waited goes now, with everything else on its way. Chats go side by side. */
    fun nudge(): List<Job> {
        Changes.nudge()
        return Beetle.drafts.outboxKeys().flatMap { go(it) }
    }

    /** Whether something in [key]'s chat waits for a connection, or goes in turn since it did: what is written next goes behind it. */
    private fun held(key: String): Boolean = items(key).any { !it.failed && (it.waiting || it.nonce in inTurn) }

    /** What is still to go in [key]'s chat goes now: one after another, as it was written, once something of it waited. */
    private fun go(key: String): List<Job> {
        val turn = held(key)
        return items(key).filter { !it.failed }.map { o ->
            if (o.waiting) update(key, o.nonce) { it.copy(waiting = false) }
            start(key, o.nonce, turn)
        }
    }
}

/**
 * Until each of [before] is done, as they were written: gone, or given up. False when one of them still
 * [waits] for a connection: what comes after it waits behind it.
 */
internal suspend fun afterThose(before: List<String>, done: suspend (String) -> Unit, waits: (String) -> Boolean): Boolean {
    for (n in before) { done(n); if (waits(n)) return false }
    return true
}

class OutboxWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val left = coroutineScope {
            Beetle.accounts.all.value.filter { it.signedIn }.map { seat ->
                async(seat.bound) {
                    val drafts = DraftSync.flush()
                    val changes = Changes.flush()
                    Outbox.flush() || drafts || changes
                }
            }.awaitAll()
        }
        // A quarter of an hour of tries, then the regular look in the background starts it over (SyncWorker).
        return if (left.any { it } && runAttemptCount < 12) Result.retry() else Result.success()
    }
}
