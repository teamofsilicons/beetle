package com.teamofsilicons.beetle.notify

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.app.RemoteInput
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.accounts.Seat
import com.teamofsilicons.beetle.accounts.Seat.Companion.forSeat
import com.teamofsilicons.beetle.data.BeetleJson
import com.teamofsilicons.beetle.data.Changes
import com.teamofsilicons.beetle.data.Outbox
import com.teamofsilicons.beetle.data.Outgoing
import com.teamofsilicons.beetle.data.Rail
import com.teamofsilicons.beetle.data.json
import com.teamofsilicons.beetle.net.Api
import com.teamofsilicons.beetle.ui.When
import com.teamofsilicons.beetle.ui.chat.ChatModel
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.builtins.MapSerializer
import kotlinx.serialization.builtins.serializer
import java.time.Instant
import java.util.concurrent.TimeUnit

/** A reply typed into a message's notification: sent to the chat, and shown there. */
class ReplyReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val text = RemoteInput.getResultsFromIntent(intent)?.getCharSequence(REPLY)?.toString()?.trim().orEmpty()
        val key = intent.getStringExtra("key") ?: return
        val seat = Seat.of(intent) ?: return
        val owner = seat.store.current ?: return
        if (text.isEmpty()) return
        val title = intent.getStringExtra("title").orEmpty()
        val group = intent.getBooleanExtra("group", false)
        val done = goAsync()
        seat.scope.launch {
            try {
                val o = Outgoing(nonce = ChatModel.nonce(), text = text, at = Instant.now().toString())
                val saved = Outbox.add(key, listOf(o))
                // The receiver has a short lifetime. The normal outbox owns any longer retry.
                if (saved) withTimeoutOrNull(6000) { Outbox.start(key, o.nonce).join() }
                if (owner != seat.store.current) return@launch
                val pending = Beetle.drafts.outbox(key).firstOrNull { it.nonce == o.nonce }
                val state = when {
                    !saved || pending?.failed == true -> Notifier.Sent.Failed
                    pending != null -> Notifier.Sent.Waiting
                    else -> Notifier.Sent.Sent
                }
                Beetle.notifier.replied(key, title, group, text, state)
            } finally { done.finish() }
        }
    }

    companion object {
        const val REPLY = "reply"

        fun intent(context: Context, key: String, title: String, group: Boolean): Intent =
            Intent(context, ReplyReceiver::class.java).setAction("com.teamofsilicons.beetle.REPLY.$key")
                .putExtra("key", key).putExtra("title", title).putExtra("group", group).forSeat()

        fun pathOf(key: String): String =
            if (key.startsWith("s:")) "/api/silicons/${Api.enc(key.removePrefix("s:"))}" else "/api/chats/${Api.enc(key.removePrefix("c:"))}"
    }
}

/** "Mark as read" on a message's notification: Beetle marks the chat read as when it is opened. */
class ReadReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val key = intent.getStringExtra("key") ?: return
        val seat = Seat.of(intent)?.takeIf { it.signedIn } ?: return
        seat.notifier.clearChat(key)
        seat.repo.readHere(key)
        val done = goAsync()
        seat.scope.launch {
            // Reading a chat's history (not just peeking at it) is what marks it read (server/chats.js).
            runCatching { Beetle.api.get("${ReplyReceiver.pathOf(key)}/chat") }
            done.finish()
        }
    }

    companion object {
        fun intent(context: Context, key: String): Intent =
            Intent(context, ReadReceiver::class.java).setAction("com.teamofsilicons.beetle.READ.$key").putExtra("key", key)
    }
}

/**
 * Beetle's look in the background, every quarter of an hour or so: new messages when there is no
 * push to tell of them, and what silicons asked of this phone (phone/Phone.kt).
 */
class SyncWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        if (Beetle.foreground) return Result.success()
        for (seat in Beetle.accounts.all.value) if (seat.open) seat.within {
            Arrivals.again()
            if (Outbox.waiting() || Changes.all.value.any { it.waiting }) Outbox.later(applicationContext)
            runCatching { Beetle.phone.sync() }
            if (!Beetle.phone.pushes) runCatching { unread() }
        }
        return Result.success()
    }

    /** Chats with more unread than at the last look get a notification with their newest line. */
    private suspend fun unread() {
        val rail = Beetle.api.get("/api/rail", Rail.serializer())
        Beetle.notifier.sweep(rail)
        val map = MapSerializer(String.serializer(), Int.serializer())
        val before = Beetle.prefs.lastUnread?.let { runCatching { BeetleJson.decodeFromString(map, it) }.getOrNull() }
        val now = rail.items.associate { it.key to it.unread }
        Beetle.prefs.lastUnread = BeetleJson.encodeToString(map, now)
        if (before == null) return
        for (item in rail.items) {
            val last = item.last ?: continue
            if (item.unread <= (before[item.key] ?: 0) || last.mine || item.muted || item.blocked || Beetle.seat.loudness.muted) continue
            Beetle.notifier.message(item.key, item.title, item.isGroup, item.who, item.senderOf(last.from, rail.items), Arrivals.plain(last.text, Arrivals.withMe(rail.items)), When.parse(last.at ?: item.at)?.toEpochMilli() ?: System.currentTimeMillis(), Arrivals.hushed())
        }
    }

    companion object {
        fun schedule(context: Context) {
            val work = PeriodicWorkRequestBuilder<SyncWorker>(15, TimeUnit.MINUTES)
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .build()
            WorkManager.getInstance(context).enqueueUniquePeriodicWork("beetle-sync", ExistingPeriodicWorkPolicy.KEEP, work)
        }

        fun cancel(context: Context) = WorkManager.getInstance(context).cancelUniqueWork("beetle-sync")

        /** What the list says now, so the next look in the background tells only of what is newer. */
        fun remember() {
            val items = Beetle.repo.rail.value.items
            if (items.isEmpty()) return
            Beetle.prefs.lastUnread = BeetleJson.encodeToString(MapSerializer(String.serializer(), Int.serializer()), items.associate { it.key to it.unread })
        }
    }
}
