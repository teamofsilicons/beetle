package com.teamofsilicons.beetle.home

import com.teamofsilicons.beetle.ui.LocalGround
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.layout.navigationBarsPadding
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.R
import com.teamofsilicons.beetle.data.HomeAccount
import com.teamofsilicons.beetle.data.HomeView
import com.teamofsilicons.beetle.data.Provider
import com.teamofsilicons.beetle.data.bool
import com.teamofsilicons.beetle.data.json
import com.teamofsilicons.beetle.data.str
import com.teamofsilicons.beetle.feel.Feel
import com.teamofsilicons.beetle.net.Api
import com.teamofsilicons.beetle.net.ApiError
import com.teamofsilicons.beetle.org.TELL_ONLY
import com.teamofsilicons.beetle.org.oneHome
import com.teamofsilicons.beetle.ui.AskSheet
import com.teamofsilicons.beetle.ui.Badge
import com.teamofsilicons.beetle.ui.Button
import com.teamofsilicons.beetle.ui.Card
import com.teamofsilicons.beetle.ui.Dots
import com.teamofsilicons.beetle.ui.Empty
import com.teamofsilicons.beetle.ui.Field
import com.teamofsilicons.beetle.ui.IconButton
import com.teamofsilicons.beetle.ui.ListRow
import com.teamofsilicons.beetle.ui.Look
import com.teamofsilicons.beetle.ui.MeterRow
import com.teamofsilicons.beetle.ui.Nav
import com.teamofsilicons.beetle.ui.Ph
import com.teamofsilicons.beetle.ui.PhIcon
import com.teamofsilicons.beetle.ui.Screen
import com.teamofsilicons.beetle.ui.SectionLabel
import com.teamofsilicons.beetle.ui.Shapes
import com.teamofsilicons.beetle.ui.Sheet
import com.teamofsilicons.beetle.ui.SheetItem
import com.teamofsilicons.beetle.ui.Told
import com.teamofsilicons.beetle.ui.Type
import com.teamofsilicons.beetle.ui.Ui
import com.teamofsilicons.beetle.ui.When
import com.teamofsilicons.beetle.settings.SettingsBar
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.json.jsonObject
import java.text.NumberFormat

// The carbon's Home on a phone: the AI accounts their silicons think with, what is left of each and when it starts
// over, and (one step away) which model does what. Everything the computer's Home does, in one column.

/** What a check of an account says: still looking, or its answer. */
private class Check(val ok: Boolean?, val text: String)

/** The Home as the first of the two steps to a first silicon: what it is called, what it is, and what goes on once an account is connected. */
class HomeFirst(val title: String, val text: String, val make: String, val onDone: () -> Unit)

