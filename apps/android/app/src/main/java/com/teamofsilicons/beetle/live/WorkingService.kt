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

    private val runs = LinkedHashMap<String, Run>()
    private val jobs = HashMap<String, Job>()
    /** Answered, and being told of. */
    private val ending = HashSet<String>()
    private var front: String? = null
    private val manager by lazy { NotificationManagerCompat.from(this) }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        super.onStartCommand(intent, flags, startId)
        if (intent?.action == STOP) {
            intent.getStringExtra("key")?.let { stopWork(it) }
            return START_NOT_STICKY
        }
        val waits = Working.pending()
        if (waits.isEmpty()) {
            // startForegroundService was called: Android wants a notification even to stop at once.
            goForeground("idle", placeholder())
            stopSelf()
            return START_NOT_STICKY
        }
        for (w in waits) if (w.key !in runs) runs[w.key] = Run(w, w.since)
        val first = runs.keys.first()
        goForeground(first, build(runs.getValue(first)))
        runs.keys.toList().forEach { follow(it) }
        lifecycleScope.launch { delay(15 * 60_000L); stopSelf() }
        return START_NOT_STICKY
    }

    private fun goForeground(key: String, n: Notification) {
        front = key
        val type = if (Build.VERSION.SDK_INT >= 34) ServiceInfo.FOREGROUND_SERVICE_TYPE_REMOTE_MESSAGING else 0
        runCatching { ServiceCompat.startForeground(this, Notifier.idOf("work:$key"), n, type) }
            .onFailure { Log.w("BeetleWorking", "Could not go to the foreground", it); stopSelf() }
    }

    private fun follow(key: String) {
        if (jobs[key]?.isActive == true) return
        val run = runs[key] ?: return
        jobs[key] = lifecycleScope.launch {
            runCatching { run.face = Pictures.of(this@WorkingService, run.wait.who, px = 96) }
            show(key)
            val base = "/api/silicons/${Api.enc(key.removePrefix("s:"))}"
            Beetle.api.stream("$base/events").collect { ev -> onEvent(key, ev) }
        }
    }

    private fun onEvent(key: String, ev: JsonObject) {
        val run = runs[key] ?: return
        if (ev.turnElsewhere) return
        when (ev.type) {
            "history" -> {
                val answer = ev.arr("entries")?.mapNotNull { runCatching { it.decode<Entry>() }.getOrNull() }
                    ?.lastOrNull { !it.mine && it.bubbly && (When.parse(it.at)?.toEpochMilli() ?: 0) > run.wait.since - 2_000 }
                if (answer != null) { done(key, answer); return }
                ev.obj("live")?.let { runCatching { it.decode<Live>() }.getOrNull() }?.let { l ->
                    run.steps = l.steps
                    run.text = l.text
                    When.parse(l.startedAt)?.toEpochMilli()?.let { run.startedAt = it }
                    show(key)
                }
            }
            "turn.start" -> { When.parse(ev.obj("turn")?.str("startedAt"))?.toEpochMilli()?.let { run.startedAt = it }; show(key) }
            "turn.step" -> {
                val step = ev.obj("step")?.let { runCatching { it.decode<Step>() }.getOrNull() } ?: return
                val i = run.steps.indexOfFirst { it.id == step.id }
                run.steps = if (i >= 0) run.steps.toMutableList().also { it[i] = step } else run.steps + step
                show(key)
            }
            "turn.text" -> {
                val had = run.text.isNotEmpty()
                run.text += ev.str("delta").orEmpty()
                if (!had) show(key)
            }
            "turn.end" -> {
                val e = ev.obj("entry")?.let { runCatching { it.decode<Entry>() }.getOrNull() }
                if (e != null && e.bubbly) done(key, e) else stopFollowing(key)
            }
            "message" -> {
                val e = ev.obj("entry")?.let { runCatching { it.decode<Entry>() }.getOrNull() } ?: return
                if (Working.answers(e)) done(key, e)
            }
        }
    }

    /** The answer: the chat's own notification, as any message's (with reply, bubble and the rest). */
    private fun done(key: String, e: Entry) {
        if (runs[key] == null || !ending.add(key)) return
        Working.answered(key)
        // The way a push goes: what Beetle has of the chat by now says whether it is muted or read already.
        lifecycleScope.launch {
            try { Arrivals.arrived(key, When.parse(e.at)?.toEpochMilli()?.minus(1_000), Arrivals.hushed()) } finally { ending.remove(key); stopFollowing(key) }
        }
    }

    private fun stopWork(key: String) {
        lifecycleScope.launch {
            runCatching { Beetle.api.post("/api/silicons/${Api.enc(key.removePrefix("s:"))}/chat/stop") }
            Working.answered(key)
            stopFollowing(key)
        }
    }

    private fun stopFollowing(key: String) {
        jobs.remove(key)?.cancel()
        runs.remove(key)
        manager.cancel(Notifier.idOf("work:$key"))
        val next = runs.keys.firstOrNull()
        when {
            next == null -> { ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE); stopSelf() }
            front == key -> goForeground(next, build(runs.getValue(next)))
        }
    }

    @Suppress("MissingPermission")
    private fun show(key: String) {
        val run = runs[key] ?: return
        if (!Notifier.allowed(this)) return
        runCatching { manager.notify(Notifier.idOf("work:$key"), build(run)) }
    }

    /**
     * A Live Update: ongoing, asked to be promoted, a title, and the progress style. The bar is the
     * steps so far (each a segment, the silicon's face riding the end); before any, it waits.
     */
    private fun build(run: Run): Notification {
        val key = run.wait.key
        val open = PendingIntent.getActivity(this, Notifier.idOf("work-open:$key"), MainActivity.chatIntent(this, key), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val stop = PendingIntent.getService(this, Notifier.idOf("work-stop:$key"), Intent(this, WorkingService::class.java).setAction(STOP).putExtra("key", key), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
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
        return NotificationCompat.Builder(this, Notifier.WORKING)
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

    private fun placeholder(): Notification = NotificationCompat.Builder(this, Notifier.WORKING)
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
