package com.teamofsilicons.beetle.live

import android.app.Notification
import android.app.PendingIntent
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.os.Build
import android.util.Log
import androidx.compose.ui.graphics.toArgb
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.ServiceCompat
import androidx.core.graphics.drawable.IconCompat
import androidx.lifecycle.LifecycleService
import androidx.lifecycle.lifecycleScope
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.accounts.Seat.Companion.forSeat
import com.teamofsilicons.beetle.MainActivity
import com.teamofsilicons.beetle.R
import com.teamofsilicons.beetle.data.turnElsewhere
import com.teamofsilicons.beetle.data.Entry
import com.teamofsilicons.beetle.data.Live
import com.teamofsilicons.beetle.data.Step
import com.teamofsilicons.beetle.data.arr
import com.teamofsilicons.beetle.data.decode
import com.teamofsilicons.beetle.data.obj
import com.teamofsilicons.beetle.data.str
import com.teamofsilicons.beetle.data.type
import com.teamofsilicons.beetle.net.Api
import com.teamofsilicons.beetle.notify.Arrivals
import com.teamofsilicons.beetle.notify.Notifier
import com.teamofsilicons.beetle.notify.Pictures
import com.teamofsilicons.beetle.ui.Ui
import com.teamofsilicons.beetle.ui.When
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonObject

/**
 * Follows silicons working on the carbon's messages after Beetle leaves the screen, as Live Updates
 * (Android 16: a chip in the status bar with the time it has been working, the steps in the shade,
 * on the lock screen). Ends when the answer comes, which then shows as the chat's notification.
 * A foreground service only while that lasts (at most a quarter of an hour).
 */
class WorkingService : LifecycleService() {
    private class Run(val wait: Working.Wait, var startedAt: Long, var steps: List<Step> = emptyList(), var text: String = "", var face: Bitmap? = null)

