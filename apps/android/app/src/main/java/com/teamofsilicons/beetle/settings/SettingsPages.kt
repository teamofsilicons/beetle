package com.teamofsilicons.beetle.settings

import android.Manifest
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.provider.Settings
import android.text.format.Formatter
import androidx.activity.compose.LocalActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.core.app.ActivityCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.LifecycleResumeEffect
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.ask.Ask
import com.teamofsilicons.beetle.ask.AskActivity
import com.teamofsilicons.beetle.call.ringsWords
import com.teamofsilicons.beetle.data.Who
import com.teamofsilicons.beetle.data.asWho
import com.teamofsilicons.beetle.feel.Feel
import com.teamofsilicons.beetle.open.Apps
import com.teamofsilicons.beetle.org.ActivityPart
import com.teamofsilicons.beetle.org.GuestsPart
import com.teamofsilicons.beetle.org.InvitesPart
import com.teamofsilicons.beetle.org.LeavePart
import com.teamofsilicons.beetle.org.MembersPart
import com.teamofsilicons.beetle.org.OrgRightsPart
import com.teamofsilicons.beetle.org.OrgSiliconsPart
import com.teamofsilicons.beetle.org.OverviewPart
import com.teamofsilicons.beetle.org.OwnersPart
import com.teamofsilicons.beetle.org.ProfilePart
import com.teamofsilicons.beetle.org.SecurityPart
import com.teamofsilicons.beetle.org.SeenOfMe
import com.teamofsilicons.beetle.org.TeamsPart
import com.teamofsilicons.beetle.ui.AskSheet
import com.teamofsilicons.beetle.ui.Avatar
import com.teamofsilicons.beetle.ui.Badge
import com.teamofsilicons.beetle.ui.Button
import com.teamofsilicons.beetle.ui.Card
import com.teamofsilicons.beetle.ui.Empty
import com.teamofsilicons.beetle.ui.Everywhere
import com.teamofsilicons.beetle.ui.EverywhereSection
import com.teamofsilicons.beetle.ui.ListRow
import com.teamofsilicons.beetle.ui.Look
import com.teamofsilicons.beetle.ui.Nav
import com.teamofsilicons.beetle.ui.Ph
import com.teamofsilicons.beetle.ui.Screen
import com.teamofsilicons.beetle.ui.SectionLabel
import com.teamofsilicons.beetle.ui.SignInFlow
import com.teamofsilicons.beetle.accounts.SignOutSheet
import com.teamofsilicons.beetle.ui.Toggle
import com.teamofsilicons.beetle.ui.Told
import com.teamofsilicons.beetle.ui.Type
import com.teamofsilicons.beetle.ui.Ui
import com.teamofsilicons.beetle.ui.UpdatesPart
import com.teamofsilicons.beetle.ui.chat.Links
import com.teamofsilicons.beetle.accounts.rememberSigningOut
import kotlinx.coroutines.launch

// The sections of Settings that are lists of switches and ways on. The Home, the devices and what silicons may do on
// this phone are pages of their own (home/HomeScreen.kt, ui/Devices.kt, ui/PhoneTools.kt).

