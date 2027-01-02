package com.teamofsilicons.beetle

import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.widget.Toast
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.activity.compose.PredictiveBackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.ExperimentalSharedTransitionApi
import androidx.compose.animation.SharedTransitionLayout
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.SeekableTransitionState
import androidx.compose.animation.core.rememberTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.scaleIn
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.rememberCoroutineScope
import android.os.SystemClock
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.compose.runtime.key
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.foundation.layout.widthIn
import com.teamofsilicons.beetle.accounts.GoneSheet
import com.teamofsilicons.beetle.accounts.Seat
import com.teamofsilicons.beetle.accounts.Seat.Companion.forSeat
import com.teamofsilicons.beetle.accounts.ShutPage
import com.teamofsilicons.beetle.accounts.SignOutSheet
import com.teamofsilicons.beetle.accounts.rememberAccounts
import com.teamofsilicons.beetle.accounts.rememberSigningOut
import com.teamofsilicons.beetle.conv.Shortcuts
import com.teamofsilicons.beetle.count.Count
import androidx.lifecycle.repeatOnLifecycle
import com.teamofsilicons.beetle.org.ChooseScreen
import com.teamofsilicons.beetle.org.InNote
import com.teamofsilicons.beetle.org.InvitedScreen
import com.teamofsilicons.beetle.org.JoinOrgScreen
import com.teamofsilicons.beetle.org.MakeOrgScreen
import com.teamofsilicons.beetle.org.Opens
import com.teamofsilicons.beetle.org.OrgWelcomeScreen
import com.teamofsilicons.beetle.org.Then
import com.teamofsilicons.beetle.org.YourOrgsScreen
import com.teamofsilicons.beetle.ui.Beside
import com.teamofsilicons.beetle.ui.LocalBeside
import com.teamofsilicons.beetle.ui.LocalGround
import com.teamofsilicons.beetle.ui.paper
import com.teamofsilicons.beetle.ui.LocalPage
import com.teamofsilicons.beetle.ui.LocalShared
import kotlin.coroutines.cancellation.CancellationException
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.teamofsilicons.beetle.conv.ShareIntake
import com.teamofsilicons.beetle.conv.ShareToScreen
import com.teamofsilicons.beetle.conv.Sharing
import com.teamofsilicons.beetle.conv.Shared
import kotlinx.coroutines.flow.first
import com.teamofsilicons.beetle.notify.SyncWorker
import com.teamofsilicons.beetle.data.long
import com.teamofsilicons.beetle.data.str
import kotlinx.serialization.json.JsonObject
import com.teamofsilicons.beetle.notify.FrontWindow
import com.teamofsilicons.beetle.phone.PermitAnswer
import com.teamofsilicons.beetle.ui.AccessPrompt
import com.teamofsilicons.beetle.ui.BeetleTheme
import com.teamofsilicons.beetle.ui.Button
import com.teamofsilicons.beetle.ui.ChatsScreen
import com.teamofsilicons.beetle.ui.Dots
import com.teamofsilicons.beetle.ui.Empty
import com.teamofsilicons.beetle.home.HomeLaneScreen
import com.teamofsilicons.beetle.home.HomeModelsScreen
import com.teamofsilicons.beetle.home.HomeTryScreen
import com.teamofsilicons.beetle.settings.SectionScreen
import com.teamofsilicons.beetle.settings.SettingsPart
import com.teamofsilicons.beetle.settings.SettingsScreen
import com.teamofsilicons.beetle.ui.InfoScreen
import com.teamofsilicons.beetle.ui.LocalPhoneSetup
import com.teamofsilicons.beetle.ui.Look
import com.teamofsilicons.beetle.ui.Nav
import com.teamofsilicons.beetle.ui.NewChatScreen
import com.teamofsilicons.beetle.ui.NewSiliconScreen
import com.teamofsilicons.beetle.ui.Ph
import com.teamofsilicons.beetle.ui.PhoneSetup
import com.teamofsilicons.beetle.ui.PhoneSetupHost
import com.teamofsilicons.beetle.ui.PhoneToolsScreen
import com.teamofsilicons.beetle.ui.Screen
import com.teamofsilicons.beetle.ui.SignInFlow
import com.teamofsilicons.beetle.ui.SignInScreen
import com.teamofsilicons.beetle.update.Release
import com.teamofsilicons.beetle.update.Updater
import com.teamofsilicons.beetle.update.releaseOf
import com.teamofsilicons.beetle.ui.Ui
import com.teamofsilicons.beetle.ui.chat.ChatScreen
import kotlinx.coroutines.launch
import kotlinx.coroutines.flow.collectLatest


