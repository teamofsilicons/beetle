package com.teamofsilicons.beetle.settings

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.core.app.NotificationManagerCompat
import androidx.lifecycle.compose.LifecycleResumeEffect
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.BuildConfig
import com.teamofsilicons.beetle.data.Account
import com.teamofsilicons.beetle.data.Who
import com.teamofsilicons.beetle.feel.Feel
import com.teamofsilicons.beetle.home.HomeScreen
import com.teamofsilicons.beetle.home.HomeWords
import com.teamofsilicons.beetle.home.UsageRings
import com.teamofsilicons.beetle.home.PageBody
import com.teamofsilicons.beetle.home.accounts
import com.teamofsilicons.beetle.home.tightest
import com.teamofsilicons.beetle.home.usageWords
import com.teamofsilicons.beetle.open.Apps
import com.teamofsilicons.beetle.ui.Avatar
import com.teamofsilicons.beetle.ui.Card
import com.teamofsilicons.beetle.ui.Empty
import com.teamofsilicons.beetle.ui.Field
import com.teamofsilicons.beetle.ui.ListRow
import com.teamofsilicons.beetle.ui.Nav
import com.teamofsilicons.beetle.ui.Ph
import com.teamofsilicons.beetle.ui.PhIcon
import com.teamofsilicons.beetle.ui.Screen
import com.teamofsilicons.beetle.ui.SectionLabel
import com.teamofsilicons.beetle.ui.TopBar
import com.teamofsilicons.beetle.ui.Type
import com.teamofsilicons.beetle.ui.Ui
import kotlinx.coroutines.launch

/** A tablet or an unfolded phone: the sections stay beside the one that is open. The same width as the chats' (MainActivity.kt). */
@Composable
fun wide(): Boolean = LocalConfiguration.current.screenWidthDp >= 640

/** The bar of a page of Settings: no way back where the sections are beside it. */
@Composable
fun SettingsBar(title: String, nav: Nav, actions: @Composable RowScope.() -> Unit = {}) {
    val beside = wide() && nav.stack.getOrNull(1) == Screen.Settings && nav.stack.size <= 3
    TopBar(title, onBack = if (beside) null else ({ nav.back() }), actions = actions)
}

fun Account.asWho() = Who(id = id, name = name, pfp = pfpUrl, uuid = uuid, kind = "carbon")

/**
 * Settings: everything that can be set, section by section, with what is left of the AI accounts on top and a search
 * over all of it. [beside]: it took the chats' column, and the section that is open is next to it.
 */
@Composable
fun SettingsScreen(nav: Nav, beside: Boolean = false) {
    val me by Beetle.repo.me.collectAsState()
    var q by rememberSaveable { mutableStateOf("") }
    LaunchedEffect(Unit) {
        if (me?.member == true) launch { Beetle.repo.loadHome() }
        launch { Beetle.repo.loadSilicons() }
        launch { Beetle.computers.load() }
        launch { Apps.read() }
    }
    fun open(p: SettingsPart) { Feel.tap(); nav.settings(p) }

    Column(Modifier.fillMaxSize().background(Ui.canvas)) {
        TopBar("Settings", onBack = { nav.leave(Screen.Settings) })
        Box(Modifier.fillMaxWidth().background(Ui.background).padding(horizontal = 14.dp, vertical = 8.dp)) { Field(q, { q = it }, "Find a setting", icon = Ph.MagnifyingGlass) }
        PageBody(Modifier.weight(1f)) {
            if (q.isNotBlank()) {
                val hits = SettingsSearch.find(q, remember(q.isBlank()) { SettingsSearch.all() })
                if (hits.isEmpty()) Empty(Ph.MagnifyingGlass, "Nothing with “${q.trim()}”", "Try another word, or ask one of your silicons.")
                else { Spacer(Modifier.height(12.dp)); Card { hits.forEach { f -> ListRow(f.title, detail = f.part.label.takeIf { it != f.title }, icon = f.part.icon, chevron = true, divider = f != hits.last()) { open(f.part); f.screen?.let(nav::go) } } } }
            } else Sections(nav, beside, ::open)
        }
    }
}

