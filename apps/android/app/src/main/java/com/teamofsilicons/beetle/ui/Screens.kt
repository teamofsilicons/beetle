package com.teamofsilicons.beetle.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import com.teamofsilicons.beetle.today.Bits
import com.teamofsilicons.beetle.today.DayRow
import com.teamofsilicons.beetle.today.Garland
import com.teamofsilicons.beetle.today.Today
import com.teamofsilicons.beetle.accounts.AccountActs
import com.teamofsilicons.beetle.accounts.AccountSheets
import com.teamofsilicons.beetle.accounts.Seat
import com.teamofsilicons.beetle.accounts.rememberAccountSheets
import com.teamofsilicons.beetle.accounts.rememberAccounts
import com.teamofsilicons.beetle.feel.Feel
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.util.Base64
import android.widget.Toast
import androidx.browser.customtabs.CustomTabsIntent
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.sizeIn
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.zIndex
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.edit
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.call.CallActivity
import com.teamofsilicons.beetle.call.Calls
import com.teamofsilicons.beetle.call.Phase
import com.teamofsilicons.beetle.call.isHere
import com.teamofsilicons.beetle.call.onCallWords
import com.teamofsilicons.beetle.call.words
import com.teamofsilicons.beetle.R
import com.teamofsilicons.beetle.org.FirstThing
import com.teamofsilicons.beetle.org.WHAT_IS_IT
import com.teamofsilicons.beetle.settings.SettingsPart
import com.teamofsilicons.beetle.RootModel
import com.teamofsilicons.beetle.update.Updater
import com.teamofsilicons.beetle.data.asksAnswer
import com.teamofsilicons.beetle.data.GroupCall
import com.teamofsilicons.beetle.data.Invitation
import com.teamofsilicons.beetle.data.Lookup
import com.teamofsilicons.beetle.data.PeopleFound
import com.teamofsilicons.beetle.data.RailItem
import com.teamofsilicons.beetle.data.Who
import com.teamofsilicons.beetle.data.decode
import com.teamofsilicons.beetle.data.draftText
import com.teamofsilicons.beetle.data.json
import com.teamofsilicons.beetle.data.newChatBody
import com.teamofsilicons.beetle.data.str
import com.teamofsilicons.beetle.net.Api
import com.teamofsilicons.beetle.net.ApiError
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.json.jsonObject
import java.security.MessageDigest
import java.security.SecureRandom

// ---------- signing in ----------

/**
 * Signing in goes through Beetle, which signs the phone in with Silicon Accounts as it does a
 * browser (so the sign-in carries Silicon DM and Ring), then hands a one-time code back to this app
 * at com.teamofsilicons.beetle://signed-in. Only this app holds the secret the code is redeemed with.
 */
object SignInFlow {
    private fun prefs(c: Context) = c.getSharedPreferences("beetle-signin", Context.MODE_PRIVATE)

    /**
     * Signs in, beside the accounts that are here already: Silicon Accounts asks which one. [want] is the one that should come
     * back. Also signs in once more, for an app the sign-in before did not have: what is written stays (data/Accounts.kt).
     * [then]: what is open afterwards (org/Start.kt).
     */
    fun start(activity: Context, want: String? = null, then: String? = null) {
        val here = Beetle.accounts
        if (here.full && here.of(want) == null) { Told.say(FULL); return }
        val bytes = ByteArray(32).also { SecureRandom().nextBytes(it) }
        val verifier = Base64.encodeToString(bytes, Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP)
        val challenge = Base64.encodeToString(MessageDigest.getInstance("SHA-256").digest(verifier.toByteArray()), Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP)
        prefs(activity).edit(commit = true) { putString("verifier", verifier); putString("want", want); putString("then", then) }
        // Beetle sends the browser back to this app (its package is the link's scheme) with a one-time code.
        val more = (if (here.all.value.isEmpty()) "" else "&add=1") + if (want.isNullOrBlank()) "" else "&want=${Uri.encode(want)}"
        val url = Uri.parse("${Beetle.api.base}/auth/app?challenge=$challenge&app=${Uri.encode(activity.packageName)}$more")
        val tab = CustomTabsIntent.Builder().setShowTitle(true).build()
        if (activity !is Activity) tab.intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        runCatching { tab.launchUrl(activity, url) }
            .onFailure { runCatching { activity.startActivity(Intent(Intent.ACTION_VIEW, url).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } }
    }

    /** Once more, for the account on screen: it has to ask for something its sign-in didn't have. */
    fun again(activity: Context) = start(activity, Beetle.seat.id.ifBlank { null })

    /** What a sign-in came to: whose it is and what opens in it, or what went wrong. */
    class Came(val seat: Seat? = null, val then: String? = null, val problem: String? = null)

    /** Back from Silicon Accounts: the account that came is on screen from here on. */
    suspend fun finish(context: Context, code: String): Came {
        val verifier = prefs(context).getString("verifier", null) ?: return Came(problem = "That sign-in was started somewhere else. Try again.")
        val want = prefs(context).getString("want", null)
        val then = prefs(context).getString("then", null)
        return try {
            val seat = Beetle.accounts.redeem(code, verifier) ?: return Came(problem = "Beetle didn’t sign you in. Try again.")
            Beetle.front.show(seat)
            // Silicon Accounts can't be told which one: they may have picked another. It is here now, and that is said.
            val other = want != null && Beetle.accounts.of(want) !== seat
            if (other) Told.say("You signed in as ${bare(seat.id)}, not ${bare(want)}.", "Try again") { start(context.applicationContext, want, then) }
            Came(seat, then.takeIf { !other })
        } catch (e: ApiError) {
            Came(problem = e.saying)
        } finally {
            prefs(context).edit(commit = true) { remove("verifier"); remove("want"); remove("then") }
        }
    }

    const val FULL = "Ten accounts fit on one device. Sign out of one first."
}

/** An id as it is said: without what kind it is. */
fun bare(id: String?): String = id.orEmpty().removePrefix("c:").removePrefix("si:")

@Composable
private fun UpdateBanner() {
    val model = androidx.lifecycle.viewmodel.compose.viewModel<RootModel>()
    val release = model.update ?: return
    val context = LocalContext.current
    val now = Updater.now
    val coming = now as? Updater.Now.Getting
    // One press: it comes, and Android asks whether to put it in.
    Column(Modifier.fillMaxWidth().clip(Shapes.container).background(Ui.accentSubtle)) {
        Row(Modifier.fillMaxWidth().padding(start = 14.dp, top = 8.dp, bottom = 8.dp, end = if (coming != null) 8.dp else 4.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f).padding(end = 8.dp)) {
                Text("Beetle ${release.name} is available", style = Type.label.copy(color = Ui.accentStrong))
                if (now is Updater.Now.Failed) Text(now.why, style = Type.tiny.copy(color = Ui.accentStrong))
            }
            Button(Updater.word(now), { Updater.start(context, release) }, look = Look.Accent, enabled = coming == null)
            if (coming == null) IconButton(Ph.X, model::putUpdateAway, tint = Ui.accentStrong, label = "Put away. It stays in Settings")
        }
        if (coming != null) Box(Modifier.fillMaxWidth(coming.part ?: 0.02f).height(3.dp).background(Ui.accent))
    }
}