/** Where the carbon is in one of their accounts: the pages that are open, and whether it was read since the app started. Another account on screen leaves it as it is. */
class Pages(val seat: Seat) {
    // "Send to…" left in any way (back, a notification's chat opened over it) with no chat picked: what waited there is turned down.
    val nav = Nav().apply { onGone = { if (it == Screen.ShareTo) Sharing.left() } }
    /** What its place among the kept pages is called. */
    val name = "${seat.slot}/${System.identityHashCode(seat)}"
    var loading by mutableStateOf(false)
        private set
    var failed by mutableStateOf<String?>(null)
        private set
    /** A chat to open once signed in (from a notification). */
    var openChat: String? = null
    /** A screen to open once signed in (from a widget). */
    var openScreen: Screen? = null
    /** Android's steps for the parts of the phone (permissions and the like), walked from this window. */
    val setup = PhoneSetup()
    private val known get() = seat.repo.me.value != null

    /** A yes ([answer]), tapped in the notification of what a silicon asked to use ([shown]): Beetle hears, then Android is asked for what is missing. */
    fun allow(request: String, answer: String, shown: List<String>? = null) = answering(request) { problem -> seat.phone.answerRequest(request, answer, shown, problem) }

    /** The same for one thing a silicon wants now. */
    fun permit(id: String, answer: PermitAnswer) = answering(id) { problem -> seat.phone.answerPermit(id, answer, problem) }

    private fun answering(id: String, send: suspend (problem: (String) -> Unit) -> List<String>?) {
        allowing = id
        seat.scope.launch {
            val caps = send { said -> Toast.makeText(Beetle.app, said, Toast.LENGTH_LONG).show() }
            allowing = null
            if (!caps.isNullOrEmpty()) setup.run(caps)
        }
    }

    /** What is being allowed from its notification: it is not asked again in the window meanwhile. */
    var allowing by mutableStateOf<String?>(null)
        private set

    /** Beetle answered once since the app started: what shows is no longer only what the phone kept. */
    private var fresh = false
    /** The sign-in it was read with: a new one reads it again. */
    private var with: String? = null

    fun load() {
        val sid = seat.store.current?.sid
        if (loading || (fresh && sid == with)) return
        loading = true
        failed = null
        // The phone kept who this is and their chats (data/Kept.kt): the app is open on them already, and what waited for that goes now.
        if (known) arrive()
        seat.scope.launch {
            val ok = seat.repo.load()
            loading = false
            if (!ok && !known) failed = seat.repo.rail.value.error ?: "Beetle didn’t answer."
            if (ok) {
                fresh = true
                with = sid
                if (Beetle.accounts.now.value === seat) seat.repo.startFeed()
                seat.phone.checkIn(force = true)
                com.teamofsilicons.beetle.data.Outbox.resume()
                arrive()
            }
        }
    }

    /** Signed in and the list is there: what waited for that (a chat from a notification, something shared, a widget's screen) opens. */
    private fun arrive() {
        openChat?.let { nav.openChat(it); openChat = null }
        openScreen?.let { openScreen = null; open(it) }
    }

    fun chat(key: String) { if (known) nav.openChat(key) else openChat = key }

    /** They just joined the organization this account is in: it says hello (org/JoinOrg.kt). */
    var joined by mutableStateOf(false)
        private set

    /** Signed in from a page that said what comes next. */
    fun then(what: String?) {
        if (what == Then.IN) joined = true
        Then.screen(what)?.let(::open)
    }

    /** A page asked for from outside; a section of Settings opens in Settings. */
    fun open(s: Screen) {
        if (!known) { openScreen = s; return }
        val part = SettingsPart.of(s)
        if (part != null) nav.settings(part) else if (nav.top != s) nav.go(s)
    }