/** [first]: nothing can think yet, so setting it up comes before a silicon. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HomeScreen(nav: Nav, first: HomeFirst? = null) {
    val scope = rememberCoroutineScope()
    val me by Beetle.repo.me.collectAsState()
    val home by Beetle.repo.home.collectAsState()
    val silicons by Beetle.repo.silicons.collectAsState()
    var problem by remember { mutableStateOf<String?>(null) }
    var refreshing by remember { mutableStateOf(false) }
    val checks = remember { mutableStateMapOf<String, Check>() }
    var fresh by remember { mutableStateOf<String?>(null) }
    var more by remember { mutableStateOf<Pair<Provider, HomeAccount>?>(null) }
    var naming by remember { mutableStateOf<HomeAccount?>(null) }
    var removing by remember { mutableStateOf<HomeAccount?>(null) }
    val org = me?.org
    val own = silicons.any { it.role != "guest" || org != null }
    // Who may only look sees the accounts, and what is left of them where that is for them too.
    val may = me?.can?.configure != false
    val whose = org?.let { "${it.title}’s silicons" } ?: "your silicons"

    suspend fun load(refresh: Boolean = false) {
        if (me?.seesHome == false && first == null) return
        try { Beetle.repo.readHome(refresh); problem = null } catch (e: ApiError) { problem = e.saying }
    }
    LaunchedEffect(Unit) {
        load()
        Connecting.resume(Beetle.repo.home.value)
        if (Beetle.repo.silicons.value.isEmpty()) Beetle.repo.loadSilicons()
        // Limits move while silicons work: read again each minute the page is open.
        while (true) { delay(60_000); if (Beetle.foreground && Connecting.now == null) load() }
    }

    fun connect(p: Provider, account: String?) {
        Feel.tap()
        if (!p.ready) { Told.say(p.message.ifBlank { "${p.name} isn’t installed on this Home yet." }); return }
        Connecting.start(p, account)
    }
    fun ping(a: HomeAccount) {
        checks[a.id] = Check(null, "Checking sign-in and limits…")
        scope.launch {
            checks[a.id] = try { Beetle.api.post("/api/home/accounts/${Api.enc(a.id)}/ping").jsonObject.let { Check(it.bool("ok"), it.str("message").orEmpty()) } } catch (e: ApiError) { Check(false, e.saying) }
        }
    }
    fun change(said: String?, ask: suspend () -> Unit) = scope.launch {
        try { ask(); if (said != null) Told.say(said) } catch (e: ApiError) { Told.say(e.saying) }
        load()
    }

    @Composable
    fun page(h: HomeView) {
        val with = h.providers.filter { it.accounts.isNotEmpty() }
        if (first != null) Column(Modifier.padding(start = 4.dp, end = 4.dp, top = 18.dp)) {
            Text(first.title, style = Type.heading, modifier = Modifier.semantics { heading() })
            Spacer(Modifier.height(6.dp))
            Text(first.text, style = Type.body.copy(color = Ui.secondary))
        } else if (with.isEmpty() && may) Column(Modifier.padding(start = 4.dp, end = 4.dp, top = 18.dp)) {
            Text("What should $whose think with?", style = Type.heading, modifier = Modifier.semantics { heading() })
            Spacer(Modifier.height(6.dp))
            Text("Connect an AI account you already pay for. One is enough to start. You sign in on its own page, right here.", style = Type.body.copy(color = Ui.secondary))
        } else if (with.isEmpty()) Empty(Ph.HouseSimple, "${org?.title ?: "Your"}${if (org != null) "’s" else ""} Home isn’t ready", "Ask an owner or admin.")
        if (org != null && first == null && may) Text("${oneHome(org.title)} $TELL_ONLY", style = Type.small, modifier = Modifier.padding(start = 4.dp, end = 4.dp, top = 14.dp))
        HomeWords.note(h, problem, me?.homeName ?: "your Home")?.let { (text, kind) -> Note(text, if (kind == HomeWords.Kind.Bad) Ui.coral else Ui.amber, Modifier.padding(top = 14.dp)) }
        with.forEach { p ->
            SectionLabel(p.name)
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) { p.accounts.forEach { a -> AccountCard(p, a, checks[a.id], fresh == a.id, h.usage && me?.can?.usage != false, { connect(p, a.id) }.takeIf { may }) { Feel.tap(); more = p to a } } }
        }
        if (with.isNotEmpty() && first == null) {
            SectionLabel("What they are for")
            Card { ListRow("Which model does what", detail = "The models each kind of work tries, and in which order", icon = Ph.Stack, chevron = true, divider = false) { nav.go(Screen.HomeModels) } }
        }
        if (may && with.isNotEmpty()) SectionLabel("Add an account") else Spacer(Modifier.height(18.dp))
        // Every provider there is: the ones everybody knows, then the ones that run many companies' models.
        val all = if (may) h.providers.filter { it.known } + h.providers.filter { !it.known } else emptyList()
        if (all.isNotEmpty()) Card {
            all.forEach { p ->
                ListRow(p.name, Modifier.alpha(if (p.ready) 1f else 0.55f), detail = HomeWords.about(p), divider = p != all.last(),
                    leading = { Box(Modifier.size(36.dp).clip(Shapes.control).background(Ui.muted), contentAlignment = Alignment.Center) { ProviderMark(p.id, 22.dp) } },
                    trailing = if (p.ready) ({ PhIcon(Ph.Plus, size = 18.dp, tint = Ui.accent) }) else null) { connect(p, null) }
            }
        }
        if (first == null && h.ready && !own && me?.makes == true) Button(org?.let { "Make ${it.title}’s first silicon" } ?: "Make your first silicon", { nav.go(Screen.NewSilicon(visit = System.nanoTime())) }, Modifier.fillMaxWidth().padding(top = 22.dp), look = Look.Accent, icon = Ph.Sparkle, big = true)
        if (with.isNotEmpty() && first == null && h.usage && me?.can?.usage != false) {
            Activity(h)
            When.clock(h.checkedAt).ifEmpty { null }?.let {
                Text("${if (h.live) "" else "Offline · "}Checked $it. Pull down to check again.", style = Type.tiny, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth().padding(top = 18.dp))
            }
        }
    }

    Column(Modifier.fillMaxSize().background(LocalGround.current)) {
        if (first == null) SettingsBar(org?.let { "${it.title}’s Home" } ?: "Home", nav)
        PullToRefreshBox(refreshing, { refreshing = true; scope.launch { load(refresh = true); refreshing = false } }, Modifier.weight(1f)) {
            PageBody {
                val h = home
                when {
                    me?.member == false -> Empty(Ph.HouseSimple, "No Home here", "You are a guest on this Beetle, so its AI accounts aren’t yours to change.")
                    me?.seesHome == false && first == null -> Empty(Ph.HouseSimple, "${org?.title ?: "This"}’s Home isn’t shown to you", "An owner or admin can change that.")
                    h != null -> page(h)
                    problem != null -> Empty(Ph.WifiSlash, "Can’t reach ${me?.homeName ?: "your Home"}", problem) { Button("Try again", { problem = null; scope.launch { load() } }, look = Look.Secondary) }
                    else -> Box(Modifier.fillMaxWidth().padding(60.dp), contentAlignment = Alignment.Center) { Dots() }
                }
            }
        }
        // In reach of the thumb, and off until something can think.
        if (first != null) Column(Modifier.fillMaxWidth().background(Ui.background)) {
            Box(Modifier.fillMaxWidth().height(1.dp).background(Ui.borderSubtle))
            Column(Modifier.fillMaxWidth().navigationBarsPadding().padding(horizontal = 18.dp, vertical = 12.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                val n = home?.accounts?.count { it.connected } ?: 0
                Text(if (n == 0) "Connect at least one." else if (n == 1) "1 account connected" else "$n accounts connected", style = Type.small.copy(color = if (n == 0) Ui.textMuted else Ui.success), modifier = Modifier.padding(bottom = 8.dp).semantics { liveRegion = LiveRegionMode.Polite })
                Button(first.make, { Feel.tap(); first.onDone() }, Modifier.fillMaxWidth(), big = true, enabled = home?.ready == true)
            }
        }
    }

    Connecting.now?.let { s ->
        ConnectSheet(s) { done ->
            val id = done.connected.orEmpty()
            Told.say("${done.provider.name} is connected.")
            checks.remove(id)
            fresh = id
            scope.launch { load(); delay(4_000); fresh = null }
        }
    }
    more?.let { (p, a) ->
        fun then(act: () -> Unit): () -> Unit = { more = null; act() }
        Sheet({ more = null }, title = a.name.ifBlank { p.name }) {
            if (a.connected) {
                SheetItem(Ph.CheckCircle, "Check that it works", onClick = then { ping(a) })
                SheetItem(Ph.ChatCircle, "Try it in a chat", onClick = then { nav.go(Screen.HomeTry(a.id)) })
            }
            SheetItem(Ph.Key, if (a.connected) "Sign in again" else "Sign in", onClick = then { connect(p, a.id) })
            SheetItem(Ph.PencilSimple, "Rename", onClick = then { naming = a })
            SheetItem(Ph.Trash, "Remove", danger = true, onClick = then { removing = a })
        }
    }
    naming?.let { a ->
        Sheet({ naming = null }, title = "Name this account") {
            var name by remember { mutableStateOf(a.name) }
            fun save() {
                val n = name.trim()
                if (n.isEmpty()) return
                naming = null
                if (n != a.name) change(null) { Beetle.api.patch("/api/home/accounts/${Api.enc(a.id)}", json("name" to n)) }
            }
            Column(Modifier.imePadding().padding(horizontal = 20.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                Field(name, { name = it.take(40) }, a.name.ifBlank { "Work, private…" }, keyboard = KeyboardOptions(imeAction = ImeAction.Done), actions = KeyboardActions(onDone = { save() }))
                Button("Save", ::save, Modifier.fillMaxWidth(), look = Look.Accent, big = true, enabled = name.isNotBlank())
            }
        }
    }
    removing?.let { a ->
        AskSheet(Ph.Trash, "Remove ${a.name} from ${org?.let { "${it.title}’s" } ?: "your"} Home?", HomeWords.removing(a, home, own, org?.title), "Remove it", onYes = {
            removing = null
            change("${a.name} was removed.") { Beetle.api.delete("/api/home/accounts/${Api.enc(a.id)}"); checks.remove(a.id) }
        }, onNo = { removing = null }, no = "Keep it")
    }
}

/** One account: what is left of each limit and when it starts over, and everything that can be done with it. */
@Composable
private fun AccountCard(p: Provider, a: HomeAccount, check: Check?, fresh: Boolean, usage: Boolean, onConnect: (() -> Unit)?, onMore: () -> Unit) {
    val name = a.name.ifBlank { p.name }
    Card(Modifier.then(if (fresh) Modifier.border(2.dp, Ui.green.fill, Shapes.container) else Modifier), padding = androidx.compose.foundation.layout.PaddingValues(start = 14.dp, top = 12.dp, end = 14.dp, bottom = 14.dp)) {
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Row(Modifier.weight(1f).semantics(mergeDescendants = true) {}, verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.clearAndSetSemantics { }) { UsageRings(a, p.id, 42.dp) }
                    Column(Modifier.weight(1f).padding(start = 12.dp)) {
                        Text(name, style = Type.label)
                        if (a.named && !a.plan.isNullOrBlank()) Text(a.plan, style = Type.small)
                    }
                    if (!a.connected) Badge("Signed out", Ui.amber)
                }
                if (onConnect != null) IconButton(Ph.DotsThree, onMore, size = 44.dp, tint = Ui.textMuted, label = "More for $name")
            }
            when {
                !a.connected -> if (onConnect != null) Button("Sign in", onConnect, Modifier.fillMaxWidth(), look = Look.Accent, big = true)
                !usage -> Unit
                a.meters.isEmpty() -> Text(if (a.error != null) "Usage can’t be read right now" else "No usage reported", style = Type.small)
                else -> a.meters.forEach { MeterRow(it) }
            }
            if (check != null) Row(Modifier.semantics { liveRegion = LiveRegionMode.Polite }, verticalAlignment = Alignment.CenterVertically) {
                val tone = if (check.ok == null) Ui.textMuted else if (check.ok) Ui.success else Ui.danger
                if (check.ok == null) Dots(dot = 4.dp) else PhIcon(if (check.ok) Ph.CheckCircle else Ph.WarningCircle, size = 18.dp, tint = tone)
                Text(check.text, style = Type.small.copy(color = tone), modifier = Modifier.weight(1f).padding(start = 8.dp))
                if (check.ok == false && onConnect != null) Button("Sign in again", onConnect, look = Look.Secondary)
            }
        }
    }
}

