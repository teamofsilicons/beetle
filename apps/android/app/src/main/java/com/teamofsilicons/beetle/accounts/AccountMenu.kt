package com.teamofsilicons.beetle.accounts

import android.content.Context
import android.text.format.DateFormat
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.data.AccountHere
import com.teamofsilicons.beetle.data.Gone
import com.teamofsilicons.beetle.net.ApiError
import com.teamofsilicons.beetle.ui.AccountFace
import com.teamofsilicons.beetle.ui.AskSheet
import com.teamofsilicons.beetle.ui.Button
import com.teamofsilicons.beetle.ui.Look
import com.teamofsilicons.beetle.ui.Menu
import com.teamofsilicons.beetle.ui.Ph
import com.teamofsilicons.beetle.ui.PhIcon
import com.teamofsilicons.beetle.ui.Shapes
import com.teamofsilicons.beetle.ui.Sheet
import com.teamofsilicons.beetle.ui.SheetItem
import com.teamofsilicons.beetle.ui.SignInFlow
import com.teamofsilicons.beetle.ui.Told
import com.teamofsilicons.beetle.ui.Type
import com.teamofsilicons.beetle.ui.Ui
import com.teamofsilicons.beetle.ui.bare
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.format.TextStyle
import java.util.Date
import java.util.Locale

// The accounts on this phone as the carbon meets them: the photo over the chats with its menu, and what can be done with one of them
// (docs/organizations.md, 4.6). The accounts themselves are in data/Accounts.kt.

/** What the menu can do. What is null isn't there for them. */
class AccountActs(
    /** Another one on screen; or what there is to say about one that can't be opened. */
    val open: (AccountHere) -> Unit,
    val about: () -> Unit, val add: () -> Unit, val settings: () -> Unit, val signOut: () -> Unit,
    val signOutAll: (() -> Unit)? = null,
    val mute: (() -> Unit)? = null, val unmute: (() -> Unit)? = null,
    val orgSettings: (() -> Unit)? = null,
    /** Organizations that asked them to come in: what the line says, and where it goes. */
    val invited: Pair<String, () -> Unit>? = null,
)

/** The rows as they are now, and as they change. */
@Composable
fun rememberAccounts(): List<AccountHere> {
    val here = Beetle.accounts
    val all by here.all.collectAsState()
    val now by here.now.collectAsState()
    val said by here.device.collectAsState()
    val kept by here.sessions.all.collectAsState()
    val me by now.repo.me.collectAsState()
    val unread = all.map { key(it) { it.unread.collectAsState().value } }
    return remember(all, now, said, kept, me, unread) { here.rows(all, now, said, kept.ended) }
}

/** Their photo, over the chats: who they are here, the other accounts on this phone, and what can be done. A dot says that something is unread in another one. */
@Composable
fun AccountButton(rows: List<AccountHere>, act: AccountActs, modifier: Modifier = Modifier) {
    val one = rows.firstOrNull() ?: return
    val others = rows.drop(1)
    val elsewhere = others.sumOf { if (it.muted) 0 else it.unread }
    var open by rememberSaveable { mutableStateOf(false) }
    fun then(run: () -> Unit) { open = false; run() }
    Box(modifier) {
        Box(
            Modifier.size(44.dp).clip(Shapes.avatar).clickable(role = Role.Button) { open = true }
                .semantics { contentDescription = listOfNotNull(one.who.label, one.org?.name, if (elsewhere > 0) "$elsewhere unread in your other accounts" else null, "Accounts, settings, sign out").joinToString(". ") },
            contentAlignment = Alignment.Center,
        ) {
            AccountFace(one.who, one.org, size = 34.dp)
            if (elsewhere > 0) Box(Modifier.align(Alignment.TopEnd).padding(3.dp).size(12.dp).clip(CircleShape).background(Ui.background).padding(2.dp).clip(CircleShape).background(Ui.accent))
        }
        Menu(open, { open = false }) {
            AccountLine(one, on = true) { then(act.about) }
            if (others.isNotEmpty()) Between()
            others.forEach { a -> AccountLine(a) { then { act.open(a) } } }
            act.invited?.let { (words, go) -> MenuLine(Ph.EnvelopeSimple, words) { then(go) } }
            MenuLine(Ph.Plus, "Add an account…") { then(act.add) }
            Between()
            act.mute?.let { MenuLine(Ph.BellSlash, "Mute this account…") { then(it) } }
            act.unmute?.let { MenuLine(Ph.Bell, "Unmute this account") { then(it) } }
            MenuLine(Ph.GearSix, "Settings") { then(act.settings) }
            act.orgSettings?.let { MenuLine(Ph.Buildings, "${one.org?.name ?: "Organization"} settings") { then(it) } }
            Between()
            MenuLine(Ph.SignOut, if (others.isEmpty()) "Sign out" else "Sign out of this account", danger = true) { then(act.signOut) }
            act.signOutAll?.let { MenuLine(Ph.SignOut, "Sign out of all", danger = true) { then(it) } }
        }
    }
}

