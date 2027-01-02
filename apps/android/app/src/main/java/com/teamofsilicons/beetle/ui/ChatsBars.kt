package com.teamofsilicons.beetle.ui

import androidx.compose.animation.Crossfade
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
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.accounts.AccountActs
import com.teamofsilicons.beetle.accounts.AccountButton
import com.teamofsilicons.beetle.data.AccountHere
import com.teamofsilicons.beetle.data.HomeView
import com.teamofsilicons.beetle.home.HomeWords
import com.teamofsilicons.beetle.home.UsageRings
import com.teamofsilicons.beetle.home.usageWords
import kotlinx.coroutines.launch

// What stands over and under the chats: who the carbon is with everything about that, and what is left of their AI accounts.

/**
 * Over the chats: who the carbon is, where they are (an organization's name, in one), and on the right Settings beside what
 * makes something new. What is null has nothing to do here.
 */
@Composable
fun ChatsTop(accounts: List<AccountHere>, place: String?, menu: AccountActs, hidden: (() -> Unit)?, settings: () -> Unit, new: (() -> Unit)?, hello: String? = null, beside: Boolean = false) = BoxWithConstraints(Modifier.fillMaxWidth().padding(start = 10.dp, end = 8.dp)) {
    // In a strip of a screen the word goes, and the buttons stay.
    // (Beside what is open there is always a name, as large as a chat's over there.)
    val small = maxWidth < 280.dp
    val narrow = small && !beside
    val each = if (small) 40.dp else 48.dp
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        AccountButton(accounts, menu)
        // (Smaller before it is cut: large words.)
        if (narrow) Spacer(Modifier.weight(1f))
        // (A day's greeting stands there for a few seconds; never where an organization's name is.)
        else Crossfade(hello?.takeIf { place == null } ?: place ?: "Chats", Modifier.weight(1f).padding(start = 8.dp), label = "title") { words ->
            val said = if (words == hello) Modifier.semantics { liveRegion = LiveRegionMode.Polite } else Modifier
            if (beside) Text(words, said, style = Type.title.copy(fontSize = 18.sp), maxLines = 1, overflow = TextOverflow.Ellipsis)
            else {
                Text(words, style = Type.display, modifier = said, maxLines = 1, autoSize = TextAutoSize.StepBased(minFontSize = 12.sp, maxFontSize = Type.display.fontSize))
            }
        }
        if (hidden != null) IconButton(Ph.EyeSlash, hidden, size = each, glyph = 21.dp, label = "Hidden chats")
        IconButton(Ph.GearSix, settings, size = each, glyph = 21.dp, label = "Settings")
        if (new != null) IconButton(Ph.Plus, new, size = each, glyph = 21.dp, label = "New")
    }
}

/** Under the chats, where a thumb is: what is left of each AI account as rings, in words what matters most of it. It opens Home. */
@Composable
fun UsageFoot(home: HomeView?, onOpen: () -> Unit) {
    val on = home?.providers.orEmpty().flatMap { p -> p.accounts.filter { it.connected }.map { p to it } }
    val words = HomeWords.short(home)
    Column(Modifier.fillMaxWidth()) {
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