/** The call this phone is on, on every page but its own: back to it with a tap. */
@Composable
fun CallBar() {
    val ui = Beetle.calls.now.collectAsState().value?.takeIf { !it.over } ?: return
    val context = LocalContext.current
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(ui.answeredAt) { while (ui.answeredAt != null) { now = System.currentTimeMillis(); delay(1_000) } }
    val clock = ui.answeredAt?.takeIf { ui.phase == Phase.On && ui.joined }?.let { When.duration(now - it) }
    Row(
        Modifier.padding(horizontal = 14.dp, vertical = 4.dp).fillMaxWidth().clip(Shapes.container).background(Ui.green.tint)
            .clickable(role = Role.Button, onClickLabel = "Back to the call") { context.startActivity(CallActivity.show(context)) }.heightIn(min = 48.dp).padding(horizontal = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        PhIcon(PhFill.Phone, size = 16.dp, tint = Ui.green.fill, fill = true)
        Text(ui.title, style = Type.label, modifier = Modifier.weight(1f).padding(horizontal = 10.dp), maxLines = 1, overflow = TextOverflow.Ellipsis)
        Text(clock ?: ui.words, style = Type.small, maxLines = 1)
        PhIcon(Ph.CaretRight, size = 14.dp, tint = Ui.secondary, modifier = Modifier.padding(start = 8.dp))
    }
}

/** A call goes on in this group without the carbon: at the top of its chat, to come onto it. */
@Composable
fun CallGoingBar(call: GroupCall, onJoin: () -> Unit) {
    Row(
        Modifier.padding(horizontal = 14.dp, vertical = 4.dp).fillMaxWidth().clip(Shapes.container).background(Ui.green.tint).padding(start = 14.dp, top = 6.dp, bottom = 6.dp, end = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        PhIcon(if (call.video == true) Ph.VideoCamera else PhFill.Phone, size = 16.dp, tint = Ui.green.ink, fill = call.video != true)
        Text(call.words, style = Type.label, modifier = Modifier.weight(1f).padding(horizontal = 10.dp), maxLines = 2, overflow = TextOverflow.Ellipsis)
        Button("Join", onJoin, look = Look.Secondary)
    }
}

/** A call they are on, on another of their devices: moved to this phone with a tap. Or on this one, cut off as Beetle closed: gone back to. */
@Composable
private fun AwayCallBar() {
    val c = Beetle.calls.away.collectAsState(null).value ?: return
    val context = LocalContext.current
    Row(
        Modifier.padding(horizontal = 14.dp, vertical = 4.dp).fillMaxWidth().clip(Shapes.container).background(Ui.green.tint).padding(start = 14.dp, top = 6.dp, bottom = 6.dp, end = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        val here = isHere(c, Beetle.prefs.callClient)
        PhIcon(PhFill.Phone, size = 16.dp, tint = Ui.green.fill, fill = true)
        Text(listOfNotNull(onCallWords(c, here), Beetle.accounts.of(c.account)?.takeIf { it !== Beetle.seat }?.label).joinToString(" · "), style = Type.label, modifier = Modifier.weight(1f).padding(horizontal = 10.dp), maxLines = 2, overflow = TextOverflow.Ellipsis)
        Button(if (here) "Go back" else "Move here", { Calls.move(context, c) }, look = Look.Secondary)
    }
}

@Composable
fun SignInScreen(busy: Boolean, problem: String?, onSignIn: () -> Unit) {
    Column(Modifier.fillMaxSize().background(Ui.background).systemBarsPadding().padding(24.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        UpdateBanner()
        Spacer(Modifier.weight(1f))
        Image(painterResource(R.drawable.beetle_mark), contentDescription = null, modifier = Modifier.size(132.dp))
        Spacer(Modifier.height(20.dp))
        Text("Beetle", style = Type.display)
        Spacer(Modifier.height(8.dp))
        Text("Your silicons, and everyone you talk to.", style = Type.body.copy(color = Ui.secondary), textAlign = TextAlign.Center)
        Spacer(Modifier.weight(1f))
        if (problem != null) {
            Text(problem, style = Type.small.copy(color = Ui.danger), textAlign = TextAlign.Center, modifier = Modifier.padding(bottom = 12.dp))
        }
        Button("Sign in with Silicon Accounts", onSignIn, Modifier.fillMaxWidth(), look = Look.Primary, big = true, busy = busy)
        Spacer(Modifier.height(10.dp))
        Text("Signing in for the first time makes your account.", style = Type.tiny, textAlign = TextAlign.Center)
    }
}

// ---------- the list of chats ----------

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ChatsScreen(nav: Nav, beside: Boolean = false) {
    val repo = Beetle.repo
    val rail by repo.rail.collectAsState()
    val me by repo.me.collectAsState()
    val invitations by repo.invitations.collectAsState()
    val home by repo.home.collectAsState()
    val silicons by repo.silicons.collectAsState()
    val scope = rememberCoroutineScope()
    var refreshing by remember { mutableStateOf(false) }
    var filter by remember { mutableStateOf("") }
    val context = LocalContext.current
    // The chat pressed and held (its key): what can be done with it from the list.
    var held by remember { mutableStateOf<String?>(null) }
    var creating by remember { mutableStateOf(false) }
    var hidden by remember { mutableStateOf(false) }
    val asks by com.teamofsilicons.beetle.data.SiliconAsks.now.collectAsState()
    val waiting = invitations.size + asks.waiting.size
    var requests by remember(waiting == 0) { mutableStateOf(false) }
    var searching by remember { mutableStateOf(false) }
    val list = rememberLazyListState()
    val noHome = remember(me, home, silicons) { repo.noHome() }
    // Esc closed a chat: the list has the focus, on that chat. The arrows go on from there.
    val closed = remember { FocusRequester() }
    LaunchedEffect(nav.closed, nav.top) {
        val key = nav.closed ?: return@LaunchedEffect
        if (nav.top != Screen.Chats) return@LaunchedEffect
        androidx.compose.runtime.withFrameNanos { }
        val at = list.layoutInfo
        if (at.visibleItemsInfo.none { it.key == key }) {
            // (What may stand over the chats: a few rows, none of them counted here.)
            rail.items.indexOfFirst { it.key == key }.takeIf { it >= 0 }?.let { list.scrollToItem(it) }
            androidx.compose.runtime.withFrameNanos { }
        }
        runCatching { closed.requestFocus() }
    }
    val shown = remember(rail, filter) {
        val q = filter.trim().lowercase()
        if (q.isEmpty()) rail.items else rail.items.filter { it.title.lowercase().contains(q) || (it.id ?: "").lowercase().contains(q) }
    }

    val pins = remember(rail.items) { rail.items.takeWhile { it.pin != null }.map { it.key } }
    val drag = remember(pins, filter) { PinDrag() }
    var reordering by remember(pins.size > 1) { mutableStateOf(false) }
    val focus = androidx.compose.ui.platform.LocalFocusManager.current
    fun closeSearch() { if (searching) focus.clearFocus(); filter = ""; searching = false }
    BackHandler(searching || reordering) { closeSearch(); reordering = false }
    fun move(key: String, target: String) { repo.pin(key, true, target) }
    // (Before there is a Home nothing is left of anything: the page says what to begin with.)
    val foot = me?.seesHome == true && !noHome && !searching && !reordering
    val rows = rememberAccounts()
    val sheets = rememberAccountSheets()
    val apart = rows.size > 1 || me?.org != null
    val invited = Beetle.accounts.device.collectAsState().value?.invites.orEmpty().let { l -> when (l.size) { 0 -> null; 1 -> "${l[0].title} invited you" to Screen.Invited(l[0].id); else -> "${l.size} invitations" to Screen.YourOrgs } }
    val acts = AccountActs(
        open = sheets::open, about = { nav.settings(SettingsPart.Account) }, add = { nav.go(Screen.AddAccount) }, settings = { nav.go(Screen.Settings) },
        signOut = sheets.out::ask, signOutAll = sheets.out::askAll.takeIf { rows.count { it.state == "ok" } > 1 },
        invited = invited?.let { (words, to) -> words to { nav.go(to) } },
        orgSettings = { nav.settings(SettingsPart.Org) }.takeIf { me?.org != null },
        mute = sheets::mute.takeIf { apart && rows.firstOrNull()?.muted == false }, unmute = sheets::unmute.takeIf { apart && rows.firstOrNull()?.muted == true },
    )

    // What is hung up here on a day that is celebrated (today/).
    val day = Today.now
    val look = day.now?.look
    if (!beside) androidx.lifecycle.compose.LifecycleStartEffect(day, rail.loaded) { day.looks(rail.loaded); onStopOrDispose { day.looks(false) } }
    val still = remember { com.teamofsilicons.beetle.ui.chat.reducedMotion(context) }
    val opening = remember(look) { day.opens() }
    var hello by remember(look) { mutableStateOf<String?>(null) }
    LaunchedEffect(opening) {
        if (opening == null) return@LaunchedEffect
        // A moment later, when the page beside the list is there too: where the picture is on screen, it says it already.
        kotlinx.coroutines.delay(350)
        if (day.shown == 0 && day.row == null) { hello = opening.words.ifBlank { null }; kotlinx.coroutines.delay(5_000); hello = null }
    }
    LaunchedEffect(day.shown > 0 || day.row != null) { if (day.shown > 0 || day.row != null) hello = null }

    Column(Modifier.fillMaxSize().background(Ui.canvas)) {
        Box {
        look?.pictures?.garland?.let { Garland(it, comes = opening != null && !still, Modifier.windowInsetsPadding(WindowInsets.statusBars)) }
        Column(Modifier.fillMaxWidth().windowInsetsPadding(WindowInsets.statusBars).padding(top = 2.dp)) {
            if (reordering) Row(Modifier.padding(start = 18.dp, end = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                Text("Reorder pins", style = Type.title, modifier = Modifier.weight(1f))
                Button("Done", { reordering = false }, look = Look.Ghost)
            } else ChatsTop(
                rows, me?.org?.title, acts, hidden = { hidden = true }.takeIf { rail.hidden.isNotEmpty() },
                settings = { com.teamofsilicons.beetle.count.Count.control("settings.open"); nav.go(Screen.Settings) }, new = { com.teamofsilicons.beetle.count.Count.control("list.new"); creating = true }.takeIf { rail.dm || me?.makes == true || me?.asks == true },
                hello = hello, beside = beside,
            )
            // Always there: pressed, one writes right in it.
            if (!reordering) Row(Modifier.padding(start = 8.dp, end = if (searching) 0.dp else 8.dp, top = 2.dp, bottom = 2.dp), verticalAlignment = Alignment.CenterVertically) {
                Field(filter, { filter = it }, "Search", Modifier.weight(1f).onFocusChanged { f ->
                    if (f.isFocused && !searching) { com.teamofsilicons.beetle.count.Count.control("list.search"); searching = true }
                    else if (!f.isFocused && filter.isEmpty()) searching = false
                }, icon = Ph.MagnifyingGlass)
                if (searching) IconButton(Ph.X, ::closeSearch, size = 48.dp, glyph = 20.dp, label = "Close search")
            }
        }
        if (opening != null && !still) Bits(opening, Modifier.windowInsetsPadding(WindowInsets.statusBars))
        }
        Box(Modifier.padding(horizontal = 14.dp)) { UpdateBanner() }
        CallBar()
        AwayCallBar()
        PullToRefreshBox(isRefreshing = refreshing, onRefresh = {
            refreshing = true
            scope.launch { com.teamofsilicons.beetle.data.SiliconAsks.load(); repo.loadRail(); repo.loadHome(); refreshing = false }
        }, modifier = Modifier.weight(1f)) {
            LazyColumn(Modifier.fillMaxSize(), state = list, contentPadding = PaddingValues(bottom = if (foot) 24.dp else 24.dp + WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding())) {
                // Keep the top anchored when requests arrive above the first chat.
                item("top") { Spacer(Modifier.height(4.dp)) }
                // (With no chats it stands on the page that says what to begin with.)
                if (!beside && !searching && !reordering && rail.items.isNotEmpty()) day.row?.let { x -> item("today") { DayRow(x, over = day.over) } }
                // Chats with people, and no silicon of their own yet.
                if (noHome && me?.makes == true && rail.items.isNotEmpty() && !reordering && !searching) item("first") {
                    Row(
                        Modifier.padding(horizontal = 14.dp, vertical = 8.dp).fillMaxWidth().clip(Shapes.container).background(Ui.accentSubtle).clickable { nav.go(Screen.NewSilicon(visit = System.nanoTime())) }.padding(14.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        PhIcon(Ph.Sparkle, size = 22.dp, tint = Ui.accent)
                        Spacer(Modifier.width(12.dp))
                        Column(Modifier.weight(1f)) {
                            Text(me?.org?.let { "Make ${it.title}’s first silicon" } ?: "Make your first silicon", style = Type.label.copy(color = Ui.accentStrong))
                            Text(WHAT_IS_IT, style = Type.small.copy(color = Ui.accentStrong))
                        }
                        PhIcon(Ph.CaretRight, size = 16.dp, tint = Ui.accent, modifier = Modifier.padding(start = 8.dp))
                    }
                }
                if ((waiting > 0 || asks.blocked.isNotEmpty()) && !searching && !reordering) item("requests") {
                    ListRow("Requests", chevron = true, onClick = { requests = true },
                        leading = { Box(Modifier.width(48.dp), contentAlignment = Alignment.Center) { PhIcon(Ph.UserPlus, size = 22.dp, tint = Ui.soft) } },
                        trailing = if (waiting > 0) ({ UnreadCount(waiting) }) else null)
                }
                items(if (reordering) shown.take(pins.size) else shown, key = { it.key }) { item ->
                    val key = item.key
                    val dragging = drag.key == key
                    val open = beside && nav.stack.getOrNull(1) == Screen.Chat(key)
                    Row(
                        Modifier.fillMaxWidth().zIndex(if (dragging) 1f else 0f)
                            .then(if (dragging) Modifier.graphicsLayer { translationY = drag.distance; alpha = 0.8f } else Modifier)
                            .padding(horizontal = 8.dp).clip(Shapes.control)
                            .background(if (dragging || drag.target == key) Ui.accentSubtle else if (open) Ui.pressed else Color.Transparent)
                            .semantics { if (beside) selected = open },
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Box(Modifier.weight(1f).then(if (nav.closed == key) Modifier.focusRequester(closed) else Modifier)) {
                            ChatRow(item, small = beside, ground = if (open) Ui.pressed else Ui.canvas, onLong = { Feel.tick(context); held = key }) {
                                // Beside an open chat, another one takes its place.
                                if (reordering) held = key else if (beside && !item.unfinished) nav.openChat(key) else nav.openSilicon(key, item.unfinished)
                            }
                        }
                        if (reordering) {
                            IconButton(Ph.DotsSixVertical, { held = key }, tint = Ui.textMuted, label = "Reorder " + item.title,
                                modifier = Modifier.pointerInput(key, drag) {
                                    detectDragGestures(
                                        onDragStart = { drag.key = key; Feel.tick(context) },
                                        onDragCancel = drag::reset,
                                        onDragEnd = {
                                            drag.target?.takeIf { it != key }?.let { move(key, it) }
                                            drag.reset()
                                        },
                                    ) { change, delta ->
                                        change.consume()
                                        drag.distance += delta.y
                                        val visible = list.layoutInfo.visibleItemsInfo
                                        val source = visible.firstOrNull { it.key == key } ?: return@detectDragGestures
                                        val center = source.offset + source.size / 2 + drag.distance
                                        drag.target = visible.filter { it.key in pins }.minByOrNull {
                                            kotlin.math.abs(it.offset + it.size / 2 - center)
                                        }?.key as? String
                                    }
                                },
                            )
                        }
                    }
                }
                if (rail.loaded && rail.items.isEmpty()) item("empty") {
                    if (beside) Text("No chats yet", style = Type.small, modifier = Modifier.padding(18.dp)) else FirstThing(nav, rail.dm, Modifier.padding(top = 48.dp), day = day.row.takeIf { !day.over })
                }
                rail.error?.let { err -> item("err") { Text(err, style = Type.small.copy(color = Ui.warning), modifier = Modifier.padding(18.dp)) } }
            }
        }
        // What is left of their AI accounts; not over the keyboard. A guest has no Home here.
        // One small card at a time, part of the page, and only while nothing else is being done here.
        if (!searching && !reordering && rail.loaded) Column(if (foot) Modifier else Modifier.navigationBarsPadding()) {
            val card = com.teamofsilicons.beetle.trust.Trust.now.now?.let { it.coming != null || it.remind != null } == true
            if (card) com.teamofsilicons.beetle.trust.TrustCard() else com.teamofsilicons.beetle.count.CountCard(seen = nav.top == Screen.Chats || beside)
        }
        if (foot) UsageFoot(home) { Feel.tap(); nav.settings(SettingsPart.Home) }
    }
    AccountSheets(sheets)
    if (requests) Sheet({ requests = false }, title = "Requests", own = true) {
        LazyColumn {
            items(asks.waiting, key = { it.id }) { a -> SiliconAskRow(a) { requests = false; nav.go(Screen.SiliconAsk(a.id)) } }
            items(invitations, key = { it.kind + it.id }) { inv ->
                val cid = inv.cid?.takeIf { inv.kind == "request" && it.isNotBlank() }
                if (cid == null) InvitationRow(inv) else RequestRow(inv) { requests = false; nav.openChat("c:$cid") }
            }
            items(asks.blocked, key = { "blocked:" + it.id }) { SiliconAskBlocked(it) }
        }
    }
    if (creating) Sheet({ creating = false }) {
        if (rail.dm) {
            SheetItem(Ph.ChatCircle, "New chat") { creating = false; com.teamofsilicons.beetle.count.Count.control("list.new_chat"); nav.go(Screen.NewChat) }
            SheetItem(Ph.UsersThree, "New group") { creating = false; com.teamofsilicons.beetle.count.Count.control("list.new_group"); nav.go(Screen.NewGroup) }
        }
        if (me?.makes == true || me?.asks == true) SheetItem(Ph.Sparkle, if (me?.makes == true) "New silicon" else "Ask for a silicon") {
            creating = false
            nav.go(Screen.NewSilicon(visit = System.nanoTime()))
        }
    }
    if (hidden) Sheet({ hidden = false }, title = "Hidden chats", own = true) {
        val pending by Beetle.drafts.pending.collectAsState()
        if (rail.hidden.isEmpty()) Text("No hidden chats", style = Type.small, modifier = Modifier.padding(20.dp))
        LazyColumn {
            items(rail.hidden, key = { it.key }) { item ->
                ListRow(item.title.ifBlank { item.id ?: "Chat" }, detail = item.draftText(pending)?.let { "Draft · $it" },
                    leading = { Avatar(item.who, group = item.isGroup) },
                    trailing = { Button("Restore", { repo.hide(item.key, false) }, look = Look.Accent) })
            }
        }
    }
    rail.items.firstOrNull { it.key == held }?.let { item ->
        Sheet({ held = null }, title = item.title.ifBlank { item.id ?: "Chat" }) {
            val pinned = item.pin != null
            SheetItem(if (pinned) Ph.PushPinSlash else Ph.PushPin, if (pinned) "Unpin" else "Pin to top") {
                held = null
                repo.pin(item.key, !pinned)
            }
            if (pinned) {
                val at = pins.indexOf(item.key)
                if (pins.size > 1 && !reordering) SheetItem(Ph.DotsSixVertical, "Reorder pins") {
                    held = null
                    closeSearch()
                    reordering = true
                    scope.launch { list.scrollToItem(0) }
                }
                pins.getOrNull(at - 1)?.let { above -> SheetItem(Ph.ArrowUp, "Move up") { held = null; move(item.key, above) } }
                pins.getOrNull(at + 1)?.let { below -> SheetItem(Ph.ArrowDown, "Move down") { held = null; move(item.key, below) } }
            }
            SheetItem(if (item.muted) Ph.Bell else Ph.BellSlash, if (item.muted) "Unmute" else "Mute", if (item.muted) null else "No notifications for this chat") {
                held = null
                repo.mute(item.key, !item.muted)
            }
            SheetItem(Ph.EyeSlash, "Hide from Beetle", "Restore it from Hidden chats") {
                held = null
                repo.hide(item.key, true)
            }
            if (!item.unfinished) SheetItem(Ph.Info, if (item.isSilicon) "About this silicon" else "About this chat") { held = null; nav.go(Screen.Info(item.key)) }
        }
    }
}

private class PinDrag {
    var key by mutableStateOf<String?>(null)
    var target by mutableStateOf<String?>(null)
    var distance by mutableStateOf(0f)
    fun reset() { key = null; target = null; distance = 0f }
}

private fun stateTone(state: String?): Color? = when (state) {
    "running" -> Ui.green.fill
    "starting", "paused" -> Ui.amber.fill
    "crashed", "error", "failed" -> Ui.danger
    else -> null
}

/** On a silicon's face: whether it runs, and blue while it is at work, whoever it is for. Drawn again by itself, not with its row. */
@Composable
private fun StateDot(item: RailItem, modifier: Modifier, ground: Color = Ui.canvas) {
    val doing = doingOf(item.handle, item.state)
    val tone = stateTone(item.state) ?: return
    Box(modifier.size(14.dp).clip(CircleShape).background(ground).padding(2.5.dp).then(if (doing != null) Modifier.semantics { contentDescription = doing.say } else Modifier)) {
        if (doing != null) WorkDot(Modifier.fillMaxSize()) else Box(Modifier.fillMaxSize().clip(CircleShape).background(tone))
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
fun ChatRow(item: RailItem, small: Boolean = false, ground: Color = LocalGround.current, onLong: (() -> Unit)? = null, onClick: () -> Unit) {
    val pending by Beetle.drafts.pending.collectAsState()
    val draft = item.draftText(pending)
    val going = if (item.isGroup) Beetle.calls.open.collectAsState().value.any { it.key == item.key } else false
    Row(
        Modifier.fillMaxWidth().combinedClickable(onClick = onClick, onLongClickLabel = if (onLong != null) "More" else null, onLongClick = onLong).heightIn(min = 50.dp).padding(horizontal = 8.dp, vertical = if (small) 6.dp else 7.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box {
            Avatar(item.who, size = if (small) 36.dp else 44.dp, group = item.isGroup, modifier = Modifier.sharedFace(item.key))
            if (item.isSilicon) StateDot(item, Modifier.align(Alignment.BottomEnd), ground)
        }
        Spacer(Modifier.width(12.dp))
        val loud = item.unread > 0 && !item.muted && !item.blocked
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically) {
                    Text(item.title.ifBlank { item.id ?: "Chat" }, style = Type.label.copy(fontWeight = FontWeight(if (loud) 650 else 550)), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                    if (going) PhIcon(PhFill.Phone, size = 14.dp, tint = Ui.green.ink, fill = true, modifier = Modifier.padding(start = 5.dp).semantics { contentDescription = "On a call" })
                    if (item.pin != null) PhIcon(Ph.PushPin, size = 14.dp, tint = Ui.soft, modifier = Modifier.padding(start = 5.dp).semantics { contentDescription = "Pinned" })
                    if (item.muted) PhIcon(Ph.BellSlash, size = 13.dp, tint = Ui.faint, modifier = Modifier.padding(start = 5.dp).semantics { contentDescription = "Muted" })
                }
                item.last?.at?.let { at ->
                    Text(When.short(at), style = Type.tiny.copy(fontSize = 12.sp, color = if (ground == Ui.pressed) Ui.secondary else if (loud) Ui.accent else Ui.textMuted), maxLines = 1)
                }
            }
            val last = item.last
            val words = when {
                item.blocked -> "Blocked"
                draft != null -> draft
                item.unfinished -> "Not deployed yet"
                last == null -> if (item.isSilicon) (item.id ?: "") else ""
                last.mine -> "You: ${last.text}"
                item.isGroup && last.from != null -> "${last.from.name.substringBefore(' ')}: ${last.text}"
                else -> last.text
            }
            if (words.isNotBlank() || item.unread > 0 || item.asksAnswer()) {
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    val preview = buildAnnotatedString {
                        if (draft != null) withStyle(SpanStyle(color = Ui.accentStrong, fontWeight = FontWeight.SemiBold)) {
                            append("Draft · ")
                        }
                        append(words)
                    }
                    Row(Modifier.weight(1f)) {
                        if (draft == null && last?.call != null) PhIcon(Ph.PhoneX, size = 14.dp, tint = Ui.coral.ink, modifier = Modifier.padding(top = 2.dp, end = 5.dp))
                        Text(preview, style = Type.small.copy(color = if (loud) Ui.ink else if (ground == Ui.pressed) Ui.secondary else Ui.textMuted), maxLines = if (small) 1 else 2, overflow = TextOverflow.Ellipsis)
                    }
                    if (item.blocked) Unit
                    else if (item.unread > 0) UnreadCount(item.unread, item.muted)
                    else if (item.asksAnswer()) Text("New", style = Type.tiny.copy(color = Ui.accent, fontWeight = FontWeight(600)))
                }
            }
        }
    }
}

@Composable
fun UnreadCount(count: Int, muted: Boolean = false) {
    Box(
        Modifier.clip(Shapes.avatar).background(if (muted) Ui.borderStrong else Ui.accent)
            .sizeIn(minWidth = 20.dp, minHeight = 20.dp).padding(horizontal = 5.dp, vertical = 1.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(if (count > 99) "99+" else "$count", style = Type.tiny.copy(color = Color.White, fontWeight = FontWeight(600)), maxLines = 1)
    }
}

/** Someone who is not in the contacts wrote: their chat opens to be read first, and says nothing to them. */
@Composable
private fun RequestRow(inv: Invitation, onOpen: () -> Unit) {
    val sender = inv.with ?: inv.by ?: Who(name = inv.title)
    Row(Modifier.fillMaxWidth().clickable(onClick = onOpen).padding(horizontal = 18.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
        Avatar(sender, size = 44.dp)
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(inv.title.ifBlank { sender.label }, style = Type.label, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f).padding(end = 10.dp))
                (inv.previewAt ?: inv.at)?.let { Text(When.short(it), style = Type.tiny.copy(fontSize = 12.sp, color = Ui.textMuted), maxLines = 1) }
            }
            Row {
                Text(inv.preview.orEmpty().ifBlank { sender.id }, style = Type.small, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f).padding(end = 10.dp))
                if (inv.unread > 0) UnreadCount(inv.unread)
            }
        }
    }
}

@Composable
private fun InvitationRow(inv: Invitation) {
    val context = LocalContext.current.applicationContext
    var busy by remember { mutableStateOf(false) }
    fun answer(a: String) {
        if (busy) return
        busy = true
        // Accepting removes this row. Finish refreshing the chat list even after it leaves composition.
        Beetle.scope.launch {
            try {
                Beetle.api.post("/api/chat-invitations/${inv.kind}/${Api.enc(inv.id)}/$a")
                Beetle.repo.loadRail()
            } catch (e: ApiError) {
                Toast.makeText(context, e.saying, Toast.LENGTH_SHORT).show()
            }
            busy = false
        }
    }
    if (inv.kind == "request") {
        val sender = inv.with ?: inv.by ?: Who(name = inv.title)
        val message = inv.requestMessage
        Column(Modifier.fillMaxWidth().padding(horizontal = 18.dp, vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Avatar(sender, size = 44.dp)
                Spacer(Modifier.width(12.dp))
                Column(Modifier.weight(1f)) {
                    val name = sender.name.ifBlank { inv.title.ifBlank { sender.id } }
                    Row(verticalAlignment = Alignment.CenterVertically) { Text(name, style = Type.label, modifier = Modifier.weight(1f, fill = false)); if (com.teamofsilicons.beetle.trust.aiOf(sender)) com.teamofsilicons.beetle.trust.AiMark(Modifier.padding(start = 6.dp)) }
                    if (sender.id.isNotBlank() && sender.id != name) Text(sender.id, style = Type.small)
                }
            }
            Column(Modifier.fillMaxWidth().clip(Shapes.container).background(Ui.muted).padding(12.dp), verticalArrangement = Arrangement.spacedBy(5.dp)) {
                val label = if (inv.fromHistory) "Last message" else "Chat request"
                val at = When.exact(inv.previewAt ?: inv.at.takeUnless { inv.fromHistory })
                Text(if (at == null) label else "$label · $at", style = Type.tiny)
                // Plain text keeps links and attachment labels inert. The sheet scrolls through the whole message.
                if (message != null) Text(message, style = Type.body)
                else Text("No message was delivered with this request.", style = Type.small)
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button("Accept", { answer("accept") }, Modifier.weight(1f), look = Look.Accent, busy = busy)
                Button("Decline", { answer("decline") }, Modifier.weight(1f), look = Look.Secondary, enabled = !busy)
            }
        }
        return
    }
    Row(Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Avatar(inv.with ?: inv.by ?: Who(id = inv.id, name = inv.title), size = 44.dp, group = inv.kind == "group")
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text(inv.title, style = Type.label, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(inv.by?.let { "From ${it.label}" } ?: "An invitation", style = Type.small, maxLines = 1)
        }
        Button("Join", { answer("accept") }, look = Look.Accent, busy = busy)
        Spacer(Modifier.width(4.dp))
        IconButton(Ph.X, { answer("decline") }, tint = Ui.textMuted, label = "Decline", enabled = !busy)
    }
}

// ---------- a new chat ----------

@Composable
fun NewChatScreen(nav: Nav, group: Boolean = false) {
    val repo = Beetle.repo
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val picked = remember { mutableStateListOf<Who>() }
    var name by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    val rail by repo.rail.collectAsState()
    val me by repo.me.collectAsState()
    val mineSilicons = rail.items.filter { it.isSilicon }

    val body = newChatBody(picked, name, group)
    fun start() {
        if (body == null || busy) return
        // One of the carbon's own silicons here already has its chat.
        if (!group && picked.size == 1) mineSilicons.firstOrNull { it.id == picked[0].id }?.let { if (it.unfinished) nav.openSilicon(it.key, true) else nav.openChat(it.key); return }
        busy = true
        scope.launch {
            try {
                val chat = Beetle.api.post("/api/chats", body).jsonObject
                val cid = chat.str("id") ?: error("no chat")
                runCatching { Beetle.api.post("/api/rail", json("cid" to cid)) }
                repo.loadRail()
                nav.openChat("c:$cid")
            } catch (e: ApiError) {
                Toast.makeText(context, e.saying, Toast.LENGTH_LONG).show()
            } catch (e: Exception) {
                Toast.makeText(context, "That chat couldn’t be started.", Toast.LENGTH_SHORT).show()
            }
            busy = false
        }
    }

    Column(Modifier.fillMaxSize().background(Ui.background)) {
        TopBar(if (group) "New group" else "New chat", onBack = { nav.back() }) {
            Button(if (group) "Create" else "Start", { start() }, look = Look.Accent, enabled = body != null, busy = busy, modifier = Modifier.padding(end = 8.dp))
        }
        PeoplePicker(
            picked, Modifier.weight(1f), unfinished = true,
            above = {
                if (group || picked.size > 1) {
                    Field(name, { name = it }, if (picked.size > 1) "Group name (optional)" else "Group name", icon = Ph.UsersThree)
                    if (name.isNotBlank()) Text("People join when they accept.", style = Type.small)
                    Spacer(Modifier.height(10.dp))
                }
            },
            // Members have a Home here and make silicons; a guest talks to the ones they were invited to.
            first = if (!group && (me?.makes == true || me?.asks == true)) ({
                Row(Modifier.fillMaxWidth().clickable { nav.go(Screen.NewSilicon(visit = System.nanoTime())) }.padding(horizontal = 14.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.size(40.dp).clip(Shapes.avatar).background(Ui.muted), contentAlignment = Alignment.Center) { PhIcon(Ph.Plus, size = 18.dp, tint = Ui.soft) }
                    Spacer(Modifier.width(12.dp))
                    Text(if (me?.makes == true) "New silicon" else "Ask for a silicon", style = Type.label, modifier = Modifier.weight(1f))
                    PhIcon(Ph.CaretRight, size = 16.dp, tint = Ui.faint)
                }
            }) else null,
        )
    }
}

/**
 * Silicons and people to pick from, by name or id: for a new chat, and for a call that is on. [without]: not offered,
 * by their ids. [most]: how many can be picked. [unfinished]: silicons that are still being made are in it too.
 * [first]: before everybody else, while nothing is typed or picked.
 */
@Composable
fun PeoplePicker(
    picked: MutableList<Who>, modifier: Modifier = Modifier, without: Set<String> = emptySet(), most: Int = Int.MAX_VALUE, unfinished: Boolean = false,
    above: @Composable ColumnScope.() -> Unit = {}, first: (@Composable () -> Unit)? = null,
) {
    val rail by Beetle.repo.rail.collectAsState()
    var q by remember { mutableStateOf("") }
    var found by remember { mutableStateOf<List<Who>>(emptyList()) }
    LaunchedEffect(q) {
        delay(200)
        val v = q.trim()
        val people = runCatching { Beetle.api.get("/api/people/search?q=${Api.enc(v)}").decode<PeopleFound>().items }.getOrDefault(emptyList())
        val exact = if (Regex("^(c|si):[a-z0-9][a-z0-9_.-]{0,62}$").matches(v.lowercase())) runCatching { Beetle.api.get("/api/people/lookup?q=${Api.enc(v.lowercase())}").decode<Lookup>().account }.getOrNull() else null
        found = (listOfNotNull(exact) + people).distinctBy { it.id }.filter { !it.me }
    }
    val silicons = rail.items.filter { it.isSilicon && (unfinished || !it.unfinished) && it.id !in without }
    // (Not once more under those they know.)
    val others = found.filter { w -> w.id !in without && (q.isNotBlank() || silicons.none { it.id == w.id }) }
    fun select(who: Who) {
        if (picked.size >= most && picked.none { it.id == who.id }) return
        toggle(picked, who)
        if (q.isNotEmpty()) found = emptyList()
        q = ""
    }

    Column(modifier) {
        Column(Modifier.padding(horizontal = 14.dp, vertical = 10.dp)) {
            above()
            Field(q, { q = it }, "Name or id (c:ana, si:scout)", icon = Ph.MagnifyingGlass, keyboard = KeyboardOptions(imeAction = ImeAction.Search), actions = KeyboardActions())
            if (picked.isNotEmpty()) {
                Row(Modifier.padding(top = 10.dp).horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    picked.forEach { w ->
                        Row(Modifier.clip(Shapes.avatar).background(Ui.accentSubtle).clickable { picked.remove(w) }.padding(start = 4.dp, end = 10.dp, top = 4.dp, bottom = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                            Avatar(w, size = 22.dp)
                            Spacer(Modifier.width(6.dp))
                            Text(w.label.substringBefore(' '), style = Type.small.copy(color = Ui.accentStrong))
                            PhIcon(Ph.X, size = 12.dp, tint = Ui.accentStrong, modifier = Modifier.padding(start = 4.dp))
                        }
                    }
                }
            }
        }
        LazyColumn(Modifier.weight(1f).navigationBarsPadding()) {
            if (first != null && q.isBlank() && picked.isEmpty()) item("first") { first() }
            if (q.isBlank() && silicons.isNotEmpty()) {
                item { SectionLabel("Your silicons", Modifier.padding(start = 14.dp)) }
                items(silicons, key = { "s-" + it.key }) { s -> PersonRow(s.who, picked.any { it.id == s.id }) { select(s.who) } }
            }
            if (others.isNotEmpty()) item { SectionLabel(if (q.isBlank()) "People you know" else "Found", Modifier.padding(start = 14.dp)) }
            items(others, key = { "p-" + it.id }) { w -> PersonRow(w, picked.any { it.id == w.id }) { select(w) } }
        }
    }
}

private fun toggle(list: MutableList<Who>, w: Who) {
    val i = list.indexOfFirst { it.id == w.id }
    if (i >= 0) list.removeAt(i) else list.add(w)
}

@Composable
fun PersonRow(w: Who, on: Boolean, onClick: () -> Unit) {
    Row(Modifier.fillMaxWidth().clickable(onClick = onClick).padding(horizontal = 14.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Avatar(w, size = 40.dp)
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text(w.label, style = Type.label, maxLines = 1)
            Text(w.id, style = Type.small, maxLines = 1)
        }
        Box(Modifier.size(22.dp).clip(CircleShape).background(if (on) Ui.accent else Color.Transparent).border(1.5.dp, if (on) Ui.accent else Ui.borderStrong, CircleShape), contentAlignment = Alignment.Center) {
            if (on) PhIcon(Ph.Check, size = 13.dp, tint = Color.White)
        }
    }
}

@Suppress("unused")
private val keep = ContentScale.Crop