@Composable
internal fun SectionBody(part: SettingsPart, nav: Nav) {
    when (part) {
        SettingsPart.General -> GeneralPart()
        SettingsPart.Notifications -> NotificationsPart()
        SettingsPart.Calls -> CallsPart()
        SettingsPart.Storage -> StoragePart()
        SettingsPart.Silicons -> SiliconsPart(nav)
        SettingsPart.Widgets -> EverywhereSection(Everywhere.Widgets)
        SettingsPart.Account -> AccountPart()
        SettingsPart.Updates -> UpdatesPart()
        SettingsPart.Org -> OverviewPart(nav)
        SettingsPart.OrgProfile -> ProfilePart()
        SettingsPart.OrgMembers -> MembersPart(nav)
        SettingsPart.OrgTeams -> TeamsPart(nav)
        SettingsPart.OrgInvites -> InvitesPart(nav)
        SettingsPart.OrgSilicons -> OrgSiliconsPart(nav)
        SettingsPart.OrgHome -> OrgRightsPart(nav)
        SettingsPart.OrgGuests -> GuestsPart()
        SettingsPart.OrgActivity -> ActivityPart(nav)
        SettingsPart.OrgSecurity -> SecurityPart(nav)
        SettingsPart.OrgOwners -> OwnersPart(nav)
        SettingsPart.OrgLeave -> LeavePart(nav)
        SettingsPart.Privacy -> { val me by Beetle.repo.me.collectAsState(); com.teamofsilicons.beetle.count.CountRows(); if (me?.org != null) SeenOfMe() }
        SettingsPart.Data -> com.teamofsilicons.beetle.trust.DataRows()
        SettingsPart.Blocked -> com.teamofsilicons.beetle.trust.BlockedPart()
        SettingsPart.Rules -> com.teamofsilicons.beetle.trust.RulesPart()
        else -> HelpPart()
    }
}

/** A switch that says what it switches, for TalkBack. */
@Composable
private fun Switched(name: String, on: Boolean, enabled: Boolean = true, onChange: (Boolean) -> Unit) =
    Box(Modifier.semantics(mergeDescendants = true) { contentDescription = name }) { Toggle(on, { Feel.tick(); onChange(it) }, enabled) }

// ---------- general ----------

@Composable
private fun GeneralPart() {
    val rail by Beetle.repo.rail.collectAsState()
    EverywhereSection(Everywhere.Ask)
    com.teamofsilicons.beetle.today.CelebrationRows()
    SectionLabel("Hidden chats")
    Card {
        if (rail.hidden.isEmpty()) ListRow("None", detail = "Press and hold a chat in the list to hide it", icon = Ph.EyeSlash, divider = false)
        rail.hidden.forEach { item ->
            ListRow(item.title.ifBlank { item.id ?: "Chat" }, leading = { Avatar(item.who, size = 36.dp, group = item.isGroup) }, divider = item != rail.hidden.last(), trailing = { Button("Restore", { Feel.tap(); Beetle.repo.hide(item.key, false) }, look = Look.Secondary) })
        }
    }
}

// ---------- notifications ----------

@Composable
private fun NotificationsPart() {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val phone by Beetle.phone.state.collectAsState()
    val rail by Beetle.repo.rail.collectAsState()
    var on by remember { mutableStateOf(NotificationManagerCompat.from(context).areNotificationsEnabled()) }
    // The chats that were muted when the page opened: one that is turned on again stays in sight.
    val was = remember { Beetle.repo.rail.value.items.filter { it.muted }.map { it.key } }
    LifecycleResumeEffect(Unit) { on = NotificationManagerCompat.from(context).areNotificationsEnabled(); onPauseOrDispose { } }
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { ok ->
        on = ok
        Beetle.prefs.notifyAsked = true
        Beetle.phone.checkIn(force = true)
    }
    fun system() = context.startActivity(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName))

    SectionLabel("Messages and calls")
    Card {
        ListRow("Notifications", detail = "So you don’t miss a message or a call while you’re elsewhere", icon = Ph.Bell, divider = on, trailing = {
            Switched("Notifications", on) { want ->
                // The first time Android asks; after that the answer is changed in its own settings.
                if (want && Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED && !Beetle.prefs.notifyAsked) ask.launch(Manifest.permission.POST_NOTIFICATIONS)
                else system()
            }
        })
        if (on) ListRow("Sounds and previews", detail = "In Android’s settings, for each kind of notification", icon = Ph.SlidersHorizontal, chevron = true, divider = false) { system() }
    }
    // One place sounds, the one they used last: said for the person, on all their phones.
    phone.attention?.let { quiet ->
        Spacer(Modifier.height(14.dp))
        Card {
            ListRow("Quiet my phone while I’m at a computer", detail = "Your phone stays quiet while you’re at a computer. What you haven’t read reaches it when you leave.", icon = Ph.BellZ, divider = false, trailing = {
                Switched("Quiet my phone while I’m at a computer", quiet.phone != "always") { scope.launch { Beetle.phone.setQuiet(it)?.let { why -> Told.say(why) } } }
            })
        }
    }
    com.teamofsilicons.beetle.accounts.AccountsLoud()
    EverywhereSection(Everywhere.Notify)
    val muted = rail.items.filter { it.muted || it.key in was }
    SectionLabel("Muted chats")
    Card {
        if (muted.isEmpty()) ListRow("None", detail = "Press and hold a chat in the list to mute it", icon = Ph.BellSlash, divider = false)
        muted.forEach { item ->
            val name = item.title.ifBlank { item.id ?: "Chat" }
            ListRow(name, leading = { Avatar(item.who, size = 36.dp, group = item.isGroup) }, divider = item != muted.last(), trailing = { Switched("Mute $name", item.muted) { Beetle.repo.mute(item.key, it) } })
        }
    }
}