    fun openShare(shared: Shared) {
        seat.scope.launch {
            seat.repo.me.first { it?.account != null }
            val key = shared.key
            val direct = key != null && seat.repo.rail.first { it.loaded }.items.any { it.key == key && !it.unfinished && !it.request }
            if (shared !in Sharing.waiting) return@launch
            if (direct) nav.openChat(key)
            else {
                Sharing.unaim(shared)
                nav.go(Screen.ShareTo)
            }
        }
    }
}

/** What the app's one window keeps across turning the phone: where the carbon is in each account, signing in, and a newer Beetle. */
class RootModel : ViewModel() {
    private val pages = HashMap<Seat, Pages>()
    /** The pages of [seat]. */
    fun of(seat: Seat): Pages {
        pages.keys.retainAll { it === seat || it in Beetle.accounts.all.value }
        return pages.getOrPut(seat) { seat.inside { Pages(seat) } }
    }
    val now: Pages get() = of(Beetle.accounts.now.value)

    init {
        // An account that leaves the screen keeps its pages, but no open chat: coming back to it shows its list, and reads nothing.
        viewModelScope.launch {
            var was = Beetle.accounts.now.value
            Beetle.accounts.now.collect { seat -> if (seat !== was) { pages[was]?.nav?.toList(); was = seat } }
        }
    }

    /** The newer Beetle worth a banner. Put away, the next version shows again. */
    var update by mutableStateOf<Release?>(null)
        private set
    /** The same, also when it was put away: Settings has it. */
    var waits by mutableStateOf<Release?>(null)
        private set
    /** Beetle has said which is the newest. */
    var answered by mutableStateOf(false)
        private set
    private var checkedAt = -1L

    init {
        // A Beetle that was itself updated may bring a newer app: looked at once, not an hour later.
        viewModelScope.launch {
            var was: String? = null
            Beetle.accounts.now.collectLatest { seat -> seat.api.build.collect { now -> if (was != null && now != null && now != was) { checkedAt = -1; checkUpdate() }; if (now != null) was = now } }
        }
    }

    fun checkUpdate(now: Boolean = false) {
        val at = SystemClock.elapsedRealtime()
        if (!now && checkedAt >= 0 && at - checkedAt < 3_600_000) return
        checkedAt = at
        viewModelScope.launch {
            val release = runCatching { Beetle.accounts.now.value.api.get("/android/version.json") }.getOrNull() as? JsonObject
            if (release == null) { checkedAt = -1; return@launch }
            val newer = releaseOf(release, BuildConfig.VERSION_CODE, BuildConfig.VERSION_NAME)
            if (newer == null) Updater.tidy(Beetle.app)
            answered = true
            waits = newer
            update = newer?.takeUnless { it.code == Beetle.prefs.updateAway }
        }
    }

    fun putUpdateAway() { update?.let { Beetle.prefs.updateAway = it.code }; update = null }

    var signingIn by mutableStateOf(false)
        private set
    private var wrong by mutableStateOf<String?>(null)
    /** Why signing in didn't work: on the page to sign in, or, with an account on screen, over its pages. */
    var problem: String?
        get() = wrong
        set(v) { wrong = v; if (v != null && Beetle.accounts.now.value.signedIn) com.teamofsilicons.beetle.ui.Told.say(v) }

    fun finishSignIn(context: Context, code: String) {
        signingIn = true
        problem = null
        viewModelScope.launch {
            val from = now
            val came = SignInFlow.finish(context, code)
            problem = came.problem
            // What it was signed in from is decided; the account goes on where that led.
            came.seat?.let { from.nav.begun(); of(it).then(came.then) }
            signingIn = false
        }
    }
}

