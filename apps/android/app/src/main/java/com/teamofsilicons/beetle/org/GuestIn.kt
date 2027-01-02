package com.teamofsilicons.beetle.org

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.repeatOnLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.accounts.SeatModel
import com.teamofsilicons.beetle.data.Who
import com.teamofsilicons.beetle.data.decode
import com.teamofsilicons.beetle.data.json
import com.teamofsilicons.beetle.data.str
import com.teamofsilicons.beetle.feel.Feel
import com.teamofsilicons.beetle.net.Api
import com.teamofsilicons.beetle.net.ApiError
import com.teamofsilicons.beetle.ui.Button
import com.teamofsilicons.beetle.ui.Input
import com.teamofsilicons.beetle.ui.Labeled
import com.teamofsilicons.beetle.ui.Look
import com.teamofsilicons.beetle.ui.Told
import com.teamofsilicons.beetle.ui.Nav
import com.teamofsilicons.beetle.ui.Shapes
import com.teamofsilicons.beetle.ui.Type
import com.teamofsilicons.beetle.ui.Ui
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.jsonObject

// What an invitation to one silicon opens (docs/organizations.md, 4.8; web/social.js, invitePage): whose silicon it is, what is
// seen of who talks to it, and yes or no. They come with the account that is on screen, and stay outside the organization.

@Serializable
data class GuestInvite(val silicon: InvitedTo = InvitedTo(), val by: Named = Named(), val me: InvitedMe? = null, val org: OrgShort? = null, val ask: Boolean = false)
@Serializable
data class InvitedTo(val id: String = "", val handle: String = "", val uuid: String? = null, val name: String = "", val description: String? = null, val pfp: String? = null, val seed: String? = null) {
    val title: String get() = name.ifBlank { handle }
    val who: Who get() = Who(id = id.ifBlank { "si:$handle" }, name = title, pfp = pfp, uuid = uuid, seed = seed, kind = "silicon")
}
/** What they are to it: custodian or guest once they are in, and "asked" while they wait for a yes. */
@Serializable
data class InvitedMe(val role: String? = null, val state: String? = null)

object GuestWords {
    fun sees(org: String, silicon: String) = "$org sees when you talk to $silicon and how much, not what. But $silicon keeps a log of its work, and what you write to it can be in there. Whoever looks after $silicon can open that log."
    fun about(i: GuestInvite): String = i.silicon.title.let { s ->
        if (i.org != null) "$s is a silicon: an AI with an account of its own. You talk to $s from your own account, and you don’t become a member of ${i.org.title}."
        else "$s is a silicon: an AI with an account of its own. ${i.by.name.ifBlank { "Whoever invited you" }} runs it, so they may see what you send it."
    }
    fun title(i: GuestInvite) = if (i.by.name.isBlank()) "You’re invited to talk to ${i.silicon.title}" else "${i.by.name} invited you to talk to ${i.silicon.title}"
}

class GuestIn(private val token: String) : SeatModel() {
    enum class At { Opening, Asking, Asked, No, In, Over, Theirs, Failed }
    private val api = seat.api
    private val path = "/api/invites/${Api.enc(token)}"
    var at by mutableStateOf(At.Opening)
        private set
    var invite by mutableStateOf(GuestInvite())
        private set
    var problem by mutableStateOf<ApiError?>(null)
        private set
    var busy by mutableStateOf(false)
        private set
    var note by mutableStateOf("")


    private suspend fun look(): At {
        invite = api.get(path).decode<GuestInvite>()
        return if (invite.me?.role != null) { seat.repo.loadRail(); At.In } else if (invite.me?.state == "asked") At.Asked else if (invite.me?.state == "no") At.No else At.Asking
    }

    fun open() {
        at = At.Opening
        problem = null
        scope.launch { try { at = look() } catch (e: ApiError) { problem = e; at = if (e.code in OVER || e.status == 404) At.Over else At.Failed } }
    }

    /** While they wait on this page, what the answer is. */
    suspend fun wait() {
        while (at == At.Asked) {
            delay(5000)
            try { val now = look(); if (now == At.In) Feel.receive(); if (now == At.In || now == At.No) at = now } catch (e: ApiError) { /* asked again in a moment */ }
        }
    }

    /** [then] opens the chat; not where somebody has to say yes first. */
    fun accept(then: () -> Unit) {
        if (busy) return
        busy = true
        problem = null
        scope.launch {
            try {
                val got = api.post("$path/accept", json("note" to note.trim().ifEmpty { null })).jsonObject
                if (got.str("state") == "asked") at = At.Asked else { seat.repo.loadRail(); Feel.receive(); then() }
            } catch (e: ApiError) {
                when {
                    // Somebody of that very organization doesn't come as a guest, and what Beetle says is for who lets them in.
                    e.code == "in_organization" && invite.org != null -> at = At.Theirs
                    e.code in OVER -> at = At.Over
                    else -> problem = e
                }
            }
            busy = false
        }
    }