// ---------- calls ----------

@Composable
private fun CallsPart() {
    var here by remember { mutableStateOf(Beetle.calls.ringsHere) }
    SectionLabel("Ringing")
    Card {
        ListRow(
            "Calls ring in Beetle", icon = Ph.PhoneIncoming, divider = false, detail = ringsWords(here),
            trailing = { Switched("Calls ring in Beetle", here) { Beetle.prefs.ringHere = it; here = it } },
        )
    }
    SectionLabel("What a call may use")
    Card {
        Permission("Microphone", Ph.Microphone, Manifest.permission.RECORD_AUDIO, "Asked with your first call")
        Permission("Camera", Ph.VideoCamera, Manifest.permission.CAMERA, "Asked when you first turn it on", last = true)
    }
}

/** One of Android's permissions: on, or a press from it. Once refused for good, Android's own page is the way. */
@Composable
private fun Permission(name: String, icon: String, permission: String, about: String, last: Boolean = false) {
    val context = LocalContext.current
    val activity = LocalActivity.current
    var tick by remember { mutableIntStateOf(0) }
    val on = remember(tick) { ContextCompat.checkSelfPermission(context, permission) == PackageManager.PERMISSION_GRANTED }
    LifecycleResumeEffect(Unit) { tick++; onPauseOrDispose { } }
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { ok ->
        tick++
        if (!ok && activity != null && !ActivityCompat.shouldShowRequestPermissionRationale(activity, permission)) {
            runCatching { context.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, android.net.Uri.parse("package:${context.packageName}"))) }
        }
    }
    ListRow(name, detail = if (on) null else about, icon = icon, divider = !last, trailing = { if (on) Badge("On", Ui.green) else Button("Allow", { Feel.tap(); ask.launch(permission) }, look = Look.Secondary) })
}

// ---------- storage ----------

@Composable
private fun StoragePart() {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var sizes by remember { mutableStateOf<Map<Stored, Long>?>(null) }
    var clearing by remember { mutableStateOf<Stored?>(null) }
    var ask by remember { mutableStateOf(false) }
    suspend fun measure() { sizes = Stored.entries.associateWith { it.size(context) } }
    LaunchedEffect(Unit) { measure() }
    fun clear(s: Stored) { clearing = s; scope.launch { s.clear(context); measure(); clearing = null } }
    fun words(n: Long?) = if (n == null) "…" else Formatter.formatShortFileSize(context, n)

    SectionLabel("On this phone")
    Card {
        ListRow("Total", icon = Ph.HardDrive, trailing = { Text(words(sizes?.values?.sum()), style = Type.label) })
        Stored.entries.forEach { s ->
            val n = sizes?.get(s)
            ListRow("${s.label} · ${words(n)}", detail = s.about, divider = s != Stored.entries.last(), trailing = {
                Button("Clear", { Feel.tap(); if (s == Stored.Chats) ask = true else clear(s) }, Modifier.semantics { contentDescription = "Clear ${s.label}" }, look = Look.Secondary, enabled = clearing == null && (n ?: 0) > 0, busy = clearing == s)
            })
        }
    }
    Text("Pictures make room for newer ones by themselves. Drafts and what waits to be sent are never cleared here.", style = Type.small, modifier = Modifier.padding(horizontal = 4.dp, vertical = 10.dp))
    if (ask) AskSheet(Ph.Trash, "Clear chats from this phone?", "Your messages stay in your account. Until they are read again, chats don’t open offline.", "Clear", onYes = { ask = false; clear(Stored.Chats) }, onNo = { ask = false })
}

