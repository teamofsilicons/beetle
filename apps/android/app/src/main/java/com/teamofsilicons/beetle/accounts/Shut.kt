package com.teamofsilicons.beetle.accounts

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.data.AccountHere
import com.teamofsilicons.beetle.ui.AccountFace
import com.teamofsilicons.beetle.ui.Button
import com.teamofsilicons.beetle.ui.Card
import com.teamofsilicons.beetle.ui.ListRow
import com.teamofsilicons.beetle.ui.Look
import com.teamofsilicons.beetle.ui.Ph
import com.teamofsilicons.beetle.ui.PhIcon
import com.teamofsilicons.beetle.ui.SectionLabel
import com.teamofsilicons.beetle.ui.Shapes
import com.teamofsilicons.beetle.ui.Told
import com.teamofsilicons.beetle.ui.Type
import com.teamofsilicons.beetle.ui.Ui
import kotlinx.coroutines.launch

// An organization can leave out an app that Beetle needs. Its accounts are shut then: the sign-in and what is kept here stay, and
// nothing of them shows, rings or runs until it is allowed (docs/organizations.md, section 4; data/Accounts.kt, shut).

object ShutWords {
    /** The apps Beetle needs, by what Beetle calls them. */
    private val APPS = mapOf(
        "dm" to "Silicon DM", "ring" to "Ring", "briefcase" to "Briefcase", "write" to "Silicon Write", "calc" to "Silicon Calc",
        "present" to "Silicon Present", "silicon-organizations" to "Silicon Organizations",
    )
    fun title(place: String) = "Beetle can’t open $place yet"
    fun text(place: String, app: String?): String = when {
        app == "beetle" -> "$place hasn’t allowed Beetle. An owner or admin can turn it on."
        APPS[app] != null -> "$place hasn’t allowed ${APPS[app]}, and Beetle needs it. An owner or admin can turn it on."
        else -> "$place hasn’t allowed an app that Beetle needs. An owner or admin can turn it on."
    }
}

/** Looks whether [seat]'s organization lets Beetle in by now, and opens it then. */
suspend fun tryAgain(seat: Seat) {
    val answered = seat.repo.readMe() != null
    if (seat.open) Beetle.front.show(seat)
    else Told.say(if (answered) "${seat.place ?: "Your organization"} still hasn’t allowed it." else seat.repo.rail.value.error ?: "Beetle didn’t answer. Try again.")
}

/** In place of an account's pages, while it is shut. Their other accounts are a press away. */
@Composable
fun ShutPage(seat: Seat, app: String?, rows: List<AccountHere>, signOut: () -> Unit) {
    val place = seat.place ?: "your organization"
    var busy by remember { mutableStateOf(false) }
    val others = rows.drop(1).filter { it.state == "ok" }
    Box(Modifier.fillMaxSize().background(Ui.canvas).systemBarsPadding(), contentAlignment = Alignment.Center) {
        Column(Modifier.verticalScroll(rememberScrollState()).widthIn(max = 460.dp).padding(horizontal = 24.dp, vertical = 32.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
            Box(Modifier.size(56.dp).clip(Shapes.overlay).background(Ui.muted), contentAlignment = Alignment.Center) { PhIcon(Ph.Prohibit, size = 28.dp, tint = Ui.secondary) }
            Spacer(Modifier.height(16.dp))
            Text(ShutWords.title(place), style = Type.heading, textAlign = TextAlign.Center, modifier = Modifier.semantics { heading() })
            Spacer(Modifier.height(8.dp))
            Text(ShutWords.text(place, app), style = Type.body.copy(color = Ui.secondary), textAlign = TextAlign.Center)
            Spacer(Modifier.height(24.dp))
            Button("Try again", { if (!busy) { busy = true; seat.scope.launch { try { tryAgain(seat) } finally { busy = false } } } }, Modifier.fillMaxWidth(), look = Look.Primary, big = true, busy = busy)
            if (others.isNotEmpty()) {
                Spacer(Modifier.height(20.dp))
                SectionLabel("Use another account")
                Card { others.forEach { a -> ListRow(a.title, detail = a.who.id.removePrefix("c:"), leading = { AccountFace(a.who, a.org, size = 36.dp) }, chevron = true, divider = a !== others.last()) { Beetle.accounts.byKey(a.id)?.let(Beetle.front::show) } } }
            }
            Spacer(Modifier.height(12.dp))
            Button("Sign out", signOut, Modifier.fillMaxWidth(), look = Look.Ghost)
        }
    }
}
