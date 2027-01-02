package com.teamofsilicons.beetle.call

import android.Manifest
import android.app.PendingIntent
import android.app.PictureInPictureParams
import android.app.RemoteAction
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.drawable.Icon
import android.net.Uri
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.provider.Settings
import android.util.Rational
import android.view.WindowManager
import android.view.accessibility.AccessibilityManager
import android.widget.Toast
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.LocalIndication
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.indication
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.coerceAtLeast
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.min
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.R
import com.teamofsilicons.beetle.accounts.Seat
import com.teamofsilicons.beetle.accounts.Seat.Companion.forSeat
import com.teamofsilicons.beetle.data.BeetleJson
import com.teamofsilicons.beetle.data.GroupCall
import com.teamofsilicons.beetle.data.OnCall
import com.teamofsilicons.beetle.data.Ringing
import com.teamofsilicons.beetle.data.Who
import com.teamofsilicons.beetle.ui.Avatar
import com.teamofsilicons.beetle.ui.BeetleTheme
import com.teamofsilicons.beetle.ui.Button
import com.teamofsilicons.beetle.ui.Creature
import com.teamofsilicons.beetle.ui.IconButton
import com.teamofsilicons.beetle.ui.Look
import com.teamofsilicons.beetle.ui.PeoplePicker
import com.teamofsilicons.beetle.ui.Ph
import com.teamofsilicons.beetle.ui.PhFill
import com.teamofsilicons.beetle.ui.PhIcon
import com.teamofsilicons.beetle.ui.Shapes
import com.teamofsilicons.beetle.ui.Sheet
import com.teamofsilicons.beetle.ui.SheetItem
import com.teamofsilicons.beetle.ui.Type
import com.teamofsilicons.beetle.ui.Ui
import com.teamofsilicons.beetle.ui.When
import com.teamofsilicons.beetle.ui.toneOf
import kotlinx.coroutines.delay

/**
 * The call screen: a call being placed or on, or one ringing here. It also asks what a call needs
 * first, once: the call notice (CallNotice), then the microphone.
 */
class CallActivity : com.teamofsilicons.beetle.notify.FrontWindow() {
    override val escLeaves get() = true
    private sealed interface Ask {
        data class Place(val key: String, val title: String, val who: Who, val group: Boolean, val video: Boolean, val account: String) : Ask
        data class Answer(val r: Ringing, val video: Boolean) : Ask
        data class Move(val c: OnCall) : Ask
        data class Join(val c: GroupCall, val title: String, val who: Who, val video: Boolean) : Ask
    }

    /** The account it is for. */
    private fun Ask.seat(): Seat = when (this) {
        is Ask.Place -> Beetle.accounts.of(account)
        is Ask.Answer -> Beetle.accounts.of(r.account)
        is Ask.Move -> Beetle.accounts.of(c.account)
        is Ask.Join -> Beetle.accounts.of(c.account)
    } ?: Beetle.accounts.now.value

    // The call's own account is on screen with it, for who can be added and how they look. A call that only rings changes nothing yet.
    override val whose: Seat? get() = if (Beetle.calls.now.value != null) Beetle.calls.seat.takeIf { it.signedIn } else null

    private var notice by mutableStateOf<Ask?>(null)
    private var waiting: Ask? = null
    private var incoming by mutableStateOf<Ringing?>(null)
    private var proximity: PowerManager.WakeLock? = null
    /** Shown as Android's small picture over other apps. */
    private var small by mutableStateOf(false)
    /** There is something to see: leaving the call keeps it on the screen, small. */
    private var pictured = false

    /** The camera, at the first press of its button. Refused, the call goes on with sound. */
    private val film = registerForActivityResult(ActivityResultContracts.RequestPermission()) { ok -> Beetle.calls.camera.answered(ok) }

    /** Android asks which screen, or which app, every time; its yes is good for once. */
    private val cast = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { got -> got.data?.takeIf { got.resultCode == RESULT_OK }?.let { Beetle.calls.camera.share(it) } }

    private val mic = registerForActivityResult(ActivityResultContracts.RequestPermission()) { ok ->
        val ask = waiting ?: return@registerForActivityResult
        waiting = null
        if (ok) go(ask) else {
            Toast.makeText(this, "Beetle needs the microphone for calls. Allow it in Settings, then try again.", Toast.LENGTH_LONG).show()
            if (ask !is Ask.Answer) finish()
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
        // Made anew (another theme or text size, or opened from Android's recent apps): what it was started for was done then.
        if (savedInstanceState == null && (intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) == 0) handle(intent)
        else ringingOf(intent)?.let { r -> if (Beetle.calls.ringing.value.any { it.ringid == r.ringid }) incoming = r }
        setContent { BeetleTheme { Screen() } }
    }

    override fun onUserInteraction() {
        super.onUserInteraction()
        Beetle.here.touch()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handle(intent)
    }

    override fun onStart() {
        super.onStart()
        Beetle.calls.camera.front(true)
        if (Beetle.calls.busy) CallService.start(this)
    }

    // Out of sight, the camera rests: what isn't seen here isn't sent either. The small picture is still in sight.
    override fun onStop() {
        super.onStop()
        Beetle.calls.camera.front(false)
        // Left while it rings (not when the screen went dark): it goes on as a notification.
        if (incoming != null && !isChangingConfigurations && getSystemService(PowerManager::class.java).isInteractive) Beetle.calls.leftRinging()
    }

    override fun onDestroy() {
        ear(false)
        super.onDestroy()
    }

    override fun onPictureInPictureModeChanged(isInPictureInPictureMode: Boolean, newConfig: Configuration) {
        super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig)
        small = isInPictureInPictureMode
    }