// ---------- your silicons ----------

private val STATES = mapOf("starting" to "Starting", "paused" to "Paused", "stopped" to "Stopped", "crashed" to "Stopped unexpectedly")

@Composable
private fun SiliconsPart(nav: Nav) {
    val me by Beetle.repo.me.collectAsState()
    val silicons by Beetle.repo.silicons.collectAsState()
    val rail by Beetle.repo.rail.collectAsState()
    LaunchedEffect(Unit) { Beetle.repo.loadSilicons() }
    val mine = silicons.filter { it.role != "guest" }
    val (live, begun) = mine.partition { it.stage == "deployed" }
    val shared = rail.items.filter { it.isSilicon && it.role == "guest" }
    if (me?.member == true) {
        Spacer(Modifier.height(14.dp))
        Card {
            ListRow("New silicon", icon = Ph.Plus, iconTint = Ui.accent, chevron = true) { nav.go(Screen.NewSilicon(visit = System.nanoTime())) }
            ListRow("Bring one you already have", detail = "One of your account that isn’t on this Beetle yet", icon = Ph.ArrowSquareIn, iconTint = Ui.accent, chevron = true, divider = false) { nav.go(Screen.BringSilicon) }
        }
    }
    if (live.isNotEmpty()) {
        SectionLabel("Each opens its own settings")
        Card {
            live.forEach { s ->
                val state = s.status?.state
                ListRow(s.name, detail = s.description?.ifBlank { null } ?: s.id, leading = { Avatar(s.who, size = 38.dp) }, chevron = true, divider = s != live.last(), trailing = {
                    if (state != null && state != "running") Badge(STATES[state] ?: state, if (state == "crashed") Ui.coral else Ui.amber) else if (s.pending) Badge("Waits for a restart", Ui.blue)
                }) { nav.go(Screen.Info("s:${s.handle}")) }
            }
        }
    }
    if (begun.isNotEmpty()) {
        SectionLabel("Not finished")
        Card { begun.forEach { s -> ListRow(s.name, detail = "Made, but not started yet", leading = { Avatar(s.who, size = 38.dp) }, chevron = true, divider = s != begun.last()) { nav.go(Screen.NewSilicon(resume = s.handle, visit = System.nanoTime())) } } }
    }
    if (shared.isNotEmpty()) {
        SectionLabel("Shared with you")
        Card { shared.forEach { s -> ListRow(s.title, detail = s.id, leading = { Avatar(s.who, size = 38.dp) }, chevron = true, divider = s != shared.last()) { nav.go(Screen.Info(s.key)) } } }
    }
    if (mine.isEmpty() && shared.isEmpty() && me?.member != true) Empty(Ph.Robot, "No silicons yet", "Ones somebody shares with you show here.")
}

// ---------- account ----------

/** An app of theirs this sign-in is older than: one press adds it. */
@Composable
fun SignInAgain(modifier: Modifier = Modifier) {
    val context = LocalContext.current
    val apps by Apps.all.collectAsState()
    val missing = apps.apps.filter { it.value.state == Apps.NOT_ASKED }.map { (id, a) -> a.name.ifBlank { id.replaceFirstChar { c -> c.uppercase() } } }
    if (missing.isNotEmpty()) Card(modifier) { ListRow("Sign in again", detail = "Adds ${list(missing)}. Your drafts stay.", icon = Ph.Key, divider = false) { SignInFlow.again(context) } }
}

