package com.teamofsilicons.beetle.phone

import android.Manifest
import android.content.ActivityNotFoundException
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.provider.AlarmClock
import android.text.format.DateFormat
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.app.RemoteInput
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.accounts.Seat
import com.teamofsilicons.beetle.MainActivity
import com.teamofsilicons.beetle.accounts.Seat.Companion.forSeat
import com.teamofsilicons.beetle.conv.Shared
import com.teamofsilicons.beetle.conv.Sharing
import com.teamofsilicons.beetle.conv.Shot
import com.teamofsilicons.beetle.conv.cameraAllowed
import com.teamofsilicons.beetle.conv.openCamera
import com.teamofsilicons.beetle.conv.shotFile
import com.teamofsilicons.beetle.conv.shotIntent
import com.teamofsilicons.beetle.data.ClockOffer
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.time.LocalTime
import java.time.format.DateTimeFormatter
import java.util.Calendar

// What a silicon asks on the phone, answered here: a question's buttons (or words typed in the
// notification), a photo taken for it, an alarm or timer set on the phone's own clock. Each answer,
// or a swipe that says "not now", goes back to the silicon (Phone.answer).

/** An answer tapped (or typed) in a silicon's question, or the question swiped away. */
class AnswerReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val seat = Seat.of(intent) ?: return
        val id = intent.getStringExtra(ID) ?: return
        when (intent.action) {
            ANSWER -> {
                val typed = RemoteInput.getResultsFromIntent(intent)?.getCharSequence(TYPED)?.toString()?.trim()
                val choice = typed?.takeIf { it.isNotEmpty() } ?: intent.getStringExtra(CHOICE) ?: return
                seat.notifier.answered(id, intent.getStringExtra(TITLE).orEmpty(), "You said “$choice”")
                later(seat) { Beetle.phone.answer(id, choice, typed = typed != null) }
            }
            DISMISSED -> later(seat) { Beetle.phone.answer(id, null, dismissed = true) }
        }
    }

    companion object {
        const val ANSWER = "com.teamofsilicons.beetle.phone.ANSWER"
        const val DISMISSED = "com.teamofsilicons.beetle.phone.DISMISSED"
        const val TYPED = "typed"
        private const val ID = "id"
        private const val CHOICE = "choice"
        private const val TITLE = "title"

        /** [choice] tapped; null for the button that takes typed words. */
        fun answer(context: Context, id: String, title: String, choice: String?): Intent = Intent(context, AnswerReceiver::class.java)
            .setAction(ANSWER).putExtra(ID, id).putExtra(TITLE, title).apply { if (choice != null) putExtra(CHOICE, choice) }

        fun dismissed(context: Context, id: String): Intent = Intent(context, AnswerReceiver::class.java).setAction(DISMISSED).putExtra(ID, id)
    }
}

/** What a silicon wants now, answered from its notification. A yes that Android has to be asked for as well opens Beetle instead ([MainActivity.permitIntent]). */
class PermitReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val id = intent.getStringExtra(ID) ?: return
        val answer = PermitAnswer.of(intent.getStringExtra(CHOICE)) ?: return
        later(Seat.of(intent) ?: return) { Beetle.phone.answerPermit(id, answer) { why -> Beetle.notifier.permitFailed(id, why) } }
    }

    companion object {
        private const val ID = "id"
        private const val CHOICE = "choice"
        fun intent(context: Context, id: String, answer: PermitAnswer): Intent = Intent(context, PermitReceiver::class.java)
            .setAction("com.teamofsilicons.beetle.phone.PERMIT.$id.${answer.id}").putExtra(ID, id).putExtra(CHOICE, answer.id)
    }
}

/**
 * A silicon asked for a photo: the phone's camera, then the photo in that silicon's chat, ready to
 * send with a word or without. Nothing goes until the carbon sends it; backing out of the camera
 * leaves the request where it was. Without the camera permission the camera app opens by itself, and
 * the photo is chosen on coming back (conv/Capture.kt).
 */
class PhotoActivity : ComponentActivity() {
    private val seat: Seat? by lazy { Seat.of(intent) }
    private var file: File? = null
    /** The camera app is open by itself; [left] once it covered this. */
    private var away = false
    private var left = false
    private val take = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { done(it.resultCode == RESULT_OK) }
    private val ask = registerForActivityResult(ActivityResultContracts.RequestPermission()) { ok -> if (ok) take() else if (openCamera(this, Shot.Photo)) away = true else none() }
    private val pick = registerForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri -> if (uri == null) finish() else picked(uri) }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // Back after Android set this aside while the camera was open: the photo's answer comes next.
        savedInstanceState?.getString(FILE)?.let { file = File(it); return }
        if (savedInstanceState?.getBoolean(AWAY) == true) { away = true; left = true; return }
        if (savedInstanceState != null) return
        if (cameraAllowed(this)) take() else ask.launch(Manifest.permission.CAMERA)
    }

    private fun take() {
        val made = shotFile(this, Shot.Photo)
        file = made
        try { take.launch(shotIntent(this, Shot.Photo, made)) } catch (_: ActivityNotFoundException) { none() }
    }

    private fun none() {
        Toast.makeText(this, "This phone has no camera app.", Toast.LENGTH_LONG).show()
        finish()
    }

    override fun onStop() {
        super.onStop()
        if (away) left = true
    }

    override fun onResume() {
        super.onResume()
        if (!away || !left) return
        away = false
        pick.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
    }

    private fun picked(uri: Uri) {
        val made = shotFile(this, Shot.Photo)
        file = made
        (seat ?: return finish()).scope.launch {
            val ok = withContext(Dispatchers.IO) { runCatching { contentResolver.openInputStream(uri)!!.use { from -> made.outputStream().use { from.copyTo(it) } } }.isSuccess }
            done(ok)
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        file?.let { outState.putString(FILE, it.path) }
        outState.putBoolean(AWAY, away)
    }

    private fun done(ok: Boolean) {
        val f = file
        val key = intent.getStringExtra(CHAT)
        val seat = seat
        if (ok && f != null && f.length() > 0 && key != null && seat != null) {
            intent.getStringExtra(ID)?.let { seat.notifier.cancelOffer(it) }
            seat.inside { Sharing.hold(this, f, f.name, "image/jpeg", key) }
            startActivity(MainActivity.chatIntent(this, key).forSeat(seat))
        } else f?.delete()
        finish()
    }

    companion object {
        private const val ID = "id"
        private const val CHAT = "chat"
        private const val FILE = "file"
        private const val AWAY = "away"

        fun intent(context: Context, id: String, chat: String?): Intent = Intent(context, PhotoActivity::class.java)
            .setAction("com.teamofsilicons.beetle.PHOTO.$id")
            .putExtra(ID, id).putExtra(CHAT, chat)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    }
}