@Composable
private fun Sections(nav: Nav, beside: Boolean, open: (SettingsPart) -> Unit) {
    val me by Beetle.repo.me.collectAsState()
    val home by Beetle.repo.home.collectAsState()
    val silicons by Beetle.repo.silicons.collectAsState()
    val phone by Beetle.phone.state.collectAsState()
    val work by Beetle.computers.state.collectAsState()
    val context = LocalContext.current
    var notifies by remember { mutableStateOf(NotificationManagerCompat.from(context).areNotificationsEnabled()) }
    LifecycleResumeEffect(Unit) { notifies = NotificationManagerCompat.from(context).areNotificationsEnabled(); onPauseOrDispose { } }
    // Beside it, Settings alone shows General.
    val now = if (beside) nav.stack.firstNotNullOfOrNull { SettingsPart.of(it) } ?: SettingsPart.General else null

    /** A few words only where they tell something that changes. */
    fun detail(p: SettingsPart): String? = when (p) {
        SettingsPart.Notifications -> if (notifies) "On" else "Off"
        SettingsPart.Calls -> if (Beetle.calls.ringsHere) "Ring here" else "Ring somewhere else"
        SettingsPart.Home -> if (me?.member == true) HomeWords.short(home) else "You are a guest here"
        SettingsPart.Silicons -> {
            val mine = silicons.filter { it.role != "guest" && it.stage == "deployed" }
            val off = mine.count { it.status?.state !in listOf("running", "starting") }
            if (mine.isEmpty()) null else if (off > 0) "${mine.size}, $off not running" else if (mine.size == 1) "1, running" else "${mine.size}, all running"
        }
        SettingsPart.Computer -> phone.devices.firstOrNull { it.here }?.let { if (it.off) "Off for all of them" else "Permissions, places and triggers" }
        SettingsPart.Devices -> {
            val asks = work?.work.orEmpty().count { it.asks && !it.stopping }
            val runs = work?.work.orEmpty().count { it.running }
            if (asks == 1) "Something waits for you" else if (asks > 1) "$asks things wait for you" else if (runs > 0) "$runs running now" else null
        }
        SettingsPart.Updates -> "Version ${BuildConfig.VERSION_NAME}"
        else -> null
    }

    Spacer(Modifier.height(14.dp))
    me?.account?.let { a -> Card { ListRow(a.name, detail = a.id, leading = { Avatar(a.asWho(), size = 44.dp) }, chevron = true, divider = false) { open(SettingsPart.Account) } } }
    SignInAgain(Modifier.padding(top = 10.dp))
    if (me?.member == true) WhatIsLeft { open(SettingsPart.Home) }
    SettingsPart.GROUPS.forEach { (title, parts) ->
        if (title != null) SectionLabel(title) else Spacer(Modifier.height(20.dp))
        Card {
            parts.forEach { p ->
                val on = p == now
                ListRow(p.label, Modifier.background(if (on) Ui.accentSubtle else Ui.background).semantics { if (beside) selected = on }, detail = detail(p), icon = p.icon, iconTint = if (on) Ui.accent else Ui.secondary, chevron = !beside, divider = p != parts.last()) { open(p) }
            }
        }
    }
}

/** What is left of each AI account, as rings in a row: the first thing in Settings. */
@Composable
private fun WhatIsLeft(onOpen: () -> Unit) {
    val home by Beetle.repo.home.collectAsState()
    val h = home ?: return
    val all = h.providers.flatMap { p -> p.accounts.map { p to it } }
    Spacer(Modifier.height(10.dp))
    Card {
        Column(Modifier.fillMaxWidth().clickable(onClick = onOpen).padding(14.dp).clearAndSetSemantics {
            contentDescription = if (all.isEmpty()) "Connect an AI account" else "What is left. " + all.joinToString(". ") { (_, a) -> if (a.connected) a.usageWords else "${a.name}, signed out" }
            role = Role.Button
            onClick { onOpen(); true }
        }) {
            Row(verticalAlignment = Alignment.CenterVertically) { Text("What is left", style = Type.small, modifier = Modifier.weight(1f)); PhIcon(Ph.CaretRight, size = 16.dp, tint = Ui.faint) }
            Spacer(Modifier.height(12.dp))
            if (all.isEmpty()) Row(verticalAlignment = Alignment.CenterVertically) { PhIcon(Ph.Plus, tint = Ui.accent); Spacer(Modifier.width(12.dp)); Text("Connect an AI account", style = Type.body.copy(color = Ui.accent)) }
            else Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                all.forEach { (p, a) ->
                    Column(Modifier.width(84.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                        UsageRings(a, p.id, 46.dp, Modifier.alpha(if (a.connected) 1f else 0.45f))
                        Text(a.name, style = Type.tiny.copy(color = Ui.secondary), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 5.dp))
                        Text(if (!a.connected) "Signed out" else a.tightest?.let { "$it% left" } ?: "Connected", style = Type.tiny.copy(color = if (a.connected) Ui.ink else Ui.warning, fontWeight = FontWeight(600)), maxLines = 1)
                    }
                }
            }
        }
    }
}

/** Under the chats, where a thumb is: who the carbon is, and the rings of what is left. A press opens Settings. */
@Composable
fun SettingsFoot(nav: Nav) {
    val me by Beetle.repo.me.collectAsState()
    val home by Beetle.repo.home.collectAsState()
    val a = me?.account ?: return
    val on = home?.providers.orEmpty().flatMap { p -> p.accounts.filter { it.connected }.map { p to it } }
    fun open() { Feel.tap(); nav.go(Screen.Settings) }
    Column(Modifier.fillMaxWidth().background(Ui.background)) {
        Box(Modifier.fillMaxWidth().height(1.dp).background(Ui.borderSubtle))
        Row(
            Modifier.fillMaxWidth().clickable(onClick = ::open).navigationBarsPadding().padding(horizontal = 16.dp, vertical = 9.dp).clearAndSetSemantics {
                contentDescription = "Settings, ${a.name}. " + on.joinToString(". ") { it.second.usageWords }
                role = Role.Button
                onClick { open(); true }
            },
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Avatar(a.asWho(), size = 36.dp)
            Column(Modifier.weight(1f).padding(horizontal = 12.dp)) {
                Text(a.name, style = Type.label, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text((if (me?.member == true) HomeWords.short(home) else null) ?: "Settings", style = Type.small, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) { on.take(4).forEach { (p, x) -> UsageRings(x, p.id) } }
            Spacer(Modifier.width(10.dp))
            PhIcon(Ph.GearSix, size = 20.dp, tint = Ui.textMuted)
        }
    }
}

/** One section, on a page of its own. */
@Composable
fun SectionScreen(part: SettingsPart, nav: Nav) {
    if (part == SettingsPart.Home) { HomeScreen(nav); return }
    Column(Modifier.fillMaxSize().background(Ui.canvas)) {
        SettingsBar(part.label, nav)
        PageBody { SectionBody(part, nav) }
    }
}
