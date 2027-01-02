package com.teamofsilicons.beetle

import android.app.Application
import android.content.Context
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.ProcessLifecycleOwner
import coil3.ImageLoader
import coil3.PlatformContext
import coil3.SingletonImageLoader
import coil3.gif.AnimatedImageDecoder
import coil3.gif.GifDecoder
import coil3.network.okhttp.OkHttpNetworkFetcherFactory
import coil3.svg.SvgDecoder
import com.teamofsilicons.beetle.accounts.Seat
import com.teamofsilicons.beetle.ask.Ask
import com.teamofsilicons.beetle.call.Calls
import com.teamofsilicons.beetle.conv.Shortcuts
import com.teamofsilicons.beetle.live.Working
import com.teamofsilicons.beetle.widget.Widgets
import kotlinx.coroutines.FlowPreview
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.debounce
import kotlinx.coroutines.flow.distinctUntilChangedBy
import kotlinx.coroutines.flow.filter
import com.teamofsilicons.beetle.data.Accounts
import com.teamofsilicons.beetle.data.Drafts
import com.teamofsilicons.beetle.data.Prefs
import com.teamofsilicons.beetle.data.Repo
import com.teamofsilicons.beetle.data.SessionStore
import com.teamofsilicons.beetle.data.Sessions
import com.teamofsilicons.beetle.net.Api
import com.teamofsilicons.beetle.notify.Here
import com.teamofsilicons.beetle.notify.Notifier
import com.teamofsilicons.beetle.phone.Phone
import com.teamofsilicons.beetle.push.Push
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * The app's parts. Those of the phone are made once: the accounts on it, whether the app is in front, the call that is on.
 * The rest are an account's own ([seat]): its chats, its sign-in, its notifications.
 */
object Beetle {
    lateinit var app: Application
        private set

    /** For what is the phone's and no account's: it goes on through switching and signing out. */
    val always = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate + Seat.nobody)

    lateinit var accounts: Accounts
        private set
    lateinit var here: Here
        private set
    lateinit var calls: Calls
        private set

    /** The account that is worked for: the one whose work is running, else the one on screen. */
    val seat: Seat get() = Seat.running ?: accounts.now.value

    val scope: CoroutineScope get() = seat.scope
    val store: SessionStore get() = seat.store
    val prefs: Prefs get() = seat.prefs
    val drafts: Drafts get() = seat.drafts
    val kept: com.teamofsilicons.beetle.data.Kept get() = seat.kept
    val api: Api get() = seat.api
    val repo: Repo get() = seat.repo
    val notifier: Notifier get() = seat.notifier
    val phone: Phone get() = seat.phone
    val computers: com.teamofsilicons.beetle.computers.Computers get() = seat.computers

    /** Which of its windows they use now. */
    val front = com.teamofsilicons.beetle.notify.Front()

    /** Whether its own page is on screen. */
    @Volatile var inApp = false

    /** Its window has the carbon's attention: Android lets it read the clipboard only then. */
    @Volatile var inFront = false

    /** Whether the app is on screen now. */
    @Volatile var foreground = false
        private set

    fun init(app: Application, sessions: Sessions = Sessions(app)) {
        if (this::app.isInitialized) return
        this.app = app
        accounts = Accounts(app, sessions)
        here = Here(app, always)
        calls = Calls(app)
        Push.init(app)
    }

    fun setForeground(on: Boolean) { foreground = on }
}

@OptIn(FlowPreview::class)
class BeetleApp : Application(), SingletonImageLoader.Factory {
    private var leaving: Job? = null

    override fun onCreate() {
        super.onCreate()
        Beetle.init(this)
        val accounts = Beetle.accounts
        accounts.each { it.notifier.channels() }
        // The feed runs while the app is on screen, one for all accounts. Push carries the rest (and the phone's own
        // tools run on the system's schedule), so nothing stays connected in the background.
        ProcessLifecycleOwner.get().lifecycle.addObserver(object : DefaultLifecycleObserver {
            override fun onStart(owner: LifecycleOwner) {
                Beetle.setForeground(true)
                leaving?.cancel()
                Working.onForeground(this@BeetleApp)
                val now = accounts.now.value
                if (now.signedIn) now.inside { now.repo.startFeed(); now.computers.changed() }
                accounts.each { seat ->
                    com.teamofsilicons.beetle.data.DraftSync.resume()
                    seat.phone.checkIn()
                    seat.scope.launch(Dispatchers.Default) { com.teamofsilicons.beetle.notify.Arrivals.again() }
                }
                accounts.read()
            }

            override fun onStop(owner: LifecycleOwner) {
                Beetle.setForeground(false)
                // A silicon still on the carbon's message: a Live Update follows it from here.
                Working.onBackground(this@BeetleApp)
                leaving = Beetle.always.launch {
                    delay(45_000)
                    if (!Beetle.calls.busy) accounts.each { it.repo.stopFeed() }
                }
            }
        })
        // Where the carbon is, for Beetle to know which of their devices sounds; and whether the chat
        // on screen is in front of anyone.
        Beetle.here.onLooking = { on -> accounts.now.value.let { it.inside { it.repo.looking(on) } } }
        Beetle.here.start()
        Beetle.always.launch {
            // The launcher and the share sheet offer the chats of the account on screen.
            accounts.now.collectLatest { seat ->
                seat.within {
                    seat.store.signIn.collectLatest { owner ->
                        if (owner == null) { Shortcuts.clear(this@BeetleApp); return@collectLatest }
                        seat.repo.rail.filter { it.loaded && it.error == null }
                            .combine(seat.prefs.recentChats) { rail, recent -> Shortcuts.suggested(rail.items, recent) }
                            .distinctUntilChangedBy { chats -> chats.map { it.key to it.who } }
                            .debounce(500)
                            .collectLatest { chats -> Shortcuts.publish(this@BeetleApp, chats, Ask.defaultSilicon()?.title) }
                    }
                }
            }
        }
        Widgets.publishPreviews(this)
        accounts.each { seat ->
            // Whatever started the app (a push, an alarm, the carbon): the Wi-Fi network is watched again
            // while a rule waits on one, and a change that happened with the app gone is told now.
            seat.scope.launch { seat.phone.wifi() }
            // Whatever was on its way to Beetle when the app last closed goes on from here.
            com.teamofsilicons.beetle.data.Outbox.resume()
        }
    }

    override fun newImageLoader(context: PlatformContext): ImageLoader = ImageLoader.Builder(context)
        .components {
            // Pictures from Beetle need the sign-in of the account they are for; its client adds it for Beetle's host only.
            add(OkHttpNetworkFetcherFactory(callFactory = { okhttp3.Call.Factory { Beetle.api.http.newCall(it) } }))
            if (android.os.Build.VERSION.SDK_INT >= 28) add(AnimatedImageDecoder.Factory()) else add(GifDecoder.Factory())
            add(SvgDecoder.Factory())
        }
        .build()
}

val Context.beetle: Beetle get() = Beetle