class MainActivity : FrontWindow() {
    private val model: RootModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        // The beetle stays up while the list loads (a moment at most), then hops off.
        val splash = installSplashScreen()
        val shownAt = SystemClock.uptimeMillis()
        if (savedInstanceState == null) Count.opening()
        splash.setKeepOnScreenCondition {
            Beetle.accounts.now.value.let { it.signedIn && it.repo.me.value == null } && model.now.failed == null && SystemClock.uptimeMillis() - shownAt < 1_500
        }
        splash.setOnExitAnimationListener { p ->
            val icon = runCatching { p.iconView }.getOrNull()
            if (icon == null) { p.remove(); return@setOnExitAnimationListener }
            icon.animate().scaleX(1.18f).scaleY(1.18f).translationY(-icon.height * 0.06f).alpha(0f)
                .setDuration(240).setInterpolator(android.view.animation.AccelerateInterpolator(1.4f)).start()
            p.view.animate().alpha(0f).setStartDelay(60).setDuration(220).withEndAction { p.remove() }.start()
        }
        enableEdgeToEdge(statusBarStyle = SystemBarStyle.light(0, 0), navigationBarStyle = SystemBarStyle.light(0, 0))
        super.onCreate(savedInstanceState)
        if (savedInstanceState == null) handle(intent)
        setContent { BeetleTheme { Root(model) } }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handle(intent)
    }

    override fun onStart() {
        super.onStart()
        model.checkUpdate()
        Beetle.inApp = true
    }

    override fun onUserInteraction() {
        super.onUserInteraction()
        Beetle.here.touch()
    }

    // Android lets an app read the clipboard only while its window has the carbon's attention.
    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        Beetle.inFront = hasFocus
        val seat = Beetle.accounts.now.value
        if (hasFocus && seat.signedIn) seat.scope.launch { seat.phone.here() }
    }

    override fun onStop() {
        super.onStop()
        Beetle.inFront = false
        Beetle.inApp = false
        // What the list says as Beetle leaves the screen: the look in the background tells only of what is newer.
        SyncWorker.remember()
    }

    private fun handle(intent: Intent?) {
        // A debug build can be started with uploads held back (`--ei slow_upload 150`: KB a second), to watch one go up.
        if (BuildConfig.DEBUG) intent?.getIntExtra("slow_upload", -1)?.takeIf { it >= 0 }?.let { Beetle.api.slowUploads = it * 1000L }
        val data = intent?.data
        if (data != null && data.scheme == packageName && data.host == "signed-in") {
            val code = data.getQueryParameter("code")
            val error = data.getQueryParameter("error")
            when {
                code != null -> model.finishSignIn(this, code)
                error != null -> model.problem = data.getQueryParameter("message") ?: "Silicon Accounts didn’t sign you in."
            }
            return
        }
        // Brought back from the recent apps, Android gives what it was once opened with: that is done, and Beetle opens with the list.
        if (intent != null && intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return
        // What it opens is one account's: that one is on screen first. Just opening Beetle leaves the one that is.
        whose(intent)?.let { Beetle.front.show(it) }
        val model = model.now
        // A page of Beetle's own by its address: beetle://settings/home, and the ones from before.
        if (data != null && data.scheme == "beetle" && data.isHierarchical) {
            SettingsPart.at(data.host, data.pathSegments.firstOrNull() ?: data.getQueryParameter("tab"))?.let(model::open)
            return
        }
        // Shared from another app: to the chat picked in the share sheet's top row, else to "Send to…".
        // Its files are copied into Beetle's storage from this moment (conv/Sharing.kt), while this window holds the leave to read them.
        if (intent != null && ShareIntake.isShare(intent.action)) {
            val shared = Sharing.receive(this, intent)
            if (shared == null) Toast.makeText(this, "That couldn’t be shared. Try sharing the text or file again.", Toast.LENGTH_LONG).show()
            else model.openShare(shared)
            return
        }
        intent?.getStringExtra(CHAT)?.let(model::chat)
        when (val s = Opens.at(intent?.getStringExtra(OPEN))) { null -> {}; is Screen.Chat -> model.chat(s.key); else -> model.open(s) }
        // From a notification of the phone tools.
        if (intent != null) {
            intent.getStringExtra(ACCESS)?.let { id ->
                // Allow goes on from here; a tap on the notification itself shows the request (AccessPrompt).
                val answer = intent.getStringExtra(ANSWER)
                if (answer != null) model.allow(id, answer, intent.getStringArrayListExtra(CAPS)?.ifEmpty { null }) else Beetle.scope.launch { Beetle.phone.sync() }
            }
            intent.getStringExtra(PERMIT)?.let { id ->
                val answer = PermitAnswer.of(intent.getStringExtra(ANSWER))
                if (answer != null) model.permit(id, answer) else Beetle.scope.launch { Beetle.phone.sync() }
            }
            intent.getStringArrayListExtra(SETUP)?.let { Beetle.phone.owedDone(); model.setup.run(it) }
        }
        val named = intent?.getStringExtra(SCREEN)
        val screen = named?.let { n ->
            if (n.startsWith("requests/")) Screen.SiliconAsk(n.removePrefix("requests/")) else SettingsPart.at(n, null) ?: SettingsPart.named(n)?.screen
        }
        if (screen != null) model.open(screen)
    }

    /** The account what was pressed is for: null when it is for none in particular, or its account isn't here any more. */
    private fun whose(intent: Intent?): Seat? = when {
        intent == null -> null
        intent.hasExtra(Seat.ACCOUNT) || OPENS.any(intent::hasExtra) -> Seat.of(intent)
        ShareIntake.isShare(intent.action) -> Shortcuts.seatOf(intent.getStringExtra(Intent.EXTRA_SHORTCUT_ID))
        else -> null
    }

    companion object {
        const val CHAT = "chat"
        const val SCREEN = "screen"
        private const val ACCESS = "access"
        private const val PERMIT = "permit"
        private const val ANSWER = "answer"
        private const val CAPS = "caps"
        private const val SETUP = "setup"
        /** One of Beetle's own addresses: the page it is (org/Opens.kt). */
        private const val OPEN = "open"
        private val OPENS = listOf(CHAT, SCREEN, ACCESS, PERMIT, SETUP, OPEN)

        /** Opens Beetle at one of its own [address]es, as a notice says it. */
        fun openIntent(context: Context, address: String?): Intent = Intent(context, MainActivity::class.java)
            .setAction("com.teamofsilicons.beetle.OPEN.$address")
            .putExtra(OPEN, address.orEmpty()).forSeat()
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)

        /** Opens Beetle at what a silicon wants now (the item [id]); with an [answer], as answered already. */
        fun permitIntent(context: Context, id: String, answer: PermitAnswer?): Intent = Intent(context, MainActivity::class.java)
            .setAction("com.teamofsilicons.beetle.PERMIT.$id" + if (answer != null) ".${answer.id}" else "")
            .putExtra(PERMIT, id).putExtra(ANSWER, answer?.id).forSeat()
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)

        /** Opens Beetle at what a silicon asked to use (the request [id]); with an [answer], as answered already: the parts shown, [caps]. */
        fun accessIntent(context: Context, id: String, answer: String?, caps: List<String> = emptyList()): Intent = Intent(context, MainActivity::class.java)
            .setAction("com.teamofsilicons.beetle.ACCESS.$id" + if (answer != null) ".$answer" else "")
            .putExtra(ACCESS, id).putExtra(ANSWER, answer).putStringArrayListExtra(CAPS, ArrayList(caps)).forSeat()
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)

        /** Opens Beetle and asks Android for what [caps] still need on this phone. */
        fun setupIntent(context: Context, caps: List<String>): Intent = Intent(context, MainActivity::class.java)
            .setAction("com.teamofsilicons.beetle.SETUP." + caps.joinToString("."))
            .putStringArrayListExtra(SETUP, ArrayList(caps)).forSeat()
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)

        /** Opens Beetle at Settings ("settings"), or at one of its sections by its name ("home", "devices"; "usage" is the Home). */
        fun screenIntent(context: Context, screen: String): Intent = Intent(context, MainActivity::class.java)
            .setAction("com.teamofsilicons.beetle.SCREEN.$screen")
            .putExtra(SCREEN, screen).forSeat()
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)

        /** Opens Beetle at the chat [key] (or just Beetle). */
        fun chatIntent(context: Context, key: String?): Intent = Intent(context, MainActivity::class.java)
            .setAction(if (key != null) "com.teamofsilicons.beetle.CHAT.$key" else Intent.ACTION_MAIN)
            .putExtra(CHAT, key).forSeat()
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
    }
}