    /** By what each wait goes by ([Working.Wait.id]): the silicon's chat, and the account. */
    private val runs = LinkedHashMap<String, Run>()
    private val jobs = HashMap<String, Job>()
    /** Answered, and being told of. */
    private val ending = HashSet<String>()
    private var front: String? = null
    private val manager by lazy { NotificationManagerCompat.from(this) }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        super.onStartCommand(intent, flags, startId)
        if (intent?.action == STOP) {
            intent.getStringExtra("id")?.let { stopWork(it) }
            return START_NOT_STICKY
        }
        val waits = Working.pending()
        if (waits.isEmpty()) {
            // startForegroundService was called: Android wants a notification even to stop at once.
            goForeground("idle", placeholder())
            stopSelf()
            return START_NOT_STICKY
        }
        for (w in waits) if (w.id !in runs) runs[w.id] = Run(w, w.since)
        val first = runs.keys.first()
        goForeground(first, build(runs.getValue(first)))
        runs.keys.toList().forEach { follow(it) }
        lifecycleScope.launch { delay(15 * 60_000L); stopSelf() }
        return START_NOT_STICKY
    }

    private fun goForeground(id: String, n: Notification) {
        front = id
        val type = if (Build.VERSION.SDK_INT >= 34) ServiceInfo.FOREGROUND_SERVICE_TYPE_REMOTE_MESSAGING else 0
        runCatching { ServiceCompat.startForeground(this, Notifier.idOf("work:$id"), n, type) }
            .onFailure { Log.w("BeetleWorking", "Could not go to the foreground", it); stopSelf() }
    }

    private fun follow(id: String) {
        if (jobs[id]?.isActive == true) return
        val run = runs[id] ?: return
        val w = run.wait
        jobs[id] = lifecycleScope.launch(w.seat.bound) {
            runCatching { run.face = Pictures.of(this@WorkingService, w.who, px = 96) }
            show(id)
            val base = "/api/silicons/${Api.enc(w.key.removePrefix("s:"))}"
            w.seat.api.stream("$base/events").collect { ev -> onEvent(id, ev) }
        }
    }

    private fun onEvent(id: String, ev: JsonObject) {
        val run = runs[id] ?: return
        if (ev.turnElsewhere) return
        when (ev.type) {
            "history" -> {
                val answer = ev.arr("entries")?.mapNotNull { runCatching { it.decode<Entry>() }.getOrNull() }
                    ?.lastOrNull { !it.mine && it.bubbly && (When.parse(it.at)?.toEpochMilli() ?: 0) > run.wait.since - 2_000 }
                if (answer != null) { done(id, answer); return }
                ev.obj("live")?.let { runCatching { it.decode<Live>() }.getOrNull() }?.let { l ->
                    run.steps = l.steps
                    run.text = l.text
                    When.parse(l.startedAt)?.toEpochMilli()?.let { run.startedAt = it }
                    show(id)
                }
            }
            "turn.start" -> { When.parse(ev.obj("turn")?.str("startedAt"))?.toEpochMilli()?.let { run.startedAt = it }; show(id) }
            "turn.step" -> {
                val step = ev.obj("step")?.let { runCatching { it.decode<Step>() }.getOrNull() } ?: return
                val i = run.steps.indexOfFirst { it.id == step.id }
                run.steps = if (i >= 0) run.steps.toMutableList().also { it[i] = step } else run.steps + step
                show(id)
            }
            "turn.text" -> {
                val had = run.text.isNotEmpty()
                run.text += ev.str("delta").orEmpty()
                if (!had) show(id)
            }
            "turn.end" -> {
                val e = ev.obj("entry")?.let { runCatching { it.decode<Entry>() }.getOrNull() }
                if (e != null && e.bubbly) done(id, e) else stopFollowing(id)
            }
            "message" -> {
                val e = ev.obj("entry")?.let { runCatching { it.decode<Entry>() }.getOrNull() } ?: return
                if (Working.answers(e)) done(id, e)
            }
        }
    }

    /** The answer: the chat's own notification, as any message's (with reply, bubble and the rest). */
    private fun done(id: String, e: Entry) {
        val w = runs[id]?.wait ?: return
        if (!ending.add(id)) return
        w.seat.inside { Working.answered(w.key) }
        // The way a push goes: what Beetle has of the chat by now says whether it is muted or read already.
        lifecycleScope.launch(w.seat.bound) {
            try { Arrivals.arrived(w.key, When.parse(e.at)?.toEpochMilli()?.minus(1_000), Arrivals.hushed()) } finally { ending.remove(id); stopFollowing(id) }
        }
    }

    private fun stopWork(id: String) {
        val w = runs[id]?.wait ?: return
        lifecycleScope.launch(w.seat.bound) {
            runCatching { w.seat.api.post("/api/silicons/${Api.enc(w.key.removePrefix("s:"))}/chat/stop") }
            Working.answered(w.key)
            stopFollowing(id)
        }
    }

    private fun stopFollowing(id: String) {
        jobs.remove(id)?.cancel()
        runs.remove(id)
        manager.cancel(Notifier.idOf("work:$id"))
        val next = runs.keys.firstOrNull()
        when {
            next == null -> { ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE); stopSelf() }
            front == id -> goForeground(next, build(runs.getValue(next)))
        }
    }

    @Suppress("MissingPermission")
    private fun show(id: String) {
        val run = runs[id] ?: return
        if (!Notifier.allowed(this)) return
        runCatching { manager.notify(Notifier.idOf("work:$id"), build(run)) }
    }

    /**
     * A Live Update: ongoing, asked to be promoted, a title, and the progress style. The bar is the
     * steps so far (each a segment, the silicon's face riding the end); before any, it waits.
     */
    private fun build(run: Run): Notification {
        val seat = run.wait.seat
        val key = run.wait.key
        val id = run.wait.id
        val open = PendingIntent.getActivity(this, Notifier.idOf("work-open:$id"), MainActivity.chatIntent(this, key).forSeat(seat), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val stop = PendingIntent.getService(this, Notifier.idOf("work-stop:$id"), Intent(this, WorkingService::class.java).setAction(STOP).putExtra("id", id).forSeat(seat), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        // The newest step is the one on the go; once the answer is being written, they are all done.
        val writing = run.text.isNotBlank()
        val step = run.steps.lastOrNull()
        val doing = when {
            writing -> "Writing the answer"
            step != null && step.label.isNotBlank() -> step.label
            else -> "On your message"
        }
        val done = if (writing) run.steps.size else (run.steps.size - 1).coerceAtLeast(0)
        val style = NotificationCompat.ProgressStyle().setStyledByProgress(false)
        if (run.steps.isEmpty()) style.setProgressIndeterminate(true)
        else {
            style.setProgressSegments(run.steps.map { NotificationCompat.ProgressStyle.Segment(1).setColor(Ui.accent.toArgb()) } + NotificationCompat.ProgressStyle.Segment(1).setColor(Ui.border.toArgb()))
            style.setProgress(done.coerceAtMost(run.steps.size))
            run.face?.let { style.setProgressTrackerIcon(IconCompat.createWithBitmap(it)) }
        }
        val count = run.steps.size
        return NotificationCompat.Builder(this, seat.notifier.channel(Notifier.WORKING))
            .setSubText(seat.label)
            .setSmallIcon(R.drawable.ic_stat_beetle)
            .setContentTitle(run.wait.title)
            .setContentText(if (count > 0) "$doing · ${if (count == 1) "1 step" else "$count steps"}" else doing)
            .setLargeIcon(run.face)
            .setStyle(style)
            .setOngoing(true)
            .setRequestPromotedOngoing(true)
            .setWhen(run.startedAt)
            .setShowWhen(true)
            .setUsesChronometer(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setCategory(NotificationCompat.CATEGORY_PROGRESS)
            .setContentIntent(open)
            .addAction(R.drawable.ic_stat_beetle, "Stop", stop)
            .build()
    }

    private fun placeholder(): Notification = NotificationCompat.Builder(this, Beetle.notifier.channel(Notifier.WORKING))
        .setSmallIcon(R.drawable.ic_stat_beetle).setContentTitle("Beetle").setSilent(true).build()

    override fun onDestroy() {
        jobs.values.forEach { it.cancel() }
        runs.keys.forEach { manager.cancel(Notifier.idOf("work:$it")) }
        super.onDestroy()
    }

    companion object {
        const val STOP = "com.teamofsilicons.beetle.WORK_STOP"
    }
}