    // From Android 12 it goes small by itself (setAutoEnterEnabled).
    override fun onUserLeaveHint() {
        super.onUserLeaveHint()
        if (pictured && Build.VERSION.SDK_INT < 31) shrink()
    }

    private val shrinks: Boolean by lazy { packageManager.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE) }

    private fun shrink(): Boolean = shrinks && runCatching { enterPictureInPictureMode(smallAs(Beetle.calls.now.value?.muted == true)) }.getOrDefault(false)

    private fun smallAs(muted: Boolean): PictureInPictureParams {
        fun button(icon: Int, words: String, action: String) = RemoteAction(
            Icon.createWithResource(this, icon), words, words,
            PendingIntent.getBroadcast(this, action.hashCode(), CallActionReceiver.intent(this, action), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT),
        )
        return PictureInPictureParams.Builder()
            .setAspectRatio(if (resources.configuration.orientation == Configuration.ORIENTATION_LANDSCAPE) Rational(16, 9) else Rational(3, 4))
            .setActions(listOf(button(if (muted) R.drawable.ic_mic_off else R.drawable.ic_mic, if (muted) "Unmute" else "Mute", CallActionReceiver.MUTE), button(R.drawable.ic_hang_up, "Hang up", CallActionReceiver.HANG_UP)))
            .apply { if (Build.VERSION.SDK_INT >= 31) { setAutoEnterEnabled(pictured); setSeamlessResizeEnabled(false) } }
            .build()
    }

    /** Back to the rest of Beetle, or wherever they came from: with a picture to see, the call stays in a corner of the screen. */
    private fun leave() { if (!pictured || !shrink()) finish() }

    private fun handle(intent: Intent?) { (Seat.of(intent) ?: Beetle.accounts.now.value).inside { take(intent) } }

    private fun take(intent: Intent?) {
        when (intent?.action) {
            PLACE -> {
                if (Beetle.calls.busy) return
                val who = intent.getStringExtra("who")?.let { runCatching { BeetleJson.decodeFromString(Who.serializer(), it) }.getOrNull() } ?: Who()
                val key = intent.getStringExtra("key") ?: return finish()
                val title = intent.getStringExtra("title").orEmpty()
                val video = intent.getBooleanExtra("video", false)
                // One goes on in this group already: they come onto that one, and nobody is rung again.
                proceed(Beetle.calls.going(key)?.let { Ask.Join(it, title, who, video) } ?: Ask.Place(key, title, who, intent.getBooleanExtra("group", false), video, Beetle.seat.id))
            }
            MOVE -> {
                val c = intent.getStringExtra("call")?.let { runCatching { BeetleJson.decodeFromString(OnCall.serializer(), it) }.getOrNull() } ?: return finish()
                Beetle.calls.taking(c.ringid)
                if (Beetle.calls.busy && Beetle.calls.now.value?.ringid == c.ringid) return
                proceed(Ask.Move(c.copy(with = seatOf(c.account).repo.known(c.with))))
            }
            INCOMING -> ringingOf(intent)?.let { r -> Beetle.calls.remember(r); incoming = r }
            ANSWER -> ringingOf(intent)?.let { r -> Beetle.calls.remember(r); incoming = r; proceed(Ask.Answer(r, intent.getBooleanExtra("video", false))) }
        }
    }

    private fun ringingOf(intent: Intent): Ringing? = intent.getStringExtra("ringing")?.let { runCatching { BeetleJson.decodeFromString(Ringing.serializer(), it) }.getOrNull() }
        ?.let { r -> r.copy(from = seatOf(r.account).repo.known(r.from)) }      // the caller's face as the list of chats draws it

    /** Another call that still rings here, once [ringid] doesn't. */
    private fun next(ringid: String): Ringing? = Beetle.calls.ringing.value.lastOrNull { it.ringid != ringid && seatOf(it.account).inside { Beetle.calls.ringsHere } }
        ?.let { r -> r.copy(from = seatOf(r.account).repo.known(r.from)) }

    private fun seatOf(account: String): Seat = Beetle.accounts.of(account) ?: Beetle.accounts.now.value

    /** The call notice, until they agreed to today's; then the microphone; then the call. */
    private fun proceed(ask: Ask) {
        if (!Beetle.calls.noticeOf(ask.seat()).agreed) { notice = ask; return }
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            waiting = ask
            mic.launch(Manifest.permission.RECORD_AUDIO)
            return
        }
        go(ask)
    }

    private fun go(ask: Ask) {
        when (ask) {
            is Ask.Place -> ask.seat().inside { Beetle.calls.place(ask.key, ask.title, ask.who, ask.group, ask.video) }
            is Ask.Move -> Beetle.calls.move(ask.c)
            is Ask.Join -> Beetle.calls.join(ask.c, ask.title, ask.who, ask.video)
            is Ask.Answer -> {
                incoming = null
                // Answered, its account is the one on screen from here on.
                Beetle.front.show(ask.seat())
                Beetle.calls.answer(ask.r, ask.video)
            }
        }
        follow()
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
        // As it rings now: it may have become a video call since.
        val ring = incoming?.let { r -> ringing.firstOrNull { it.ringid == r.ringid }?.let { n -> r.copy(video = n.video, group = n.group, others = n.others) } ?: r }
        val ask = notice
        val sight by Beetle.calls.camera.sight.collectAsState()
        val on = now?.over == false && ask == null
        val picture = on && now?.joined == true && sight.any
        var heard by remember { mutableStateOf<String?>(null) }
        LaunchedEffect(sight.people) { sight.people.firstOrNull { it.speaking }?.let { heard = it.key } }
        LaunchedEffect(sight.asks) { if (sight.asks) { Beetle.calls.camera.asked(); film.launch(Manifest.permission.CAMERA) } }
        LaunchedEffect(picture, now?.muted) {
            pictured = picture
            if (shrinks) runCatching { setPictureInPictureParams(smallAs(now?.muted == true)) }
        }
        // Dark behind a picture, so the phone's own clock and battery are drawn light.
        val dark = small || (picture && sight.staged)
        LaunchedEffect(dark) { WindowCompat.getInsetsController(window, window.decorView).run { isAppearanceLightStatusBars = !dark; isAppearanceLightNavigationBars = !dark } }
        LaunchedEffect(small, now?.over) { if (small && now?.over != false) { delay(1_200); finish() } }
        // A call that stopped ringing before it was answered here goes away.
        LaunchedEffect(ringing, ring) {
            if (ring != null && ringing.none { it.ringid == ring.ringid }) { delay(400); if (incoming?.ringid == ring.ringid && Beetle.calls.ringing.value.none { it.ringid == ring.ringid }) incoming = next(ring.ringid) }
        }
        val nothing = now == null && ring == null && ask == null
        LaunchedEffect(nothing) { if (nothing) { delay(350); if (Beetle.calls.now.value == null && incoming == null && notice == null) finish() } }
        LaunchedEffect(now?.phase, speaker, sight.any, sight.sharing) { ear(now != null && now?.over == false && now?.phase != Phase.Starting && !speaker && !sight.any && !sight.sharing) }

        val shown: CallUi? = now
        when {
            small && shown != null -> { SmallStage(shown, sight, heard); return }
            ask != null -> Notice(ask)
            ring != null && (shown == null || shown.over) -> Incoming(ring)
            shown != null -> OnCall(shown, speaker, sight)
            else -> Box(Modifier.fillMaxSize().background(Ui.canvas))
        }
        OfferPrompt()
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
            if (!group && com.teamofsilicons.beetle.trust.aiOf(who)) com.teamofsilicons.beetle.trust.AiMark(Modifier.padding(top = 6.dp))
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
            is Ask.Move -> Triple(ask.c.with, ask.c.with.label, ask.c.group)
            is Ask.Join -> Triple(ask.who, ask.title, true)
        }
        Backdrop(who, group) {
            // On a small phone the words come before the buttons, however far down those are.
            BoxWithConstraints(Modifier.fillMaxSize()) { Column(Modifier.verticalScroll(rememberScrollState()).fillMaxWidth().heightIn(min = maxHeight), verticalArrangement = Arrangement.SpaceBetween) {
                Heading(who, title, group, when (ask) { is Ask.Answer -> if (ask.r.video == true) "Video call" else "Calling…"; is Ask.Join -> ask.c.words; else -> "" })
                Column(
                    Modifier.padding(16.dp).fillMaxWidth().clip(Shapes.overlay).background(Ui.background).border(1.dp, Ui.border, Shapes.overlay).padding(20.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Box(Modifier.size(10.dp).clip(CircleShape).background(Ui.danger))
                    Spacer(Modifier.height(10.dp))
                    Text(
                        when (ask) { is Ask.Answer -> "Answer ${who.label}"; is Ask.Move -> "Move the call here"; is Ask.Join -> "Join the call"; is Ask.Place -> "Call ${title.ifBlank { who.label }}" },
                        style = Type.title, textAlign = TextAlign.Center,
                    )
                    Spacer(Modifier.height(6.dp))
                    if (Beetle.calls.noticeOf(ask.seat()).before) {
                        Text(CallNotice.CHANGED, style = Type.body, textAlign = TextAlign.Center)
                        Spacer(Modifier.height(10.dp))
                    }
                    Text(CallNotice.RECORDED, style = Type.body.copy(color = Ui.secondary), textAlign = TextAlign.Center)
                    Spacer(Modifier.height(10.dp))
                    Text(CallNotice.HEARD, style = Type.body.copy(color = Ui.secondary), textAlign = TextAlign.Center)
                    Spacer(Modifier.height(18.dp))
                    Button(when (ask) { is Ask.Answer -> "Agree and answer"; is Ask.Move -> "Agree and move"; is Ask.Join -> "Agree and join"; is Ask.Place -> "Agree and call" }, {
                        Beetle.calls.noticeOf(ask.seat()).agree()
                        notice = null
                        proceed(ask)
                    }, Modifier.fillMaxWidth(), look = Look.Accent, big = true)
                    Spacer(Modifier.height(6.dp))
                    Button("Not now", {
                        notice = null
                        if (ask !is Ask.Answer) finish()
                    }, Modifier.fillMaxWidth(), look = Look.Ghost)
                }
            } }
        }
    }

    @Composable
    private fun Incoming(r: Ringing) {
        val others = r.others.map { o -> if (o.id.startsWith("c:")) o.label.split(Regex("\\s+")).first() else o.label }
        val video = r.video == true
        val words = when {
            !r.group -> if (video) "Video call" else if (r.from.isSilicon) "Silicon calling…" else "Calling…"
            others.isNotEmpty() -> "Group ${if (video) "video " else ""}call with ${Calls.namesOf(others)}"
            else -> if (video) "Group video call" else "Group call"
        }
        Backdrop(r.from, false) {
            Column(Modifier.fillMaxSize()) {
                Heading(r.from, listOfNotNull(r.from.label, seatOf(r.account).label).joinToString(" · "), false, words)
                Spacer(Modifier.weight(1f))
                // A video call is taken with their own camera on, or with sound only: the camera stays off then.
                Row(Modifier.fillMaxWidth().padding(bottom = 56.dp), horizontalArrangement = Arrangement.SpaceEvenly) {
                    Round(PhFill.PhoneDisconnect, "Decline", Ui.danger, Color.White, size = 72.dp) {
                        Beetle.calls.decline(r.ringid, r.invitation)
                        incoming = next(r.ringid)
                    }
                    Round(PhFill.Phone, if (video) "Sound only" else "Answer", if (video) Ui.background else Ui.green.fill, if (video) Ui.ink else Color.White, size = 72.dp) { proceed(Ask.Answer(r, video = false)) }
                    if (video) Round(Ph.VideoCamera, "With video", Ui.green.fill, Color.White, size = 72.dp) { proceed(Ask.Answer(r, video = true)) }
                }
                Recorded()
            }
        }
    }

    @Composable
    private fun OnCall(ui: CallUi, speaker: Boolean, sight: Sight) {
        var tick by remember { mutableLongStateOf(System.currentTimeMillis()) }
        LaunchedEffect(ui.answeredAt, ui.over) { while (ui.answeredAt != null && !ui.over) { tick = System.currentTimeMillis(); delay(1_000) } }
        val clock = ui.answeredAt?.takeIf { ui.phase == Phase.On && ui.joined }?.let { When.duration(tick - it) }
        val places by Beetle.calls.places.collectAsState()
        val sent by Beetle.calls.sent.collectAsState()
        var sending by remember { mutableStateOf(false) }
        val features by Beetle.repo.features.collectAsState()
        var adding by remember { mutableStateOf(false) }
        var listing by remember { mutableStateOf(false) }
        val adds = canAdd(ui, features)
        val acts = CallActs(onSend = { sending = true }, onAdd = if (adds) ({ adding = true }) else null, onPeople = if (ui.people.isNotEmpty() && !ui.over) ({ listing = true }) else null)
        val words = if (ui.held && !ui.over) "On hold" else clock ?: ui.words
        if (sight.staged && ui.joined && !ui.over) Pictured(ui, words, speaker, sight, sent, places.any, acts)
        else Sounded(ui, words, speaker, sight, sent, places.any, acts)
        if (sending && !ui.over && ui.joined) SendSheet(places) { sending = false }
        LaunchedEffect(adds) { if (!adds) adding = false }
        LaunchedEffect(ui.people.isEmpty(), ui.over) { if (ui.people.isEmpty() || ui.over) listing = false }
        if (listing) PeopleSheet(ui.people, onRemove = if (features.removeFromCall && stands(ui)) Beetle.calls::remove else null, onAdd = acts.onAdd?.let { add -> { listing = false; add() } }) { listing = false }
        if (adding && adds) AddSheet(ui.there) { adding = false }
    }

    /** What the call's screen opens. Nothing where there is nothing to open. */
    private class CallActs(val onSend: () -> Unit, val onAdd: (() -> Unit)?, val onPeople: (() -> Unit)?)

    /** Somebody's camera is on: they fill the screen, and what lies over them goes away after a while. */
    @Composable
    private fun Pictured(ui: CallUi, words: String, speaker: Boolean, sight: Sight, sent: Calls.Sent?, sends: Boolean, acts: CallActs) {
        val reads = remember { getSystemService(AccessibilityManager::class.java)?.isTouchExplorationEnabled == true }
        var bare by remember { mutableStateOf(false) }
        var touched by remember { mutableIntStateOf(0) }
        LaunchedEffect(touched, bare, reads) { if (!bare && !reads) { delay(4_000); bare = true } }
        val bars = WindowInsets.safeDrawing.asPaddingValues()
        val top by animateDpAsState(bars.calculateTopPadding() + if (bare) 0.dp else 52.dp, label = "top")
        // Their own picture stays above what is said at the foot (the call on its way elsewhere, with "Take back").
        var notes by remember { mutableIntStateOf(0) }
        val raised = (with(LocalDensity.current) { notes.toDp() } - 12.dp).coerceAtLeast(0.dp)
        val foot by animateDpAsState(bars.calculateBottomPadding() + (if (!bare) 172.dp else if (sight.watched != null) 52.dp else 36.dp), label = "foot")
        val bottom by animateDpAsState(raised, label = "raised")
        BoxWithConstraints(Modifier.fillMaxSize().background(Night)) {
            // One fills the screen, under all that lies over it; several keep clear of it.
            val several = sight.people.size > 1
            Stage(
                sight.people,
                Modifier.fillMaxSize().then(if (several) Modifier.windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Horizontal)).padding(top = top, bottom = foot) else Modifier)
                    .clickable(remember { MutableInteractionSource() }, indication = null, onClickLabel = if (bare) "Show the buttons" else "Hide the buttons") { bare = !bare; touched++ },
            )
            if (!small) sight.own?.let { OwnPicture(it, top, foot + bottom, flips = !bare) }
            AnimatedVisibility(!bare, Modifier.align(Alignment.TopCenter), enter = fadeIn(), exit = fadeOut()) {
                Row(
                    Modifier.fillMaxWidth().background(Brush.verticalGradient(listOf(Shade, Color.Transparent))).statusBarsPadding().padding(8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    IconButton(Ph.CaretDown, { leave() }, tint = Color.White, size = 44.dp, label = "Make the call small")
                    Column(
                        Modifier.weight(1f).then(acts.onPeople?.let { Modifier.clip(Shapes.control).clickable(role = Role.Button, onClickLabel = "Who is on the call") { touched++; it() } } ?: Modifier).padding(horizontal = 6.dp, vertical = 4.dp),
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(ui.title.ifBlank { ui.who.label }, style = Type.label.copy(color = Color.White), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                            if (!ui.group && com.teamofsilicons.beetle.trust.aiOf(ui.who)) com.teamofsilicons.beetle.trust.AiMark(Modifier.padding(start = 6.dp), onDark = true)
                        }
                        Text(words, style = Type.tiny.copy(color = Color.White.copy(alpha = 0.8f)))
                    }
                    if (sends && sent == null) IconButton(Ph.PhoneTransfer, acts.onSend, tint = Color.White, size = 44.dp, label = "Send to…")
                }
            }
            Column(Modifier.align(Alignment.BottomCenter).fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
                Notes(ui.note, stillRung(ui), sight, sent, Modifier.onSizeChanged { notes = it.height }.padding(horizontal = 16.dp).padding(bottom = if (bare) 12.dp else 4.dp), onDark = true)
                // That it is recorded, and whether silicons see, stays to be read, whatever else is put away.
                if (bare) Column(
                    Modifier.padding(bottom = bars.calculateBottomPadding() + 6.dp).clip(if (sight.watched != null) Shapes.container else Shapes.avatar).background(Shade).padding(horizontal = 10.dp, vertical = 4.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    val ink = Type.tiny.copy(color = Color.White.copy(alpha = 0.9f))
                    sight.watched?.let { Text(it, style = ink, textAlign = TextAlign.Center) }
                    Row(verticalAlignment = Alignment.CenterVertically) { RecordedDot(); Text("Recorded and transcribed", style = ink) }
                }
                AnimatedVisibility(!bare, enter = fadeIn(), exit = fadeOut()) {
                    Column(Modifier.fillMaxWidth().background(Brush.verticalGradient(listOf(Color.Transparent, Shade))).navigationBarsPadding().padding(top = 20.dp)) {
                        Buttons(ui, speaker, sight, acts.onAdd, onDark = true) { touched++ }
                        Recorded(sight, onDark = true)
                    }
                }
            }
        }
    }

    /** What wants to be known for a moment, one under the other: the call on its way to another device, the camera's trouble. */
    @Composable
    private fun Notes(line: String?, rung: String?, sight: Sight, sent: Calls.Sent?, modifier: Modifier = Modifier, onDark: Boolean = false) {
        val ground = if (onDark) Shade else Ui.background.copy(alpha = 0.7f)
        val ink = if (onDark) Color.White else Ui.secondary
        Column(modifier, horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
            if (line != null) Text(
                line, style = Type.small.copy(color = if (onDark) ink else Ui.warning), textAlign = TextAlign.Center, maxLines = 3, overflow = TextOverflow.Ellipsis,
                modifier = Modifier.widthIn(max = 320.dp).clip(Shapes.container).background(ground).padding(horizontal = 12.dp, vertical = 8.dp),
            )
            if (rung != null) Pill(rung, null, ground, ink) {}
            sight.shown?.let { Pill(it, "Stop", ground, ink) { Beetle.calls.camera.unshare() } }
            if (sent != null) Pill("Waiting for ${sent.to}…", "Take back", ground, ink) { Beetle.calls.takeBack() }
            sight.trouble?.let { t ->
                Pill(t.words, if (t == Trouble.Denied) "Settings" else null, ground, ink) {
                    runCatching { startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", packageName, null))) }
                }
            }
        }
    }

    @Composable
    private fun Pill(words: String, action: String?, ground: Color, ink: Color, onAction: () -> Unit) {
        Row(
            Modifier.widthIn(max = 360.dp).clip(Shapes.container).background(ground).padding(start = 14.dp, end = if (action != null) 4.dp else 14.dp).heightIn(min = 44.dp).semantics { liveRegion = LiveRegionMode.Polite },
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(words, style = Type.small.copy(color = ink), modifier = Modifier.weight(1f, fill = false).padding(vertical = 8.dp))
            if (action != null) Text(
                action, style = Type.label.copy(color = if (ink == Color.White) Color.White else Ui.ink),
                modifier = Modifier.clip(Shapes.control).clickable(role = Role.Button, onClick = onAction).padding(horizontal = 12.dp, vertical = 12.dp),
            )
        }
    }

    /** Which of their devices the call goes to. It stays here until that one takes it. */
    @Composable
    private fun SendSheet(places: Places, onDismiss: () -> Unit) {
        LaunchedEffect(Unit) { Beetle.calls.lookForPlaces() }
        Sheet(onDismiss, "Send this call to") {
            places.to.forEach { d -> SheetItem(iconOf(d.platform), placeWords(d)) { onDismiss(); Beetle.calls.send(d) } }
            if (places.ringHere) SheetItem(Ph.ArrowSquareOut, "Open in Silicon Ring") { onDismiss(); Beetle.calls.openInRing(this@CallActivity) }
            if (!places.any) Text("None of your other devices can be reached now.", style = Type.body.copy(color = Ui.secondary), modifier = Modifier.padding(20.dp))
        }
    }

    private fun iconOf(platform: String?): String = when (platform) {
        "ios", "android" -> Ph.DeviceMobile
        "ipados" -> Ph.DeviceTablet
        "macos" -> Ph.Laptop
        "windows", "linux" -> Ph.Desktop
        "web" -> Ph.Globe
        else -> Ph.Devices
    }

    /** Mute, the camera or the screen, hang up, the speaker, and somebody more. */
    @Composable
    private fun Buttons(ui: CallUi, speaker: Boolean, sight: Sight, onAdd: (() -> Unit)?, onDark: Boolean = false, onAny: () -> Unit = {}) {
        val off = if (onDark) Color.White.copy(alpha = 0.22f) else Ui.background
        val offInk = if (onDark) Color.White else Ui.ink
        val on = if (onDark) Color.White else Ui.ink
        val onInk = if (onDark) Ui.ink else Color.White
        val word = if (onDark) Color.White.copy(alpha = 0.9f) else Ui.secondary
        // Four fit a phone's width at their full size; more are a little smaller.
        val count = 3 + listOf(sight.can, sight.shares, onAdd != null).count { it }
        BoxWithConstraints(Modifier.fillMaxWidth().padding(bottom = if (onDark) 14.dp else 48.dp), contentAlignment = Alignment.Center) {
            val size = if (count <= 4) 60.dp else min(54.dp, maxWidth / count - 8.dp)
            Row(Modifier.widthIn(max = 480.dp).fillMaxWidth(), horizontalArrangement = Arrangement.SpaceEvenly, verticalAlignment = Alignment.Top) {
                if (ui.held) Round(Ph.Play, "Resume", off, offInk, size, word = word) { onAny(); Beetle.calls.resume() }
                else Round(if (ui.muted) Ph.MicrophoneSlash else Ph.Microphone, if (ui.muted) "Unmute" else "Mute", if (ui.muted) on else off, if (ui.muted) onInk else offInk, size, word = word) {
                    onAny()
                    Beetle.calls.setMuted(!ui.muted)
                }
                if (sight.can) Round(if (sight.wanted) Ph.VideoCamera else Ph.VideoCameraSlash, "Camera", if (sight.wanted) on else off, if (sight.wanted) onInk else offInk, size, word = word, says = if (sight.wanted) "Turn the camera off" else "Turn the camera on") {
                    onAny()
                    Beetle.calls.camera.want(!sight.wanted)
                }
                // In the camera's place: there is one picture of each person.
                if (sight.shares) Round(if (sight.sharing) Ph.XSquare else Ph.Screencast, if (sight.sharing) "Stop" else "Share", if (sight.sharing) on else off, if (sight.sharing) onInk else offInk, size, word = word, says = if (sight.sharing) "Stop sharing" else "Share screen") {
                    onAny()
                    if (sight.sharing) Beetle.calls.camera.unshare() else askForScreen()
                }
                Round(PhFill.PhoneDisconnect, "Hang up", Ui.danger, Color.White, size = if (onDark || count > 4) size else 72.dp, word = word) { Beetle.calls.end() }
                Round(Ph.SpeakerHigh, "Speaker", if (speaker) on else off, if (speaker) onInk else offInk, size, word = word) { onAny(); Beetle.calls.setSpeaker(!speaker) }
                if (onAdd != null) Round(Ph.UserPlus, "Add", off, offInk, size, word = word, says = "Add people") { onAny(); onAdd() }
            }
        }
    }

    private fun askForScreen() {
        runCatching { cast.launch(getSystemService(MediaProjectionManager::class.java).createScreenCaptureIntent()) }
            .onFailure { Toast.makeText(this, Trouble.NotShared.words, Toast.LENGTH_SHORT).show() }
    }

    /** Everybody else on a call of several, and who of them the carbon may take off it. */
    @Composable
    private fun PeopleSheet(people: List<Face>, onRemove: ((Face) -> Unit)?, onAdd: (() -> Unit)?, onDismiss: () -> Unit) {
        Sheet(onDismiss, "On the call", own = true) {
            Column(Modifier.weight(1f, fill = false).verticalScroll(rememberScrollState())) {
                people.forEach { f ->
                    Row(Modifier.fillMaxWidth().heightIn(min = 60.dp).padding(start = 20.dp, end = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                        Avatar(f.who, size = 40.dp, modifier = Modifier.alpha(if (f.on) 1f else 0.45f))
                        Column(Modifier.weight(1f).padding(horizontal = 12.dp)) {
                            Text(f.who.label, style = Type.label, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            if (!f.on) Text("Ringing…", style = Type.small)
                        }
                        if (onRemove != null && f.may) Button(
                            if (f.on) "Remove" else "Stop ringing", { onRemove(f) }, look = Look.Secondary,
                            modifier = Modifier.semantics { contentDescription = if (f.on) "Remove ${f.who.label} from the call" else "Stop ringing ${f.who.label}" },
                        )
                    }
                }
            }
            if (onAdd != null) SheetItem(Ph.UserPlus, "Add people", onClick = onAdd)
        }
    }

    /** Silicons and people to ring into the call. Nobody who is on it, or rung already. */
    @Composable
    private fun AddSheet(there: Set<String>, onDismiss: () -> Unit) {
        val picked = remember { mutableStateListOf<Who>() }
        // Somebody else on the call may have added them meanwhile.
        LaunchedEffect(there) { picked.removeAll { it.id in there } }
        Sheet(onDismiss, own = true) {
            Row(Modifier.fillMaxWidth().padding(start = 20.dp, end = 14.dp, bottom = 2.dp), verticalAlignment = Alignment.CenterVertically) {
                Text("Add people", style = Type.title, modifier = Modifier.weight(1f))
                Button("Add", { onDismiss(); Beetle.calls.add(picked.toList()) }, look = Look.Accent, enabled = picked.isNotEmpty())
            }
            PeoplePicker(picked, Modifier.fillMaxWidth().fillMaxHeight(0.86f), without = there, most = MOST_ADDED)
        }
    }

    @Composable
    private fun Sounded(ui: CallUi, words: String, speaker: Boolean, sight: Sight, sent: Calls.Sent?, sends: Boolean, acts: CallActs) {
        Backdrop(ui.who, ui.group) {
            Column(Modifier.fillMaxSize()) {
                Row(Modifier.fillMaxWidth().padding(8.dp)) {
                    if (!ui.over) IconButton(Ph.CaretDown, { leave() }, tint = Ui.secondary, size = 44.dp, label = "Back, the call goes on")
                    Spacer(Modifier.weight(1f))
                    if (!ui.over && ui.joined && sends && sent == null) IconButton(Ph.PhoneTransfer, acts.onSend, tint = Ui.secondary, size = 44.dp, label = "Send to…")
                }
                Heading(ui.who, ui.title, ui.group, words) {
                    if (ui.people.isNotEmpty()) {
                        Spacer(Modifier.height(16.dp))
                        // Bright once on it, pale while still rung. Pressed, they say who they are.
                        val shown = if (ui.people.size > 8) 7 else 8
                        Row(
                            Modifier.clip(Shapes.container).then(acts.onPeople?.let { Modifier.clickable(role = Role.Button, onClickLabel = "Who is on the call", onClick = it) } ?: Modifier).padding(4.dp),
                            horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically,
                        ) {
                            ui.people.take(shown).forEach { f ->
                                Box(Modifier.clip(Shapes.avatar).background(Ui.background).padding(2.dp)) { Avatar(f.who, size = 32.dp, modifier = Modifier.alpha(if (f.on) 1f else 0.45f)) }
                            }
                            if (ui.people.size > shown) Text("+${ui.people.size - shown}", style = Type.tiny, modifier = Modifier.padding(horizontal = 4.dp))
                        }
                    }
                    Spacer(Modifier.height(20.dp))
                    Notes(ui.note, stillRung(ui), sight.takeIf { !ui.over } ?: Sight(), sent)
                }
                Spacer(Modifier.weight(1f))
                if (ui.over) {
                    Row(Modifier.fillMaxWidth().padding(bottom = 56.dp), horizontalArrangement = Arrangement.Center) {
                        Round(Ph.X, "Close", Ui.background, Ui.ink) { Beetle.calls.end(); finish() }
                    }
                } else Buttons(ui, speaker, sight, acts.onAdd)
                Recorded(sight.takeIf { !ui.over })
            }
            if (!ui.over && !small) sight.own?.let { own -> BoxWithConstraints(Modifier.fillMaxSize()) { OwnPicture(own, 48.dp, 190.dp, flips = true) } }
        }
    }

    @Composable
    private fun Recorded(sight: Sight? = null, onDark: Boolean = false) {
        val ink = if (onDark) Type.tiny.copy(color = Color.White.copy(alpha = 0.85f)) else Type.tiny
        Column(Modifier.fillMaxWidth().padding(bottom = if (onDark) 10.dp else 18.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            sight?.watched?.let { Text(it, style = ink, textAlign = TextAlign.Center, modifier = Modifier.padding(bottom = 4.dp)) }
            Row(verticalAlignment = Alignment.CenterVertically) {
                RecordedDot()
                Text(if (sight?.any == true) "Recorded and transcribed. Video is not recorded." else "Recorded and transcribed by Silicon Ring", style = ink)
            }
        }
    }

    @Composable
    private fun RecordedDot() {
        Box(Modifier.size(6.dp).clip(CircleShape).background(Ui.danger))
        Spacer(Modifier.width(6.dp))
    }

    @Composable
    private fun Round(icon: String, label: String, bg: Color, fg: Color, size: Dp = 60.dp, word: Color = Ui.secondary, says: String? = null, onClick: () -> Unit) {
        // The word under it is part of the button.
        val press = remember { MutableInteractionSource() }
        Column(Modifier.clickable(press, indication = null, role = Role.Button, onClick = onClick).then(if (says != null) Modifier.semantics { contentDescription = says } else Modifier), horizontalAlignment = Alignment.CenterHorizontally) {
            Box(
                Modifier.size(size).clip(CircleShape).background(bg).border(1.dp, if (bg == Ui.background) Ui.border else Color.Transparent, CircleShape).indication(press, LocalIndication.current),
                contentAlignment = Alignment.Center,
            ) { PhIcon(icon, size = size * 0.42f, tint = fg, fill = icon.isFill()) }
            Spacer(Modifier.height(8.dp))
            Text(label, style = Type.tiny.copy(color = word), maxLines = 1, softWrap = false, modifier = if (says != null) Modifier.clearAndSetSemantics {} else Modifier)
        }
    }

    private fun String.isFill() = this == PhFill.Phone || this == PhFill.PhoneDisconnect

    companion object {
        const val PLACE = "com.teamofsilicons.beetle.call.PLACE"
        const val INCOMING = "com.teamofsilicons.beetle.call.INCOMING"
        const val ANSWER = "com.teamofsilicons.beetle.call.ANSWER"
        const val MOVE = "com.teamofsilicons.beetle.call.MOVE"

        fun move(context: Context, c: OnCall): Intent =
            Intent(context, CallActivity::class.java).setAction(MOVE).putExtra("call", BeetleJson.encodeToString(OnCall.serializer(), c)).forCall(c.account)

        fun place(context: Context, key: String, title: String, who: Who, group: Boolean, video: Boolean = false): Intent =
            Intent(context, CallActivity::class.java).setAction(PLACE)
                .putExtra("key", key).putExtra("title", title).putExtra("group", group).putExtra("video", video)
                .putExtra("who", BeetleJson.encodeToString(Who.serializer(), who)).forSeat()

        fun incoming(context: Context, r: Ringing): Intent =
            Intent(context, CallActivity::class.java).setAction(INCOMING).putExtra("ringing", BeetleJson.encodeToString(Ringing.serializer(), r)).forCall(r.account)

        /** [video]: with their own camera on. */
        fun answer(context: Context, r: Ringing, video: Boolean = false): Intent =
            Intent(context, CallActivity::class.java).setAction(ANSWER).putExtra("ringing", BeetleJson.encodeToString(Ringing.serializer(), r)).putExtra("video", video).forCall(r.account)

        fun show(context: Context): Intent = Intent(context, CallActivity::class.java).forSeat(Beetle.calls.seat)

        private fun Intent.forCall(account: String): Intent = forSeat(Beetle.accounts.of(account) ?: Beetle.seat)
    }
}