/** Counting goes on while this account is in front of them (count/Count.kt). */
@Composable
private fun Counted() {
    val rail by Beetle.repo.rail.collectAsState()
    LaunchedEffect(rail.loaded) { if (rail.loaded) Count.ready() }
    androidx.lifecycle.compose.LifecycleResumeEffect(Unit) {
        Count.came()
        onPauseOrDispose { Count.left() }
    }
    val day = com.teamofsilicons.beetle.today.Today.now
    androidx.lifecycle.compose.LifecycleResumeEffect(day) { day.came(); onPauseOrDispose { day.went() } }
    val owner = androidx.lifecycle.compose.LocalLifecycleOwner.current
    LaunchedEffect(Unit) {
        owner.lifecycle.repeatOnLifecycle(androidx.lifecycle.Lifecycle.State.RESUMED) {
            var n = 0
            while (true) { kotlinx.coroutines.delay(1000); Count.now.tick(); if (++n % 60 == 0) Count.now.send() }
        }
    }
}

/** Beside the chats while none is open: what to begin with, when there are none. */
@Composable
private fun BesideChats(nav: Nav) = Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
    val rail by Beetle.repo.rail.collectAsState()
    val (waits, day) = com.teamofsilicons.beetle.today.onPage()
    if (rail.loaded && rail.items.isEmpty()) com.teamofsilicons.beetle.org.FirstThing(nav, rail.dm, Modifier.widthIn(max = 420.dp), day)
    else if (day != null) com.teamofsilicons.beetle.today.DayPage(day, 320.dp, com.teamofsilicons.beetle.ui.Type.heading)
    else if (!waits) Empty(Ph.ChatCircle, "Pick a chat")
}

