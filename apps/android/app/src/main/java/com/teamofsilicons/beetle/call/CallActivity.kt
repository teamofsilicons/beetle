package com.teamofsilicons.beetle.call

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.view.WindowManager
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.data.BeetleJson
import com.teamofsilicons.beetle.data.Ringing
import com.teamofsilicons.beetle.data.Who
import com.teamofsilicons.beetle.ui.Avatar
import com.teamofsilicons.beetle.ui.BeetleTheme
import com.teamofsilicons.beetle.ui.Button
import com.teamofsilicons.beetle.ui.Creature
import com.teamofsilicons.beetle.ui.Look
import com.teamofsilicons.beetle.ui.Ph
import com.teamofsilicons.beetle.ui.PhFill
import com.teamofsilicons.beetle.ui.PhIcon
import com.teamofsilicons.beetle.ui.Shapes
import com.teamofsilicons.beetle.ui.Type
import com.teamofsilicons.beetle.ui.Ui
import com.teamofsilicons.beetle.ui.When
import com.teamofsilicons.beetle.ui.toneOf
import kotlinx.coroutines.delay

/**
 * The call screen: a call being placed or on, or one ringing here. It also asks what a call needs
 * first, once: Ring's recording notice, then the microphone.
 */
class CallActivity : ComponentActivity() {
    private sealed interface Ask {
        data class Place(val key: String, val title: String, val who: Who, val group: Boolean) : Ask
        data class Answer(val r: Ringing) : Ask
    }

    private var notice by mutableStateOf<Ask?>(null)
    private var waiting: Ask? = null
    private var incoming by mutableStateOf<Ringing?>(null)
    private var proximity: PowerManager.WakeLock? = null

    private val mic = registerForActivityResult(ActivityResultContracts.RequestPermission()) { ok ->
        val ask = waiting ?: return@registerForActivityResult
        waiting = null
        if (ok) go(ask) else {
            Toast.makeText(this, "Beetle needs the microphone for calls. Allow it in Settings, then try again.", Toast.LENGTH_LONG).show()
            if (ask is Ask.Place) finish()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge(statusBarStyle = SystemBarStyle.light(0, 0), navigationBarStyle = SystemBarStyle.light(0, 0))
        super.onCreate(savedInstanceState)
        if (Build.VERSION.SDK_INT >= 27) {
            setShowWhenLocked(true)
            setTurnScreenOn(true)
        } else {
            @Suppress("DEPRECATION")
            window.addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON)
        }
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        handle(intent)
        setContent { BeetleTheme { Screen() } }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handle(intent)
    }

    override fun onDestroy() {
        ear(false)
        super.onDestroy()
    }

    private fun handle(intent: Intent?) {
        when (intent?.action) {
            PLACE -> {
                if (Beetle.calls.busy) return
                val who = intent.getStringExtra("who")?.let { runCatching { BeetleJson.decodeFromString(Who.serializer(), it) }.getOrNull() } ?: Who()
                proceed(Ask.Place(intent.getStringExtra("key") ?: return finish(), intent.getStringExtra("title").orEmpty(), who, intent.getBooleanExtra("group", false)))
            }
            INCOMING -> ringingOf(intent)?.let { r -> Beetle.calls.remember(r); incoming = r }
            ANSWER -> ringingOf(intent)?.let { r -> Beetle.calls.remember(r); incoming = r; proceed(Ask.Answer(r)) }
        }
    }

    private fun ringingOf(intent: Intent): Ringing? = intent.getStringExtra("ringing")?.let { runCatching { BeetleJson.decodeFromString(Ringing.serializer(), it) }.getOrNull() }
        ?.let { r -> r.copy(from = Beetle.repo.known(r.from)) }      // the caller's face as the list of chats draws it