@Composable
private fun AccountLine(a: AccountHere, on: Boolean = false, run: () -> Unit) {
    val count = if (a.state == "ok") a.unread else 0
    DropdownMenuItem(
        text = {
            Column(Modifier.padding(vertical = 6.dp)) {
                Text(a.title, style = Type.label, maxLines = 1, overflow = TextOverflow.Ellipsis)
                a.detail?.let { Text(it, style = Type.small.copy(color = if (a.state == "ok") Ui.textMuted else Ui.warning), maxLines = 2, overflow = TextOverflow.Ellipsis) }
            }
        },
        onClick = run,
        modifier = Modifier.semantics { selected = on; if (!on) contentDescription = listOfNotNull(a.title, a.detail, if (count > 0) "$count unread" else null, if (a.muted) "Muted" else null).joinToString(", ") },
        leadingIcon = { AccountFace(a.who, a.org, size = 30.dp) },
        trailingIcon = if (on || count > 0 || a.muted) ({
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                if (a.muted) PhIcon(Ph.BellSlash, size = 16.dp, tint = Ui.textMuted)
                if (on) PhIcon(Ph.Check, size = 18.dp, tint = Ui.accent)
                else if (count > 0) Text(if (count > 99) "99+" else "$count", style = Type.small.copy(color = if (a.muted) Ui.textMuted else Ui.accent))
            }
        }) else null,
    )
}

@Composable
private fun MenuLine(icon: String, words: String, danger: Boolean = false, run: () -> Unit) {
    val ink = if (danger) Ui.danger else Ui.ink
    // (As wide as a photo, so the words start under the name.)
    DropdownMenuItem({ Text(words, style = Type.body.copy(color = ink)) }, run, leadingIcon = { Box(Modifier.size(30.dp), contentAlignment = Alignment.Center) { PhIcon(icon, size = 20.dp, tint = ink) } })
}

@Composable
private fun Between() = Box(Modifier.padding(vertical = 4.dp).fillMaxWidth().height(1.dp).background(Ui.borderSubtle))

// ---------- what the menu opens ----------

/** Another account on screen; one that has to be signed in to again, or can't be opened, says why first ([AccountSheets]). */
class AccountSheetState {
    internal var about by mutableStateOf<AccountHere?>(null)
    internal var muting by mutableStateOf(false)
    val out = SigningOut()

    fun open(a: AccountHere) {
        val seat = if (a.state == "ok") Beetle.accounts.byKey(a.id) else null
        if (seat != null) Beetle.front.show(seat) else about = a
    }

    fun mute() { muting = true }
    fun unmute() = set(null)

    internal fun set(until: String?) {
        muting = false
        val seat = Beetle.seat
        seat.scope.launch {
            try {
                Beetle.accounts.mute(seat, until)
                Told.say(if (until == null) "You hear from this account again." else "${listOf("Muted", untilWords(until)).filter { it.isNotEmpty() }.joinToString(" ")}. Messages are only counted, and calls still ring.")
            } catch (e: ApiError) { Told.say(e.saying) }
        }
    }
}

@Composable
fun rememberAccountSheets(): AccountSheetState = remember { AccountSheetState() }

