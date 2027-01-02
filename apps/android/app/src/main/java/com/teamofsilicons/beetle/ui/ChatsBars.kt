package com.teamofsilicons.beetle.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.text.TextAutoSize
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.data.AccountHere
import com.teamofsilicons.beetle.data.HomeView
import com.teamofsilicons.beetle.home.HomeWords
import com.teamofsilicons.beetle.home.UsageRings
import com.teamofsilicons.beetle.home.usageWords
import kotlinx.coroutines.launch

// What stands over and under the chats: who the carbon is with everything about that, and what is left of their AI accounts.

/** Over the chats: who the carbon is, and on the right Settings beside what makes something new. What is null has nothing to do here. */
@Composable
fun ChatsTop(
    accounts: List<AccountHere>, now: String?, hidden: (() -> Unit)?, search: () -> Unit, settings: () -> Unit, new: (() -> Unit)?,
    choose: (AccountHere) -> Unit, signOut: () -> Unit,
) = BoxWithConstraints(Modifier.fillMaxWidth().padding(start = 10.dp, end = 8.dp)) {
    // In a strip of a screen the word goes, and the buttons stay.
    val narrow = maxWidth < 280.dp
    val each = if (narrow) 36.dp else 40.dp
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        AccountButton(accounts, now, choose, settings, signOut)
        // (Smaller before it is cut: large words.)
        if (narrow) Spacer(Modifier.weight(1f))
        else Text("Chats", style = Type.display, modifier = Modifier.weight(1f).padding(start = 8.dp), maxLines = 1, autoSize = TextAutoSize.StepBased(minFontSize = 12.sp, maxFontSize = Type.display.fontSize))
        if (hidden != null) IconButton(Ph.EyeSlash, hidden, size = each, label = "Hidden chats")
        IconButton(Ph.MagnifyingGlass, search, size = each, label = "Search")
        IconButton(Ph.GearSix, settings, size = each, label = "Settings")
        if (new != null) IconButton(Ph.Plus, new, size = each, label = "New")
    }
}

/** Their photo, over the chats: the accounts on this phone with a tick at the one shown, Settings and the way out. */
@Composable
fun AccountButton(all: List<AccountHere>, now: String?, onChoose: (AccountHere) -> Unit, onSettings: () -> Unit, onSignOut: () -> Unit, modifier: Modifier = Modifier) {
    val one = all.firstOrNull { it.id == now } ?: return
    var open by rememberSaveable { mutableStateOf(false) }
    fun then(run: () -> Unit) { open = false; run() }
    Box(modifier) {
        Box(
            Modifier.size(44.dp).clip(Shapes.avatar).clickable(role = Role.Button) { open = true }.semantics { contentDescription = "${one.who.label}. Accounts, settings, sign out" },
            contentAlignment = Alignment.Center,
        ) { Avatar(one.who, size = 34.dp) }
        Menu(open, { open = false }) {
            all.forEach { a ->
                val on = a.id == now
                DropdownMenuItem(
                    text = {
                        Column(Modifier.padding(vertical = 6.dp)) {
                            Text(a.who.label, style = Type.label, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            a.detail?.let { Text(it, style = Type.small, maxLines = 1, overflow = TextOverflow.Ellipsis) }
                        }
                    },
                    onClick = { then { onChoose(a) } },
                    modifier = Modifier.semantics { selected = on },
                    leadingIcon = { Avatar(a.who, size = 30.dp) },
                    trailingIcon = if (on) ({ PhIcon(Ph.Check, size = 18.dp, tint = Ui.accent) }) else null,
                )
            }
            Between()
            MenuLine(Ph.GearSix, "Settings") { then(onSettings) }
            Between()
            MenuLine(Ph.SignOut, "Sign out", danger = true) { then(onSignOut) }
        }
    }
}

@Composable
private fun MenuLine(icon: String, words: String, danger: Boolean = false, run: () -> Unit) {
    val ink = if (danger) Ui.danger else Ui.ink
    // (As wide as a photo, so the words start under the name.)
    DropdownMenuItem({ Text(words, style = Type.body.copy(color = ink)) }, run, leadingIcon = { Box(Modifier.size(30.dp), contentAlignment = Alignment.Center) { PhIcon(icon, size = 20.dp, tint = ink) } })
}

@Composable
private fun Between() = Box(Modifier.padding(vertical = 4.dp).fillMaxWidth().height(1.dp).background(Ui.borderSubtle))

/** Under the chats, where a thumb is: what is left of each AI account as rings, in words what matters most of it. It opens Home. */
@Composable
fun UsageFoot(home: HomeView?, onOpen: () -> Unit) {
    val on = home?.providers.orEmpty().flatMap { p -> p.accounts.filter { it.connected }.map { p to it } }
    val words = HomeWords.short(home)
    Column(Modifier.fillMaxWidth().background(Ui.background)) {
        Box(Modifier.fillMaxWidth().height(1.dp).background(Ui.borderSubtle))
        Row(
            Modifier.fillMaxWidth().clickable(onClick = onOpen).navigationBarsPadding().heightIn(min = 52.dp).padding(horizontal = 16.dp, vertical = 9.dp).clearAndSetSemantics {
                contentDescription = (listOfNotNull("Home", words) + on.map { it.second.usageWords }).joinToString(". ")
                role = Role.Button
                onClick { onOpen(); true }
            },
            horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically,
        ) {
            if (on.isEmpty()) Box(Modifier.size(30.dp), contentAlignment = Alignment.Center) { PhIcon(Ph.HouseSimple, size = 21.dp, tint = Ui.secondary) }
            else Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) { on.take(4).forEach { (p, x) -> UsageRings(x, p.id) } }
            Text(words ?: "Home", style = Type.label, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
            PhIcon(Ph.CaretRight, size = 16.dp, tint = Ui.faint)
        }
    }
}

/** Signing out of this phone: asked first, wherever that was pressed. */
class SigningOut {
    var asking by mutableStateOf(false)
    var leaving by mutableStateOf(false)
        private set

    fun ask() { if (!leaving) asking = true }

    fun go() {
        asking = false
        leaving = true
        Beetle.scope.launch {
            // While the sign-in still counts, so the others hear it too.
            if (Beetle.calls.busy) Beetle.calls.end()
            Beetle.phone.forget()
            Beetle.repo.signOut()
            Beetle.notifier.clearAll()
            leaving = false
        }
    }
}

@Composable
fun SignOutSheet(s: SigningOut) {
    if (s.asking) AskSheet(Ph.SignOut, "Sign out of Beetle?", "Signing out deletes unsynced drafts and unsent messages from this phone. Synced drafts stay in your account.", "Sign out", onYes = s::go, onNo = { s.asking = false })
}

@Composable
fun rememberSigningOut(): SigningOut = remember { SigningOut() }