    /** The recording notice, the first time; then the microphone; then the call. */
    private fun proceed(ask: Ask) {
        if (!Beetle.prefs.recordingConsent) { notice = ask; return }
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            waiting = ask
            mic.launch(Manifest.permission.RECORD_AUDIO)
            return
        }
        go(ask)
    }

    private fun go(ask: Ask) {
        when (ask) {
            is Ask.Place -> Beetle.calls.place(ask.key, ask.title, ask.who, ask.group)
            is Ask.Answer -> {
                incoming = null
                Beetle.calls.answer(ask.r.ringid, ask.r.invitation, ask.r.from, ask.r.group)
            }
        }
    }

    /** The screen goes dark against the ear while the call plays through the earpiece. */
    private fun ear(on: Boolean) {
        if (on == (proximity?.isHeld == true)) return
        if (on) {
            val power = getSystemService(PowerManager::class.java)
            if (!power.isWakeLockLevelSupported(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK)) return
            proximity = power.newWakeLock(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK, "beetle:call").also { it.acquire(4 * 60 * 60 * 1000L) }
        } else {
            proximity?.let { if (it.isHeld) it.release() }
            proximity = null
        }
    }

    @Composable
    private fun Screen() {
        val now by Beetle.calls.now.collectAsState()
        val ringing by Beetle.calls.ringing.collectAsState()
        val speaker by Beetle.calls.speaker.collectAsState()
        val ring = incoming
        val ask = notice
        // A call that stopped ringing before it was answered here goes away.
        LaunchedEffect(ringing, ring) {
            if (ring != null && ringing.none { it.ringid == ring.ringid }) { delay(400); if (incoming?.ringid == ring.ringid && Beetle.calls.ringing.value.none { it.ringid == ring.ringid }) incoming = null }
        }
        val nothing = now == null && ring == null && ask == null
        LaunchedEffect(nothing) { if (nothing) { delay(350); if (Beetle.calls.now.value == null && incoming == null && notice == null) finish() } }
        LaunchedEffect(now?.phase, speaker) { ear(now != null && now?.over == false && now?.phase != Phase.Starting && !speaker) }

        val shown: CallUi? = now
        when {
            ask != null -> Notice(ask)
            ring != null && (shown == null || shown.over) -> Incoming(ring)
            shown != null -> OnCall(shown, speaker)
            else -> Box(Modifier.fillMaxSize().background(Ui.canvas))
        }
    }

    @Composable
    private fun Backdrop(who: Who, group: Boolean, content: @Composable () -> Unit) {
        val wash = when {
            group -> toneOf(who.id.ifBlank { who.name }).tint
            who.isSilicon -> lerp(Ui.background, Creature.look(who.creature).colors[0], 0.12f)
            else -> toneOf(who.uuid ?: who.id).tint
        }
        Box(Modifier.fillMaxSize().background(lerp(Ui.background, wash, 0.75f)).statusBarsPadding().navigationBarsPadding()) { content() }
    }

    @Composable
    private fun Heading(who: Who, title: String, group: Boolean, words: String, extra: @Composable () -> Unit = {}) {
        Column(Modifier.fillMaxWidth().padding(top = 72.dp, start = 24.dp, end = 24.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Avatar(who, size = 112.dp, group = group)
            Spacer(Modifier.height(18.dp))
            Text(title.ifBlank { who.label }, style = Type.display, textAlign = TextAlign.Center, maxLines = 2, overflow = TextOverflow.Ellipsis)
            Spacer(Modifier.height(6.dp))
            Text(words, style = Type.body.copy(color = Ui.secondary), textAlign = TextAlign.Center)
            extra()
        }
    }

    @Composable
    private fun Notice(ask: Ask) {
        val (who, title, group) = when (ask) {
            is Ask.Place -> Triple(ask.who, ask.title, ask.group)
            is Ask.Answer -> Triple(ask.r.from, ask.r.from.label, ask.r.group)
        }
        Backdrop(who, group) {
            Column(Modifier.fillMaxSize()) {
                Heading(who, title, group, if (ask is Ask.Answer) "Calling…" else "")
                Spacer(Modifier.weight(1f))
                Column(
                    Modifier.padding(16.dp).fillMaxWidth().clip(Shapes.overlay).background(Ui.background).border(1.dp, Ui.border, Shapes.overlay).padding(20.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Box(Modifier.size(10.dp).clip(CircleShape).background(Ui.danger))
                    Spacer(Modifier.height(10.dp))
                    Text(if (ask is Ask.Answer) "Answer ${who.label}" else "Call ${title.ifBlank { who.label }}", style = Type.title, textAlign = TextAlign.Center)
                    Spacer(Modifier.height(6.dp))
                    Text("Silicon Ring records and transcribes every call. Everyone on it can play it back and read the transcript.", style = Type.body.copy(color = Ui.secondary), textAlign = TextAlign.Center)
                    Spacer(Modifier.height(18.dp))
                    Button(if (ask is Ask.Answer) "Agree and answer" else "Agree and call", {
                        Beetle.prefs.recordingConsent = true
                        notice = null
                        proceed(ask)
                    }, Modifier.fillMaxWidth(), look = Look.Accent, big = true)
                    Spacer(Modifier.height(6.dp))
                    Button("Not now", {
                        notice = null
                        if (ask is Ask.Place) finish()
                    }, Modifier.fillMaxWidth(), look = Look.Ghost)
                }
            }
        }
    }

    @Composable
    private fun Incoming(r: Ringing) {
        val others = r.others.map { o -> if (o.id.startsWith("c:")) o.label.split(Regex("\\s+")).first() else o.label }
        val words = when {
            !r.group -> if (r.from.isSilicon) "Silicon calling…" else "Calling…"
            others.isNotEmpty() -> "Group call with ${Calls.namesOf(others)}"
            else -> "Group call"
        }
        Backdrop(r.from, false) {
            Column(Modifier.fillMaxSize()) {
                Heading(r.from, r.from.label, false, words)
                Spacer(Modifier.weight(1f))
                Row(Modifier.fillMaxWidth().padding(bottom = 56.dp), horizontalArrangement = Arrangement.SpaceEvenly) {
                    Round(PhFill.PhoneDisconnect, "Decline", Ui.danger, Color.White, size = 72.dp) {
                        Beetle.calls.decline(r.ringid, r.invitation)
                        incoming = null
                    }
                    Round(PhFill.Phone, "Answer", Ui.green.fill, Color.White, size = 72.dp) { proceed(Ask.Answer(r)) }
                }
                Recorded()
            }
        }
    }

    @Composable
    private fun OnCall(ui: CallUi, speaker: Boolean) {
        var tick by remember { mutableLongStateOf(System.currentTimeMillis()) }
        LaunchedEffect(ui.answeredAt, ui.over) { while (ui.answeredAt != null && !ui.over) { tick = System.currentTimeMillis(); delay(1_000) } }
        val clock = ui.answeredAt?.takeIf { ui.phase == Phase.On && ui.joined }?.let { When.duration(tick - it) }
        Backdrop(ui.who, ui.group) {
            Column(Modifier.fillMaxSize()) {
                Row(Modifier.fillMaxWidth().padding(8.dp)) {
                    if (!ui.over) Box(Modifier.size(44.dp).clip(CircleShape).clickable { finish() }, contentAlignment = Alignment.Center) {
                        PhIcon(Ph.CaretDown, size = 22.dp, tint = Ui.secondary)
                    }
                }
                Heading(ui.who, ui.title, ui.group, clock ?: ui.words) {
                    if (ui.people.isNotEmpty()) {
                        Spacer(Modifier.height(16.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                            ui.people.take(8).forEach { f ->
                                Box(Modifier.clip(Shapes.avatar).background(Ui.background).padding(2.dp)) {
                                    Box(Modifier.then(if (f.on) Modifier else Modifier.background(Color.White.copy(alpha = 0.5f)))) { Avatar(f.who, size = 32.dp) }
                                }
                            }
                        }
                    }
                    val line = ui.note ?: ui.heard
                    if (line != null) {
                        Spacer(Modifier.height(20.dp))
                        Text(
                            line, style = Type.small.copy(color = if (ui.note != null) Ui.warning else Ui.secondary), textAlign = TextAlign.Center, maxLines = 3, overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.widthIn(max = 320.dp).clip(Shapes.container).background(Ui.background.copy(alpha = 0.7f)).padding(horizontal = 12.dp, vertical = 8.dp),
                        )
                    }
                }
                Spacer(Modifier.weight(1f))
                if (ui.over) {
                    Row(Modifier.fillMaxWidth().padding(bottom = 56.dp), horizontalArrangement = Arrangement.Center) {
                        Round(Ph.X, "Close", Ui.background, Ui.ink) { Beetle.calls.end(); finish() }
                    }
                } else {
                    Row(Modifier.fillMaxWidth().padding(bottom = 48.dp), horizontalArrangement = Arrangement.SpaceEvenly, verticalAlignment = Alignment.Top) {
                        Round(if (ui.muted) Ph.MicrophoneSlash else Ph.Microphone, if (ui.muted) "Unmute" else "Mute", if (ui.muted) Ui.ink else Ui.background, if (ui.muted) Color.White else Ui.ink) {
                            Beetle.calls.setMuted(!ui.muted)
                        }
                        Round(PhFill.PhoneDisconnect, "Hang up", Ui.danger, Color.White, size = 72.dp) { Beetle.calls.end() }
                        Round(Ph.SpeakerHigh, "Speaker", if (speaker) Ui.ink else Ui.background, if (speaker) Color.White else Ui.ink) { Beetle.calls.setSpeaker(!speaker) }
                    }
                }
                Recorded()
            }
        }
    }

    @Composable
    private fun Recorded() {
        Row(Modifier.fillMaxWidth().padding(bottom = 18.dp), horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(6.dp).clip(CircleShape).background(Ui.danger))
            Spacer(Modifier.width(6.dp))
            Text("Recorded and transcribed by Silicon Ring", style = Type.tiny)
        }
    }

    @Composable
    private fun Round(icon: String, label: String, bg: Color, fg: Color, size: Dp = 60.dp, onClick: () -> Unit) {
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Box(
                Modifier.size(size).clip(CircleShape).background(bg).border(1.dp, if (bg == Ui.background) Ui.border else Color.Transparent, CircleShape).clickable(onClick = onClick),
                contentAlignment = Alignment.Center,
            ) { PhIcon(icon, size = size * 0.42f, tint = fg, fill = icon.isFill()) }
            Spacer(Modifier.height(8.dp))
            Text(label, style = Type.tiny.copy(color = Ui.secondary))
        }
    }

    private fun String.isFill() = this == PhFill.Phone || this == PhFill.PhoneDisconnect

    companion object {
        const val PLACE = "com.teamofsilicons.beetle.call.PLACE"
        const val INCOMING = "com.teamofsilicons.beetle.call.INCOMING"
        const val ANSWER = "com.teamofsilicons.beetle.call.ANSWER"

        fun place(context: Context, key: String, title: String, who: Who, group: Boolean): Intent =
            Intent(context, CallActivity::class.java).setAction(PLACE)
                .putExtra("key", key).putExtra("title", title).putExtra("group", group)
                .putExtra("who", BeetleJson.encodeToString(Who.serializer(), who))

        fun incoming(context: Context, r: Ringing): Intent =
            Intent(context, CallActivity::class.java).setAction(INCOMING).putExtra("ringing", BeetleJson.encodeToString(Ringing.serializer(), r))

        fun answer(context: Context, r: Ringing): Intent =
            Intent(context, CallActivity::class.java).setAction(ANSWER).putExtra("ringing", BeetleJson.encodeToString(Ringing.serializer(), r))

        fun show(context: Context): Intent = Intent(context, CallActivity::class.java)
    }
}