@Composable
fun AccountSheets(s: AccountSheetState) {
    SignOutSheet(s.out)
    if (s.muting) Sheet({ s.muting = false }, title = "Mute this account") {
        val context = LocalContext.current
        Text("Messages are only counted. Calls still ring.", style = Type.small, modifier = Modifier.padding(horizontal = 20.dp).padding(bottom = 6.dp))
        val tomorrow = remember { LocalDate.now().plusDays(1).atTime(8, 0).atZone(ZoneId.systemDefault()).toInstant() }
        SheetItem(Ph.Clock, "For 1 hour") { s.set(Instant.now().plusSeconds(3600).toString()) }
        SheetItem(Ph.SunHorizon, "Until tomorrow, ${clock(context, tomorrow)}") { s.set(tomorrow.toString()) }
        SheetItem(Ph.BellSlash, "Until I turn it on") { s.set("") }
    }
    s.about?.let { a -> AboutSheet(a) { s.about = null } }
}

private fun clock(context: Context, at: Instant): String = DateFormat.getTimeFormat(context).format(Date.from(at))

/** "until 15:40", "until tomorrow, 8:00": when a mute ends by itself. */
fun untilWords(iso: String?): String {
    val at = runCatching { Instant.parse(iso) }.getOrNull() ?: return ""
    val day = at.atZone(ZoneId.systemDefault()).toLocalDate()
    val time = clock(Beetle.app, at)
    return when (day) {
        LocalDate.now() -> "until $time"
        LocalDate.now().plusDays(1) -> "until tomorrow, $time"
        else -> "until ${day.dayOfWeek.getDisplayName(TextStyle.FULL, Locale.getDefault())}, $time"
    }
}

/** Why an account isn't simply opened, and what they can do about it. */
@Composable
private fun AboutSheet(a: AccountHere, onDone: () -> Unit) {
    val context = LocalContext.current
    fun again() { onDone(); SignInFlow.start(context, a.who.id) }
    if (a.state == "blocked") {
        val name = a.org?.name ?: a.title
        val seat = Beetle.accounts.byKey(a.id)
        return SaySheet(Ph.Prohibit, ShutWords.title(name), ShutWords.text(name, a.why), "Try again", { onDone(); seat?.scope?.launch { tryAgain(seat) } }, "Close", onDone)
    }
    if (a.why == "by_admin") return SaySheet(Ph.SignIn, "You’ve been signed out of ${a.title}", "One of its admins did that. You’re still a member, and can sign in again any time. Choose ${bare(a.who.id)} on the next page.", "Sign in", ::again, "Not now", onDone)
    SaySheet(
        Ph.SignIn, bare(a.who.id), "You’ve been signed out. Sign in again and you’re back where you were. Choose ${bare(a.who.id)} on the next page.",
        "Sign in again", ::again, "Remove from this list", { Beetle.accounts.putAway(a.id); onDone() }, onDone,
    )
}

