package com.teamofsilicons.beetle.data

import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.accounts.own
import com.teamofsilicons.beetle.net.Api
import com.teamofsilicons.beetle.net.ApiError
import com.teamofsilicons.beetle.notify.ReplyReceiver
import kotlinx.coroutines.*
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.selects.select
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.jsonObject
import java.io.File

/** One writer per chat. Its work belongs to the account, not the lifetime of a screen. */
object DraftSync {
    private val drafts get() = Beetle.drafts
    private data class Worker(val job: Job, val schedule: DraftSchedule)
    private val jobs by own { mutableMapOf<String, Worker>() }
    /** Drafts Beetle said no to (their chat is gone, say): trying them again soon would change nothing. */
    private val refused by own { mutableSetOf<String>() }
    val changed by own { MutableSharedFlow<String>(extraBufferCapacity = 32) }

    fun stop() {
        jobs.values.toList().forEach { it.job.cancel() }
        jobs.clear()
        drafts.clearPending()
    }

    fun resume() {
        drafts.recordingKeys().forEach { recover(it) }
        drafts.restorePending().forEach { sync(it) }
    }

    fun expedite(key: String) {
        if (key in drafts.pending.value) sync(key)
    }

    fun voice(file: File, durationMs: Long) = Attachment(kind = "audio", name = "voice-note.aac", mime = "audio/aac",
        size = file.length(), voice = true, duration = durationMs.takeIf { it > 0 } ?: (file.length() / 8).coerceAtLeast(1), local = file.path)

    // A process can die before stop(), or between saving the outbox and removing this marker.
    fun recover(key: String) {
        val path = drafts.recording(key) ?: return
        if (path in drafts.activeRecordings || !Locals.owns(Beetle.app, path)) return
        val f = File(path)
        val state = drafts.state(key)
        val d = state.draft ?: Draft()
        if (f.length() > 0 && d.attachments.none { it.local == path } && drafts.outbox(key).none { o -> o.attachments.any { it.local == path } }) {
            if (!drafts.save(key, state.edited(d.copy(attachments = d.attachments + voice(f, 0))))) return
            changed.tryEmit(key)
        }
        drafts.recording(key, null)
    }

    suspend fun flush() = withContext(Dispatchers.Main.immediate) {
        resume()
        jobs.values.map { it.job }.joinAll()
        drafts.draftKeys().any { it !in refused && drafts.state(it).let { s -> s.change != null && s.other == null } }
    }

    /** The DM draft contains sealed file references and GIFs. Keep local paths, URLs and transcripts off the wire. */
    internal fun body(state: DraftState) = json(
        "version" to state.version,
        "change" to requireNotNull(state.change),
        "previousChange" to state.previousChange,
        "draft" to (state.draft?.let { draft ->
            json("text" to draft.text, "replyTo" to draft.replyTo, "replyFrom" to draft.replyFrom, "replyText" to draft.replyText,
                "attachments" to draft.attachments.map { a ->
                    if (a.gif != null) json("gif" to a.gif.encode()) else json("ref" to requireNotNull(a.ref))
                })
        } ?: JsonNull),
    )

    fun sync(key: String, soon: Boolean = false, refresh: Boolean = false) {
        val owner = Beetle.store.current ?: return
        jobs[key]?.takeIf { it.job.isActive }?.let { active ->
            if (soon) active.schedule.typed() else active.schedule.expedite(refresh)
            return
        }
        val schedule = DraftSchedule()
        val job = Beetle.scope.launch(start = CoroutineStart.LAZY) {
            try {
                if (soon) schedule.rest()
                do {
                    if (owner != Beetle.store.current) return@launch
                    schedule.begin()
                    val saved = drafts.state(key)
                    if (saved.other != null) return@launch
                    val file = saved.draft?.attachments?.firstOrNull { it.ref == null && it.gif == null }
                    val account = "account=" + Api.enc(owner.accountId)
                    if (file != null) {
                        val a = Outbox.uploadFile(key, file)
                        if (owner != Beetle.store.current) return@launch
                        val now = drafts.state(key)
                        val d = now.draft
                        if (d != null && file in d.attachments) {
                            check(drafts.save(key, now.edited(d.copy(attachments = d.attachments.map { if (it == file) a else it }))))
                            changed.emit(key)
                        }
                        continue
                    }
                    val url = "${ReplyReceiver.pathOf(key)}/chat/draft?$account"
                    val sent = saved.attempting()
                    if (sent !== saved) check(drafts.save(key, sent))
                    val reply = (if (sent.change == null) Beetle.api.get(url) else Beetle.api.put(url, body(sent))).jsonObject
                    if (owner != Beetle.store.current) return@launch
                    refused.remove(key)
                    val version = requireNotNull(reply.str("version"))
                    // A newer feed hint arrived during this read. Never flash the superseded draft in the composer.
                    if (sent.change == null && schedule.refresh && Beetle.repo.item(key)?.draftVersion.orEmpty() != version) continue
                    val remote = reply.getValue("draft").takeUnless { it == JsonNull }?.decode<Draft>()
                    check(remote?.attachments.orEmpty().all { it.local == null && (it.ref != null || it.gif != null) })
                    val now = drafts.state(key)
                    val next = now.answered(sent, remote, version, reply.bool("conflict"))
                    // Keep newer feed data if it reached us while this request was in flight.
                    if (!schedule.refresh && next.change == null) Beetle.repo.showDraft(key, next.draft, version)
                    if (next != now) {
                        check(drafts.save(key, next))
                        changed.emit(key)
                    }
                    if (next.other != null) break
                    if (schedule.refresh) continue
                    if (next.change == null) break
                    schedule.rest()
                } while (isActive)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (e !is ApiError || Pending.soft(e)) Outbox.later(Beetle.app) else refused += key
            } finally {
                if (jobs[key]?.job === coroutineContext[Job]) jobs.remove(key)
            }
        }
        jobs[key] = Worker(job, schedule)
        job.start()
    }
}


/** What is being typed goes once they stop for a moment: every key starts the wait again. Leaving the chat or
 * sending ends it at once. A feed event during a request schedules another read. */
internal class DraftSchedule(private val pause: Long = 1000) {
    private val urgent = Channel<Unit>(Channel.CONFLATED)
    private val keys = Channel<Unit>(Channel.CONFLATED)
    var refresh = false
        private set

    fun expedite(reread: Boolean) {
        refresh = refresh || reread
        urgent.trySend(Unit)
    }

    fun begin() {
        refresh = false
        urgent.tryReceive()
    }

    fun typed() { keys.trySend(Unit) }

    suspend fun rest() {
        keys.tryReceive()
        while (withTimeoutOrNull(pause) { select { urgent.onReceive { false }; keys.onReceive { true } } } == true) { /* still typing */ }
    }
}