    /** Takes the question back, or closes a no, which Beetle shows until then. */
    fun close(then: () -> Unit) {
        if (busy) return
        busy = true
        scope.launch {
            val asked = at == At.Asked
            try { api.delete("$path/accept"); if (asked) Told.say("Taken back."); then() } catch (e: ApiError) { if (asked) Told.say(e.saying) else then() }
            busy = false
        }
    }

    private companion object { val OVER = setOf("link_over", "invite_gone") }
}

@Composable
fun GuestInScreen(token: String, nav: Nav) {
    val m = viewModel(key = "guest:$token:${Beetle.seat.slot}") { GuestIn(token) }
    // Opened once more later, it is asked again how it stands; turning the phone isn’t that.
    var come by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(m) { if (!come || m.at == GuestIn.At.Opening) m.open(); come = true }
    val i = m.invite
    val name = i.silicon.title
    val org = i.org?.title.orEmpty()
    val wide = Modifier.fillMaxWidth()
    fun leave() { nav.back() }
    fun open() { nav.openChat("s:${i.silicon.handle}") }
    when (m.at) {
        GuestIn.At.Opening -> BeginPage("Opening the invitation…", ::leave) { Waiting("One moment") }
        GuestIn.At.Over -> BeginPage("This link doesn’t work any more", ::leave, foot = { Button("OK", ::leave, wide, big = true) }) { Lead("Ask whoever sent it for a new one.") }
        GuestIn.At.Failed -> BeginPage("The invitation didn’t open", ::leave, foot = { Button("Not now", ::leave, wide, look = Look.Secondary, big = true) }) { m.problem?.let { Failed(it) { m.open() } } }
        GuestIn.At.In -> BeginPage(if (i.me?.role == "custodian") "$name is yours" else "You can talk to $name", ::leave, face = i.silicon.who, foot = { Button("Open $name", ::open, wide, big = true) }) { Of(i) }
        GuestIn.At.Theirs -> BeginPage("You’re in $org, but $name isn’t for you yet", ::leave, face = i.silicon.who, foot = { Button("OK", ::leave, wide, big = true) }) { Lead("Ask an owner or admin of $org to let you use $name.") }
        GuestIn.At.Asked -> {
            val here = LocalLifecycleOwner.current
            LaunchedEffect(m) { here.repeatOnLifecycle(Lifecycle.State.RESUMED) { m.wait() } }
            BeginPage("You asked to talk to $name", ::leave, face = i.silicon.who, foot = {
                Button("OK", ::leave, wide, big = true)
                Button("Take it back", { m.close(::leave) }, wide, look = Look.Ghost, busy = m.busy)
            }) { Of(i); Lead("You’ll hear here when there’s an answer.") }
        }
        // Not who said no, nor why.
        GuestIn.At.No -> BeginPage("You can’t talk to $name", ::leave, face = i.silicon.who, foot = { Button("OK", { m.close(::leave) }, wide, big = true, busy = m.busy) }) { Of(i); Lead("We asked, and the answer was no. ${NOT_IN}") }
        GuestIn.At.Asking -> BeginPage(GuestWords.title(i), ::leave, face = i.silicon.who, foot = {
            Button(if (i.ask) "Ask to be let in" else "Accept", { Feel.tap(); m.accept(::open) }, wide, big = true, busy = m.busy)
            Button("Not now", ::leave, wide, look = Look.Ghost, enabled = !m.busy)
        }) {
            Of(i)
            i.silicon.description?.takeIf { it.isNotBlank() }?.let { Text(it, style = Type.body, modifier = Modifier.padding(bottom = 14.dp)) }
            Lead(GuestWords.about(i))
            if (i.org != null) {
                Spacer(Modifier.height(18.dp))
                Column(Modifier.fillMaxWidth().clip(Shapes.container).background(Ui.muted).padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("What $org can see", style = Type.title, modifier = Modifier.semantics { heading() })
                    Lead(GuestWords.sees(org, name))
                }
            }
            if (i.ask) Labeled("A word to who lets you in") { Input(m.note, { m.note = it.take(200) }, "Who you are, or why you’d like to talk to it", lines = 2, label = "A word to who lets you in", keyboard = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences)) }
            m.problem?.let { Failed(it, Modifier.padding(top = 14.dp)) }
            com.teamofsilicons.beetle.trust.ReportLink(com.teamofsilicons.beetle.trust.About.invite(Beetle.api.base + "/#/invite/" + token), Modifier.padding(top = 14.dp))
        }
    }
}

/** "Pebble, a silicon of Acme". */
@Composable
private fun Of(i: GuestInvite) { i.org?.let { Lead("", i.silicon.title, ", a silicon of ${it.title}", Modifier.padding(bottom = 14.dp)) } }
