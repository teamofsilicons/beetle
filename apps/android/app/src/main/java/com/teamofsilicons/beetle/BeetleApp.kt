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
import com.teamofsilicons.beetle.data.Drafts
import com.teamofsilicons.beetle.data.Prefs
import com.teamofsilicons.beetle.data.Repo
import com.teamofsilicons.beetle.data.SessionStore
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

/** The app's parts, made once per process. */
object Beetle {
    lateinit var app: Application
        private set
    val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    lateinit var store: SessionStore
        private set
    lateinit var prefs: Prefs
        private set
    lateinit var drafts: Drafts
        private set
    lateinit var kept: com.teamofsilicons.beetle.data.Kept
        private set
    lateinit var api: Api
        private set
    lateinit var repo: Repo
        private set
    lateinit var notifier: Notifier
        private set
    lateinit var here: Here
        private set
    lateinit var phone: Phone
        private set
    lateinit var calls: Calls
        private set
    lateinit var computers: com.teamofsilicons.beetle.computers.Computers
        private set

    /** Which of its windows they use now. */
    val front = com.teamofsilicons.beetle.notify.Front()

    /** Whether the app is on screen now. */
    @Volatile var foreground = false
        private set

    fun init(app: Application) {
        if (this::app.isInitialized) return
        this.app = app
        store = SessionStore(app)
        prefs = Prefs(app)
        drafts = Drafts(app, store)
        kept = com.teamofsilicons.beetle.data.Kept(app, scope)
        api = Api(store)
        repo = Repo(api, store, prefs, drafts, scope, kept)
        notifier = Notifier(app)
        here = Here(app, api, scope)
        phone = Phone(app, api, prefs, scope)
        calls = Calls(app, api, scope)
        computers = com.teamofsilicons.beetle.computers.Computers(api, prefs, scope)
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
        Beetle.notifier.channels()
        // The feed runs while the app is on screen. Push carries the rest (and the phone's own
        // tools run on the system's schedule), so nothing stays connected in the background.
        ProcessLifecycleOwner.get().lifecycle.addObserver(object : DefaultLifecycleObserver {
            override fun onStart(owner: LifecycleOwner) {
                Beetle.setForeground(true)
                leaving?.cancel()
                Working.onForeground(this@BeetleApp)
                if (Beetle.repo.signedIn) {
                    Beetle.repo.startFeed()
                    com.teamofsilicons.beetle.data.DraftSync.resume()
                    Beetle.phone.checkIn()
                    Beetle.scope.launch(Dispatchers.Default) { com.teamofsilicons.beetle.notify.Arrivals.again() }
                    Beetle.calls.rings.check()
                    Beetle.computers.changed()
                }
            }

            override fun onStop(owner: LifecycleOwner) {
                Beetle.setForeground(false)
                // A silicon still on the carbon's message: a Live Update follows it from here.
                Working.onBackground(this@BeetleApp)
                leaving = Beetle.scope.launch {
                    delay(45_000)
                    if (!Beetle.calls.busy) Beetle.repo.stopFeed()
                }
            }
        })
        // Where the carbon is, for Beetle to know which of their devices sounds; and whether the chat
        // on screen is in front of anyone.
        Beetle.here.onLooking = Beetle.repo::looking
        Beetle.here.start()
        Beetle.scope.launch {
            Beetle.api.signedOut.collect {
                if (Beetle.repo.signedIn) {
                    Beetle.phone.forget()
                    Beetle.repo.forget()
                }
            }
        }
        Beetle.calls.rings.watch()
        Beetle.scope.launch { Beetle.store.signIn.collect { if (it != null && Beetle.foreground) Beetle.calls.rings.ask() } }
        Beetle.scope.launch {
            Beetle.store.signIn.collectLatest { owner ->
                if (owner == null) { Shortcuts.clear(this@BeetleApp); return@collectLatest }
                Beetle.repo.rail.filter { it.loaded && it.error == null }
                    .combine(Beetle.prefs.recentChats) { rail, recent -> Shortcuts.suggested(rail.items, recent) }
                    .distinctUntilChangedBy { chats -> chats.map { it.key to it.who } }
                    .debounce(500)
                    .collectLatest { chats -> Shortcuts.publish(this@BeetleApp, chats, Ask.defaultSilicon()?.title) }
            }
        }
        Widgets.publishPreviews(this)
        // Whatever started the app (a push, an alarm, the carbon): the Wi-Fi network is watched again
        // while a rule waits on one, and a change that happened with the app gone is told now.
        if (Beetle.repo.signedIn) Beetle.scope.launch { Beetle.phone.wifi() }
        // Whatever was on its way to Beetle when the app last closed goes on from here.
        if (Beetle.repo.signedIn) com.teamofsilicons.beetle.data.Outbox.resume()
    }

    override fun newImageLoader(context: PlatformContext): ImageLoader = ImageLoader.Builder(context)
        .components {
            // Pictures from Beetle need its cookie; the shared client adds it for Beetle's host only.
            add(OkHttpNetworkFetcherFactory(callFactory = { Beetle.api.http }))
            if (android.os.Build.VERSION.SDK_INT >= 28) add(AnimatedImageDecoder.Factory()) else add(GifDecoder.Factory())
            add(SvgDecoder.Factory())
        }
        .build()
}

val Context.beetle: Beetle get() = Beetle
