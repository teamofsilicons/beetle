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
import androidx.compose.runtime.mutableLongStateOf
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
import com.teamofsilicons.beetle.home.HomeScreen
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


/** What the app's one window keeps across turning the phone: where the carbon is, and signing in. */
class RootModel : ViewModel() {
    // "Send to…" left in any way (back, a notification's chat opened over it) with no chat picked: what waited there is turned down.
    val nav = Nav().apply { onGone = { if (it == Screen.ShareTo) Sharing.left() } }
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
            Beetle.api.build.collect { now -> if (was != null && now != null && now != was) { checkedAt = -1; checkUpdate() }; if (now != null) was = now }
        }
    }

    fun checkUpdate(now: Boolean = false) {
        val at = SystemClock.elapsedRealtime()
        if (!now && checkedAt >= 0 && at - checkedAt < 3_600_000) return
        checkedAt = at
        viewModelScope.launch {
            val release = runCatching { Beetle.api.get("/android/version.json") }.getOrNull() as? JsonObject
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
    var problem by mutableStateOf<String?>(null)
    var loading by mutableStateOf(false)
    var failed by mutableStateOf<String?>(null)
    /** A chat to open once signed in (from a notification). */
    var openChat: String? = null
    /** A screen to open once signed in (from a widget). */
    var openScreen: Screen? = null
    var setupLater by mutableLongStateOf(Beetle.prefs.homeSetupLater)
    /** Android's steps for the parts of the phone (permissions and the like), walked from this window. */
    val setup = PhoneSetup()

    /** A yes ([answer]), tapped in the notification of what a silicon asked to use ([shown]): Beetle hears, then Android is asked for what is missing. */
    fun allow(request: String, answer: String, shown: List<String>? = null) = answering(request) { problem -> Beetle.phone.answerRequest(request, answer, shown, problem) }

    /** The same for one thing a silicon wants now. */
    fun permit(id: String, answer: PermitAnswer) = answering(id) { problem -> Beetle.phone.answerPermit(id, answer, problem) }

    private fun answering(id: String, send: suspend (problem: (String) -> Unit) -> List<String>?) {
        allowing = id
        viewModelScope.launch {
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

    fun load() {
        if (loading || fresh) return
        loading = true
        failed = null
        // The phone kept who this is and their chats (data/Kept.kt): the app is open on them already, and what waited for that goes now.
        if (Beetle.repo.me.value != null) arrive()
        viewModelScope.launch {
            val ok = Beetle.repo.load()
            loading = false
            if (!ok && Beetle.repo.me.value == null) failed = Beetle.repo.rail.value.error ?: "Beetle didn’t answer."
            if (ok) {
                fresh = true
                Beetle.repo.startFeed()
                Beetle.phone.checkIn(force = true)
                arrive()
            }
        }
    }

    /** Signed in and the list is there: what waited for that (a chat from a notification, something shared, a widget's screen) opens. */
    fun arrive() {
        openChat?.let { nav.openChat(it); openChat = null }
        openScreen?.let { open(it); openScreen = null }
    }

    /** A page asked for from outside; a section of Settings opens in Settings. */
    fun open(s: Screen) {
        val part = SettingsPart.of(s)
        if (part != null) nav.settings(part) else if (nav.top != s) nav.go(s)
    }

    fun openShare(shared: Shared) {
        if (!Beetle.repo.signedIn) Sharing.unaim(shared)
        viewModelScope.launch {
            Beetle.repo.me.first { it?.account != null }
            val key = shared.key
            val direct = key != null && Beetle.repo.rail.first { it.loaded }.items.any { it.key == key && !it.unfinished && !it.request }
            if (shared !in Sharing.waiting) return@launch
            if (direct) nav.openChat(key)
            else {
                Sharing.unaim(shared)
                nav.go(Screen.ShareTo)
            }
        }
    }

    fun finishSignIn(context: Context, code: String) {
        signingIn = true
        problem = null
        viewModelScope.launch {
            problem = SignInFlow.finish(context, code)
            signingIn = false
            if (problem == null) {
                fresh = true
                Beetle.repo.startFeed()
                Beetle.phone.checkIn(force = true)
                com.teamofsilicons.beetle.data.Outbox.resume()
                arrive()
            }
        }
    }
}

class MainActivity : FrontWindow() {
    private val model: RootModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        // The beetle stays up while the list loads (a moment at most), then hops off.
        val splash = installSplashScreen()
        val shownAt = SystemClock.uptimeMillis()
        splash.setKeepOnScreenCondition {
            Beetle.store.current != null && Beetle.repo.me.value == null && model.failed == null && SystemClock.uptimeMillis() - shownAt < 1_500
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
        Beetle.phone.inApp = true
    }

    override fun onUserInteraction() {
        super.onUserInteraction()
        Beetle.here.touch()
    }

    // Android lets an app read the clipboard only while its window has the carbon's attention.
    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        Beetle.phone.inFront = hasFocus
        if (hasFocus && Beetle.repo.signedIn) Beetle.scope.launch { Beetle.phone.here() }
    }

    override fun onStop() {
        super.onStop()
        Beetle.phone.inFront = false
        Beetle.phone.inApp = false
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
        // A page of Beetle's own by its address: beetle://settings/home, and the ones from before.
        if (data != null && data.scheme == "beetle" && data.isHierarchical) {
            SettingsPart.at(data.host, data.pathSegments.firstOrNull() ?: data.getQueryParameter("tab"))?.let { if (Beetle.repo.me.value != null) model.open(it) else model.openScreen = it }
            return
        }
        // Shared from another app: to the chat picked in the share sheet's top row, else to "Send to…".
        // Its files are copied into Beetle's storage from this moment (conv/Sharing.kt), while this window holds the leave to read them.
        if (intent != null && ShareIntake.isShare(intent.action)) {
            if (intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return
            val shared = Sharing.receive(this, intent)
            if (shared == null) Toast.makeText(this, "That couldn’t be shared. Try sharing the text or file again.", Toast.LENGTH_LONG).show()
            else model.openShare(shared)
            return
        }
        intent?.getStringExtra(CHAT)?.let { key ->
            if (Beetle.repo.me.value != null) model.nav.openChat(key) else model.openChat = key
        }
        // From a notification of the phone tools (not when Android brings the window back from recents).
        if (intent != null && intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY == 0) {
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
        if (screen != null) { if (Beetle.repo.me.value != null) model.open(screen) else model.openScreen = screen }
    }

    companion object {
        const val CHAT = "chat"
        const val SCREEN = "screen"
        private const val ACCESS = "access"
        private const val PERMIT = "permit"
        private const val ANSWER = "answer"
        private const val CAPS = "caps"
        private const val SETUP = "setup"

        /** Opens Beetle at what a silicon wants now (the item [id]); with an [answer], as answered already. */
        fun permitIntent(context: Context, id: String, answer: PermitAnswer?): Intent = Intent(context, MainActivity::class.java)
            .setAction("com.teamofsilicons.beetle.PERMIT.$id" + if (answer != null) ".${answer.id}" else "")
            .putExtra(PERMIT, id).putExtra(ANSWER, answer?.id)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)

        /** Opens Beetle at what a silicon asked to use (the request [id]); with an [answer], as answered already: the parts shown, [caps]. */
        fun accessIntent(context: Context, id: String, answer: String?, caps: List<String> = emptyList()): Intent = Intent(context, MainActivity::class.java)
            .setAction("com.teamofsilicons.beetle.ACCESS.$id" + if (answer != null) ".$answer" else "")
            .putExtra(ACCESS, id).putExtra(ANSWER, answer).putStringArrayListExtra(CAPS, ArrayList(caps))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)

        /** Opens Beetle and asks Android for what [caps] still need on this phone. */
        fun setupIntent(context: Context, caps: List<String>): Intent = Intent(context, MainActivity::class.java)
            .setAction("com.teamofsilicons.beetle.SETUP." + caps.joinToString("."))
            .putStringArrayListExtra(SETUP, ArrayList(caps))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)

        /** Opens Beetle at Settings ("settings"), or at one of its sections by its name ("home", "devices"; "usage" is the Home). */
        fun screenIntent(context: Context, screen: String): Intent = Intent(context, MainActivity::class.java)
            .setAction("com.teamofsilicons.beetle.SCREEN.$screen")
            .putExtra(SCREEN, screen)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)

        /** Opens Beetle at the chat [key] (or just Beetle). */
        fun chatIntent(context: Context, key: String?): Intent = Intent(context, MainActivity::class.java)
            .setAction(if (key != null) "com.teamofsilicons.beetle.CHAT.$key" else Intent.ACTION_MAIN)
            .putExtra(CHAT, key)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
    }
}