@Composable
private fun Root(m: RootModel) {
    val seat by Beetle.accounts.now.collectAsState()
    val kept = rememberSaveableStateHolder()
    val pages = m.of(seat)
    // Each account has its pages to itself. One that comes back is as it was left: what was open, and how far down.
    key(pages) { kept.SaveableStateProvider(pages.name) { Account(m, pages) } }
    // An account that went without their doing says so, over whichever is there instead.
    GoneSheet()
}

@OptIn(ExperimentalSharedTransitionApi::class)
@Composable
private fun Account(root: RootModel, m: Pages) {
    val signIn by Beetle.store.signIn.collectAsState()
    val me by Beetle.repo.me.collectAsState()
    val activity = androidx.activity.compose.LocalActivity.current

    if (signIn == null) {
        SignInScreen(busy = root.signingIn, problem = root.problem, onSignIn = { activity?.let { SignInFlow.start(it) } })
        return
    }
    LaunchedEffect(signIn) { m.load() }
    val shut by m.seat.shut.collectAsState()
    shut?.let { app ->
        val out = rememberSigningOut()
        ShutPage(m.seat, app, rememberAccounts(), out::ask)
        SignOutSheet(out)
        androidx.compose.foundation.layout.Box(Modifier.fillMaxSize(), contentAlignment = androidx.compose.ui.Alignment.BottomCenter) { com.teamofsilicons.beetle.ui.ToldBar() }
        return
    }
    PhoneSetupHost(m.setup)
    if (me == null) {
        Box(Modifier.fillMaxSize().background(Ui.canvas), contentAlignment = Alignment.Center) {
            val failed = m.failed
            if (failed != null && !m.loading) Empty(Ph.WifiSlash, "Can’t reach Beetle", failed) { Button("Try again", { m.load() }, look = Look.Secondary) }
            else Dots()
        }
        return
    }
    // The birth date and the terms, or an account that is stopped: in place of its pages.
    if (me?.trust?.must == true) { com.teamofsilicons.beetle.trust.TrustPage(m.seat); return }
    val nav = m.nav
    LaunchedEffect(nav.top) { Count.screen(Count.nameOf(nav.top)) }
    Counted()
    // Who is new says first how they use Beetle: until then there is nothing under the pages that ask.
    val choosing = me?.start == "choose"
    // The pages as one seekable transition: buttons and links move the stack and the pages follow;
    // the back gesture seeks it, so the page underneath shows as the thumb moves (predictive back).
    val pages = remember { SeekableTransitionState(nav.top) }
    val transition = rememberTransition(pages, label = "pages")
    val scope = rememberCoroutineScope()
    var depth by remember { mutableIntStateOf(nav.stack.size) }
    LaunchedEffect(nav.top) {
        if (pages.currentState != nav.top || pages.targetState != nav.top) pages.animateTo(nav.top)
    }
    PredictiveBackHandler(enabled = nav.stack.size > 1) { progress ->
        val under = nav.stack[nav.stack.size - 2]
        try {
            progress.collect { ev -> pages.seekTo(ev.progress.coerceIn(0f, 1f), targetState = under) }
            pages.animateTo(under)
            nav.back()
        } catch (e: CancellationException) {
            // Let go before the edge, or something else moved the stack meanwhile (a notification, a
            // link): the pages settle on the stack's top, so what shows is always what back leads from.
            scope.launch { pages.animateTo(nav.top) }
            throw e
        }
    }
    // A tablet or an unfolded phone has room for both: the chats stay on the left, what is open is beside them.
    val across = androidx.compose.ui.platform.LocalConfiguration.current.screenWidthDp
    val wide = across >= 640 && !choosing
    SharedTransitionLayout {
        CompositionLocalProvider(LocalShared provides this, LocalPhoneSetup provides m.setup) {
            val beside = remember { Beside() }
            androidx.compose.foundation.layout.Row(Modifier.fillMaxSize().background(if (wide) Ui.canvas else Ui.background)) {
            if (wide) {
                Box(Modifier.width(if (across >= 900) 360.dp else 288.dp)) {
                    // Settings takes the chats' place while it is open, also over a chat: its sections stay beside the one that shows.
                    if (nav.sections) SettingsScreen(nav, beside = true) else ChatsScreen(nav, beside = true)
                }
            }
            CompositionLocalProvider(LocalGround provides if (wide) Ui.background else Ui.canvas, LocalBeside provides beside.takeIf { across >= 1100 && wide }) {
            transition.AnimatedContent(
                modifier = Modifier.weight(1f).then(if (wide) Modifier.paper(last = beside.opener == null) else Modifier.clipToBounds()),
                transitionSpec = {
                    val from = nav.stack.indexOf(initialState)
                    val to = nav.stack.indexOf(targetState)
                    val back = if (from >= 0 && to >= 0) to < from else nav.stack.size < depth
                    depth = nav.stack.size
                    if (!back) (slideInHorizontally(tween(280, easing = FastOutSlowInEasing)) { it / 5 } + fadeIn(tween(220))) togetherWith fadeOut(tween(180))
                    else (fadeIn(tween(240)) + scaleIn(tween(280), initialScale = 0.97f)) togetherWith
                        (slideOutHorizontally(tween(280, easing = FastOutSlowInEasing)) { it / 3 } + fadeOut(tween(240)))
                },
            ) { screen ->
                // (A page on its way out keeps what it had.)
                val arrow = remember { booleanArrayOf(true) }
                nav.under(screen)?.let { arrow[0] = it }
                CompositionLocalProvider(LocalPage provides this, com.teamofsilicons.beetle.ui.LocalArrow provides (!wide || arrow[0])) {
                    when (screen) {
                        Screen.Chats -> if (choosing) ChooseScreen(nav) else if (wide) BesideChats(nav) else ChatsScreen(nav)
                        is Screen.Chat -> ChatScreen(screen.key, nav)
                        Screen.NewChat -> NewChatScreen(nav)
                        Screen.NewGroup -> NewChatScreen(nav, group = true)
                        is Screen.NewSilicon -> NewSiliconScreen(screen, nav)
                        Screen.BringSilicon -> com.teamofsilicons.beetle.ui.BringSiliconScreen(nav)
                        is Screen.SiliconAsk -> com.teamofsilicons.beetle.ui.SiliconAskScreen(screen.id, nav)
                        Screen.Settings -> if (wide) SectionScreen(SettingsPart.General, nav) else SettingsScreen(nav)
                        is Screen.Section -> SectionScreen(screen.part, nav)
                        Screen.HomeModels -> HomeModelsScreen(nav)
                        is Screen.HomeLane -> HomeLaneScreen(screen.id, nav)
                        is Screen.HomeTry -> HomeTryScreen(screen.account, nav)
                        Screen.PhoneTools -> PhoneToolsScreen(nav)
                        Screen.Devices -> com.teamofsilicons.beetle.ui.DevicesScreen(nav)
                        is Screen.Device -> com.teamofsilicons.beetle.ui.DeviceScreen(screen.id, nav)
                        is Screen.Terminal -> com.teamofsilicons.beetle.ui.TerminalScreen(screen.id, nav)
                        is Screen.DeviceLog -> com.teamofsilicons.beetle.ui.DeviceLogScreen(screen.id, nav)
                        is Screen.Info -> InfoScreen(screen.key, nav)
                        is Screen.Minds -> com.teamofsilicons.beetle.ui.MindsScreen(screen.handle, nav)
                        is Screen.Prompts -> com.teamofsilicons.beetle.ui.PromptsScreen(screen.handle, nav)
                        is Screen.SiliconApps -> com.teamofsilicons.beetle.ui.SiliconAppsScreen(screen.handle, nav)
                        is Screen.Facts -> com.teamofsilicons.beetle.ui.FactsScreen(screen.handle, nav)
                        is Screen.Logs -> com.teamofsilicons.beetle.ui.LogsScreen(screen.handle, nav)
                        Screen.ShareTo -> ShareToScreen(nav) { other ->
                            // What was shared goes along to the other account's chats.
                            nav.drop(Screen.ShareTo)
                            Beetle.front.show(other)
                            root.of(other).open(Screen.ShareTo)
                        }
                        Screen.AddAccount -> com.teamofsilicons.beetle.accounts.AddAccountScreen(nav)
                        Screen.YourOrgs -> YourOrgsScreen(nav)
                        Screen.MakeOrg -> MakeOrgScreen(nav)
                        Screen.OrgWelcome -> OrgWelcomeScreen(nav)
                        is Screen.Invited -> InvitedScreen(screen.id, nav)
                        is Screen.JoinOrg -> JoinOrgScreen(screen.token, nav)
                        is Screen.GuestIn -> com.teamofsilicons.beetle.org.GuestInScreen(screen.token, nav)
                        is Screen.LetIn -> com.teamofsilicons.beetle.org.LetInScreen(screen.handle, nav)
                        is Screen.WhoUses -> com.teamofsilicons.beetle.org.WhoUsesScreen(screen.handle, nav)
                        is Screen.OrgMember -> com.teamofsilicons.beetle.org.MemberScreen(screen.uuid, nav)
                        is Screen.OrgTeam -> com.teamofsilicons.beetle.org.TeamScreen(screen.id, nav)
                        is Screen.OrgSeen -> com.teamofsilicons.beetle.org.SeenScreen(screen.uuid, nav)
                    }
                }
            }
            // A document lies beside the chat, as a second sheet.
            beside.opener?.let { com.teamofsilicons.beetle.open.OpenBeside(it, Modifier.weight(1f).paper()) }
            }
            }
        }
    }
    // Over whatever page is open: what a silicon asks to use, and a call of theirs sent to this phone.
    AccessPrompt(m.setup, answering = m.allowing)
    com.teamofsilicons.beetle.call.OfferPrompt()
    com.teamofsilicons.beetle.ui.GroupJoinSheet(nav)
    com.teamofsilicons.beetle.ui.SiliconAsksHost(m.nav)
    com.teamofsilicons.beetle.org.TakenSheet()
    if (me?.org != null && nav.top !is com.teamofsilicons.beetle.ui.Begins) InNote(m.joined, nav)
    androidx.compose.foundation.layout.Box(Modifier.fillMaxSize(), contentAlignment = androidx.compose.ui.Alignment.BottomCenter) { com.teamofsilicons.beetle.ui.ToldBar() }
}