private fun list(names: List<String>) = if (names.size < 2) names.joinToString() else names.dropLast(1).joinToString(", ") + " and " + names.last()

@Composable
private fun AccountPart() {
    val context = LocalContext.current
    val me by Beetle.repo.me.collectAsState()
    val apps by Apps.all.collectAsState()
    val out = rememberSigningOut()
    LaunchedEffect(Unit) { Apps.read() }
    me?.account?.let { a ->
        Column(Modifier.fillMaxWidth().padding(top = 22.dp, bottom = 18.dp).semantics(mergeDescendants = true) {}, horizontalAlignment = Alignment.CenterHorizontally) {
            Avatar(a.asWho(), size = 84.dp)
            Text(a.name, style = Type.heading, modifier = Modifier.padding(top = 12.dp))
            Text(a.id, style = Type.small)
        }
        val accounts = me?.host?.accountsUrl?.takeIf { it.startsWith("https://") }
        Card {
            ListRow("Copy my id", detail = "What somebody finds you with", icon = Ph.Copy, divider = accounts != null) {
                context.getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText("Id", a.id))
                Feel.tap(); Told.say("Id copied")
            }
            if (accounts != null) ListRow("Change my name and photo", detail = "On Silicon Accounts, for every app you sign in to with it", icon = Ph.IdentificationCard, chevron = true, divider = false) { Links.open(context, accounts) }
        }
    }
    SignInAgain(Modifier.padding(top = 14.dp))
    if (apps.apps.isNotEmpty()) {
        SectionLabel("What your sign-in may use")
        Card {
            val all = apps.apps.entries.sortedBy { it.key }
            all.forEach { (id, app) ->
                ListRow(app.name.ifBlank { id.replaceFirstChar { c -> c.uppercase() } }, divider = id != all.last().key, trailing = {
                    when (app.state) { "allowed" -> Badge("Yes", Ui.green); Apps.DENIED -> Badge("Turned down"); Apps.NOT_ASKED -> Badge("Not yet", Ui.amber); else -> Badge("Not answering", Ui.amber) }
                })
            }
        }
    }
    Spacer(Modifier.height(22.dp))
    Card { ListRow(if (out.leaving) "Signing out…" else "Sign out", icon = Ph.SignOut, danger = true, divider = false) { out.ask() } }
    SignOutSheet(out)
}

// ---------- help ----------

@Composable
private fun HelpPart() {
    val context = LocalContext.current
    val rail by Beetle.repo.rail.collectAsState()
    fun page(path: String) = Links.open(context, Beetle.api.base + path)
    SectionLabel("Learn")
    Card {
        ListRow("Everything Beetle can do", detail = "With what is new marked", icon = Ph.Sparkle, chevron = true) { page("/all-features") }
        ListRow("Guides", icon = Ph.BookOpen, chevron = true, divider = false) { page("/guides") }
    }
    if (remember(rail) { Ask.silicons() }.isNotEmpty()) {
        SectionLabel("Ask")
        Card { ListRow("Ask one of your silicons", detail = "They know what Beetle can do, and can do most of it for you", icon = Ph.ChatCircle, chevron = true, divider = false) { ask(context) } }
    }
    SectionLabel("Only on a computer")
    Card {
        ListRow("Commands and files of that computer", detail = "Beetle for Mac and Windows, Settings, Computer use", icon = Ph.TerminalWindow)
        ListRow("Opening at login, and the shortcut", detail = "Beetle for Mac and Windows, Settings, General", icon = Ph.Command, divider = false)
    }
}

private fun ask(context: Context) = context.startActivity(AskActivity.intent(context, AskActivity.FROM_SHORTCUT).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