@OptIn(ExperimentalSharedTransitionApi::class)
@Composable
private fun Root(m: RootModel) {
    val signIn by Beetle.store.signIn.collectAsState()
    val me by Beetle.repo.me.collectAsState()
    val home by Beetle.repo.home.collectAsState()
    val silicons by Beetle.repo.silicons.collectAsState()
    val activity = androidx.activity.compose.LocalActivity.current

    if (signIn == null) {
        SignInScreen(busy = m.signingIn, problem = m.problem, onSignIn = { activity?.let { SignInFlow.start(it) } })
        return
    }
    LaunchedEffect(signIn) { m.load() }
    PhoneSetupHost(m.setup)
    if (me == null) {
        Box(Modifier.fillMaxSize().background(Ui.canvas), contentAlignment = Alignment.Center) {
            val failed = m.failed
            if (failed != null && !m.loading) Empty(Ph.WifiSlash, "Can’t reach Beetle", failed) { Button("Try again", { m.load() }, look = Look.Secondary) }
            else Dots()
        }
        return
    }
    // Only when the Home is not set up yet: once, before anything else, then as a banner in the list.
    val needsHome = remember(me, home, silicons) { Beetle.repo.needsHome() }
    if (needsHome && m.setupLater == 0L && m.nav.stack.size == 1) {
        HomeScreen(m.nav, onLater = { Beetle.prefs.homeSetupLater = System.currentTimeMillis(); m.setupLater = Beetle.prefs.homeSetupLater })
        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.BottomCenter) { com.teamofsilicons.beetle.ui.ToldBar() }
        return
    }
    val nav = m.nav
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
    val wide = across >= 640
    SharedTransitionLayout {
        CompositionLocalProvider(LocalShared provides this, LocalPhoneSetup provides m.setup) {
            androidx.compose.foundation.layout.Row(Modifier.fillMaxSize().background(Ui.background)) {
            if (wide) {
                Box(Modifier.width(if (across >= 900) 360.dp else 288.dp)) {
                    // Settings takes the chats' place while it is open: its sections stay beside the one that shows.
                    if (nav.stack.getOrNull(1) == Screen.Settings) SettingsScreen(nav, beside = true) else ChatsScreen(nav, beside = true)
                }
                Box(Modifier.fillMaxHeight().width(1.dp).background(Ui.borderSubtle))
            }
            transition.AnimatedContent(
                modifier = Modifier.weight(1f).clipToBounds(),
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
                CompositionLocalProvider(LocalPage provides this) {
                    when (screen) {
                        Screen.Chats -> if (wide) Box(Modifier.fillMaxSize().background(Ui.canvas), contentAlignment = Alignment.Center) { Empty(Ph.ChatCircle, "Pick a chat") } else ChatsScreen(nav)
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
                        Screen.ShareTo -> ShareToScreen(nav)
                    }
                }
            }
            }
        }
    }
    // Over whatever page is open: what a silicon asks to use, and a call of theirs sent to this phone.
    AccessPrompt(m.setup, answering = m.allowing)
    com.teamofsilicons.beetle.call.OfferPrompt()
    com.teamofsilicons.beetle.ui.GroupJoinSheet(nav)
    com.teamofsilicons.beetle.ui.SiliconAsksHost(m.nav)
    androidx.compose.foundation.layout.Box(Modifier.fillMaxSize(), contentAlignment = androidx.compose.ui.Alignment.BottomCenter) { com.teamofsilicons.beetle.ui.ToldBar() }
}