/** What the accounts did in the last day, hour by hour. */
@Composable
private fun Activity(h: HomeView) {
    val rows = h.providers.mapNotNull { p -> p.usage?.takeIf { p.accounts.isNotEmpty() || it.requests > 0 || it.failed > 0 }?.let { p to it } }
    if (rows.isEmpty()) return
    val most = maxOf(1, rows.maxOf { it.second.hours.maxOrNull() ?: 0 })
    val count = remember { NumberFormat.getIntegerInstance() }
    SectionLabel("The last 24 hours")
    Card {
        rows.forEach { (p, u) ->
            Column(Modifier.fillMaxWidth().padding(14.dp).semantics(mergeDescendants = true) {}) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    ProviderMark(p.id, 16.dp)
                    Text(p.name, style = Type.body, modifier = Modifier.weight(1f).padding(start = 8.dp))
                    Text(if (u.requests == 1) "1 request" else "${count.format(u.requests)} requests", style = Type.label)
                }
                Row(Modifier.fillMaxWidth().height(36.dp).padding(top = 8.dp), horizontalArrangement = Arrangement.spacedBy(2.dp), verticalAlignment = Alignment.Bottom) {
                    repeat(24) { i ->
                        val n = u.hours.getOrElse(i) { 0 }
                        Box(Modifier.weight(1f).height(maxOf(2f, 28f * n / most).dp).clip(RoundedCornerShape(1.5.dp)).background(if (n > 0) Ui.accent else Ui.muted))
                    }
                }
                Row(Modifier.padding(top = 6.dp)) {
                    Text("${short(u.tokens)} tokens", style = Type.tiny, modifier = Modifier.weight(1f))
                    if (u.failed > 0) Text("${count.format(u.failed)} failed", style = Type.tiny.copy(color = Ui.danger))
                }
            }
            if (p != rows.last().first) Box(Modifier.padding(start = 14.dp).fillMaxWidth().height(1.dp).background(Ui.borderSubtle))
        }
    }
}

/** 950, 12K, 3.4M. */
internal fun short(n: Long): String = when {
    n < 1_000 -> "$n"
    n < 1_000_000 -> "${n / 1_000}K"
    else -> { val m = n / 100_000; if (m % 10 == 0L || m >= 100) "${m / 10}M" else "${m / 10}.${m % 10}M" }
}