/** A silicon offered an alarm or a timer: one tap puts it in the phone's own clock app. */
class ClockActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val seat = Seat.of(intent)
        if (savedInstanceState != null || seat == null) { finish(); return }
        val id = intent.getStringExtra(ID)
        val label = intent.getStringExtra(LABEL).orEmpty()
        val timer = intent.getIntExtra(TIMER, 0)
        val time = intent.getStringExtra(TIME)?.let { runCatching { LocalTime.parse(it) }.getOrNull() }
        val days = intent.getStringArrayListExtra(DAYS).orEmpty()
        val clock = when {
            timer > 0 -> Intent(AlarmClock.ACTION_SET_TIMER).putExtra(AlarmClock.EXTRA_LENGTH, timer)
            time != null -> Intent(AlarmClock.ACTION_SET_ALARM).putExtra(AlarmClock.EXTRA_HOUR, time.hour).putExtra(AlarmClock.EXTRA_MINUTES, time.minute).apply {
                val on = days.mapNotNull { CALENDAR[it] }
                if (on.isNotEmpty()) putExtra(AlarmClock.EXTRA_DAYS, ArrayList(on))
            }
            else -> { finish(); return }
        }.putExtra(AlarmClock.EXTRA_SKIP_UI, true).apply { if (label.isNotBlank()) putExtra(AlarmClock.EXTRA_MESSAGE, label) }
        try {
            startActivity(clock)
            if (id != null) {
                seat.notifier.answered(id, intent.getStringExtra(TITLE).orEmpty(), if (timer > 0) "Timer started" else "Alarm set")
                seat.scope.launch { seat.phone.answer(id, "set") }
            }
        } catch (_: ActivityNotFoundException) {
            Toast.makeText(this, "No clock app on this phone takes ${if (timer > 0) "timers" else "alarms"}.", Toast.LENGTH_LONG).show()
        }
        finish()
    }

    companion object {
        private const val ID = "id"
        private const val TITLE = "title"
        private const val LABEL = "label"
        private const val TIMER = "timer"
        private const val TIME = "time"
        private const val DAYS = "days"
        private val CALENDAR = mapOf(
            "mon" to Calendar.MONDAY, "tue" to Calendar.TUESDAY, "wed" to Calendar.WEDNESDAY, "thu" to Calendar.THURSDAY,
            "fri" to Calendar.FRIDAY, "sat" to Calendar.SATURDAY, "sun" to Calendar.SUNDAY,
        )

        fun intent(context: Context, id: String, a: ClockOffer, label: String, title: String): Intent = Intent(context, ClockActivity::class.java)
            .setAction("com.teamofsilicons.beetle.CLOCK.$id")
            .putExtra(ID, id).putExtra(TITLE, title).putExtra(LABEL, label)
            .putExtra(TIMER, a.timer ?: 0).putExtra(TIME, a.time).putStringArrayListExtra(DAYS, ArrayList(a.days))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)

        /** "Alarm at 6:30 AM", "25 min timer": short, so the shade doesn't cut it. */
        fun words(context: Context, a: ClockOffer): String {
            a.timer?.let { return "${spoken(it)} timer" }
            val t = a.time?.let { runCatching { LocalTime.parse(it) }.getOrNull() } ?: return "Alarm"
            return "Alarm at " + t.format(DateTimeFormatter.ofPattern(if (DateFormat.is24HourFormat(context)) "HH:mm" else "h:mm a"))
        }

        /** The days an alarm repeats on: "Weekdays", "Mon Thu"; none for an alarm that rings once. */
        fun days(a: ClockOffer): String? {
            val days = a.days.map { it.lowercase().take(3) }.toSet()
            return when {
                a.timer != null || days.isEmpty() -> null
                days.size == 7 -> "Every day"
                days == setOf("mon", "tue", "wed", "thu", "fri") -> "Weekdays"
                days == setOf("sat", "sun") -> "Weekends"
                else -> listOf("mon", "tue", "wed", "thu", "fri", "sat", "sun").filter { it in days }.joinToString(" ") { it.replaceFirstChar { c -> c.uppercase() } }
            }
        }

        /** 5400 -> "1 h 30 min" */
        fun spoken(seconds: Int): String {
            val parts = mutableListOf<String>()
            var left = seconds
            for ((unit, name) in listOf(3600 to "h", 60 to "min", 1 to "s")) {
                val k = left / unit
                left -= k * unit
                if (k > 0) parts += "$k $name"
            }
            return parts.joinToString(" ")
        }
    }
}