/** Something to know, and one or two things to do about it. */
@Composable
fun SaySheet(icon: String, title: String, text: String, yes: String, onYes: () -> Unit, no: String? = null, onNo: () -> Unit = {}, onDismiss: () -> Unit = onNo) = Sheet(onDismiss, about = title) {
    Column(Modifier.fillMaxWidth().padding(horizontal = 24.dp, vertical = 8.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Box(Modifier.size(56.dp).clip(Shapes.overlay).background(Ui.muted), contentAlignment = Alignment.Center) { PhIcon(icon, size = 28.dp, tint = Ui.secondary) }
        Spacer(Modifier.height(14.dp))
        Text(title, style = Type.heading, textAlign = TextAlign.Center)
        Spacer(Modifier.height(6.dp))
        Text(text, style = Type.body.copy(color = Ui.secondary), textAlign = TextAlign.Center)
        Spacer(Modifier.height(20.dp))
        Button(yes, onYes, Modifier.fillMaxWidth(), look = Look.Primary, big = true)
        if (no != null) { Spacer(Modifier.height(6.dp)); Button(no, onNo, Modifier.fillMaxWidth(), look = Look.Ghost) }
    }
}

/** An account in a sentence. */
private fun nameOf(place: String?) = place ?: if (Beetle.accounts.several || Beetle.accounts.gone.value != null) "your individual account" else "Beetle"

/** An account went without their doing: said once, over whatever is on screen. */
@Composable
fun GoneSheet() {
    val gone = Beetle.accounts.gone.collectAsState().value ?: return
    val context = LocalContext.current
    fun done() = Beetle.accounts.goneSeen()
    val name = nameOf(gone.place)
    when (gone.why) {
        "removed" -> SaySheet(Ph.Buildings, "You’re no longer in $name", goneWords(gone), "OK", ::done, onDismiss = ::done)
        "left" -> SaySheet(Ph.Buildings, "You’ve left $name", "Its chats and silicons are closed to you now. Your individual account is as it was.", "OK", ::done, onDismiss = ::done)
        "blocked" -> SaySheet(Ph.Prohibit, ShutWords.title(name), ShutWords.text(name, gone.app), "Try again", { done(); Beetle.accounts.of(gone.who.id)?.let { s -> s.scope.launch { tryAgain(s) } } }, "Use this account", ::done)
        "by_admin" -> SaySheet(Ph.SignOut, "You’ve been signed out of $name", goneWords(gone), "Sign in", { done(); SignInFlow.start(context, gone.who.id) }, "OK", ::done)
        else -> SaySheet(Ph.SignOut, "You’ve been signed out of $name", goneWords(gone), "Sign in again", { done(); SignInFlow.start(context, gone.who.id) }, "OK", ::done)
    }
}

internal fun goneWords(gone: Gone): String = when (gone.why) {
    "removed" -> "Its chats and silicons are closed to you now. Your individual account is as it was. If you have questions, ask an owner or admin of ${gone.place ?: "the organization"}."
    "by_admin" -> "One of its admins did that. You’re still a member, and can sign in again any time."
    else -> "Sign in again and you’re back where you were."
}

// ---------- signing out ----------

/** Signing out of this phone: asked first, wherever that was pressed. */
class SigningOut {
    internal enum class Ask { One, All }
    internal var asking by mutableStateOf<Ask?>(null)
    var leaving by mutableStateOf(false)
        private set

    fun ask() { if (!leaving) asking = Ask.One }
    fun askAll() { if (!leaving) asking = Ask.All }

    internal fun go() {
        val all = asking == Ask.All
        asking = null
        leaving = true
        val here = Beetle.accounts
        val seat = Beetle.seat
        val name = nameOf(seat.place)
        // (For no account in particular: it goes on when this one is gone.)
        Beetle.always.launch {
            here.signOut(*(if (all) here.all.value.toTypedArray() else arrayOf(seat)))
            leaving = false
            if (!all && here.all.value.isNotEmpty()) Told.say("You’re signed out of $name.")
        }
    }
}

/** It warns only of what would really be lost. */
@Composable
fun SignOutSheet(s: SigningOut) {
    val ask = s.asking ?: return
    val here = Beetle.accounts
    val all = ask == SigningOut.Ask.All
    val title = if (all) "Sign out of all ${here.all.value.size} accounts?" else if (here.several) "Sign out of ${nameOf(Beetle.seat.place)}?" else "Sign out of Beetle?"
    val words = remember(ask) {
        val waiting = (if (all) here.all.value else listOf(Beetle.seat)).map(here::waiting)
        signOutWords(waiting.sumOf { it.first }, waiting.sumOf { it.second })
    }
    AskSheet(Ph.SignOut, title, words, if (all) "Sign out of all" else "Sign out", onYes = s::go, onNo = { s.asking = null }, no = "Stay")
}

fun signOutWords(messages: Int, drafts: Int): String {
    if (messages + drafts == 0) return "Everything is there when you come back."
    val what = listOfNotNull(
        if (messages > 0) "$messages ${if (messages == 1) "message hasn’t" else "messages haven’t"} gone out yet" else null,
        if (drafts > 0) "$drafts ${if (drafts == 1) "draft isn’t" else "drafts aren’t"} in your account yet" else null,
    ).joinToString(", and ")
    return "$what, and would be lost. Everything else is there when you come back."
}

@Composable
fun rememberSigningOut(): SigningOut = remember { SigningOut() }
