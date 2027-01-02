package com.teamofsilicons.beetle.org

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.accounts.Seat
import com.teamofsilicons.beetle.data.BeetleJson
import com.teamofsilicons.beetle.data.decode
import com.teamofsilicons.beetle.data.json
import com.teamofsilicons.beetle.feel.Feel
import com.teamofsilicons.beetle.net.Api
import com.teamofsilicons.beetle.net.ApiError
import com.teamofsilicons.beetle.ui.Button
import com.teamofsilicons.beetle.ui.Input
import com.teamofsilicons.beetle.ui.Labeled
import com.teamofsilicons.beetle.ui.Look
import com.teamofsilicons.beetle.ui.Nav
import com.teamofsilicons.beetle.ui.OrgFace
import com.teamofsilicons.beetle.ui.Ph
import com.teamofsilicons.beetle.ui.Screen
import com.teamofsilicons.beetle.ui.SignInFlow
import com.teamofsilicons.beetle.ui.Type
import com.teamofsilicons.beetle.ui.Ui
import com.teamofsilicons.beetle.ui.bare
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import java.util.UUID

// Making an organization, in three steps on one page: what it is called, a look at it before it is made, and the one tap at
// Silicon Accounts that opens it. Then who else is in it. It is made by the person's individual account, whichever account
// is on screen: nobody needs an individual Beetle for it (docs/organizations.md, 4.5).

/** What was typed, and the key it is made with: kept until it is open, so a Beetle that was closed meanwhile goes on where it was and never makes a second one. */
@Serializable
data class OrgForm(
    val key: String = "org-${UUID.randomUUID()}", val name: String = "", @SerialName("org_id") val orgId: String = "", val typed: Boolean = false, val handle: String = "",
    @SerialName("logo_id") val logoId: String? = null, @SerialName("logo_url") val logoUrl: String? = null,
    /** "making" once it was asked for, "made" once it is there. */
    val state: String = "", val account: String = "",
) { val title: String get() = name.trim() }

class MakeOrg(val own: Seat) : ViewModel() {
    enum class Step { Details, Look, Making, Ready }

    private val scope = viewModelScope
    private val api = own.api
    var form by mutableStateOf(own.prefs.orgMaking?.let { runCatching { BeetleJson.decodeFromString(OrgForm.serializer(), it) }.getOrNull() } ?: OrgForm(handle = OrgId.slug(bare(own.id))))
        private set
    var step by mutableStateOf(when (form.state) { "making" -> Step.Making; "made" -> Step.Ready; else -> Step.Details })
        private set
    var problem by mutableStateOf<ApiError?>(null)
        private set
    val id = IdBox(scope, form.orgId, "This can’t be changed later.") { v -> own.within { api.get("/api/orgs/available?id=${Api.enc(v)}").decode<Available>() } }.also { it.typed = form.typed }
    val handle = IdBox(scope, form.handle)
    val ready: Boolean get() = form.title.isNotEmpty() && id.ok && handle.ok

    init { if (step == Step.Making) make(asked = true) }

    private fun keep(f: OrgForm) { form = f; own.prefs.orgMaking = BeetleJson.encodeToString(OrgForm.serializer(), f) }

    fun named(v: String) {
        keep(form.copy(name = v.take(100)))
        if (!id.typed) id.set(OrgId.slug(v), 400)
    }
    fun pictured(l: LogoSent) = keep(form.copy(logoId = l.id, logoUrl = l.url))
    /** What is in the boxes of the two ids. */
    fun typed() { if (id.value != form.orgId || handle.value != form.handle || id.typed != form.typed) keep(form.copy(orgId = id.value, handle = handle.value, typed = id.typed)) }

    fun look() { if (ready) { typed(); problem = null; step = Step.Look } }
    fun details() { problem = null; step = Step.Details }
    fun make() = make(asked = false)

    /** [asked]: it was asked for before Beetle was closed, so first how far it is. */
    private fun make(asked: Boolean) {
        keep(form.copy(state = "making"))
        problem = null
        step = Step.Making
        scope.launch {
            try {
                if (asked) for (i in 0 until 20) {
                    val d = own.within { api.get("/api/orgs/making?key=${Api.enc(form.key)}") }.decode<OrgCome>()
                    if (d.state == "complete") { made(d); return@launch }
                    if (d.state == "none") break
                    delay(1_500)
                }
                made(own.within { api.post("/api/orgs", json("key" to form.key, "org_id" to form.orgId, "name" to form.title, "handle" to form.handle, "logo_id" to form.logoId)) }.decode<OrgCome>())
            } catch (e: ApiError) {
                // Refused, so nothing was made: what is sent next is another one. Without an answer it is asked for once more with the same key.
                keep(form.copy(state = "", key = if (e.offline) form.key else OrgForm().key))
                when (e.code) {
                    "org_taken" -> { step = Step.Details; id.problem(e.saying) }
                    "handle_taken" -> { step = Step.Details; handle.problem(e.saying) }
                    else -> { step = Step.Look; problem = e }
                }
            }
        }
    }

    private fun made(d: OrgCome) {
        keep(form.copy(state = "made", orgId = d.org.orgId.ifBlank { form.orgId }, name = d.org.name.ifBlank { form.title }, logoUrl = d.org.logo ?: form.logoUrl, account = d.account?.id ?: "c:${form.handle}.${form.orgId}"))
        step = Step.Ready
        Feel.receive()
        Beetle.accounts.read()
    }

    /** It is on its way to be opened: the next one starts anew. */
    fun over() { own.prefs.orgMaking = null }
}

@Composable
fun MakeOrgScreen(nav: Nav) {
    // (Who it is made with may only just have signed in, or said who they are.)
    Beetle.accounts.all.collectAsState().value
    Beetle.repo.me.collectAsState().value
    val own = Beetle.accounts.individual
    if (own == null) { NoneOfTheirOwn(nav); return }
    val m = viewModel(key = "make-org:${own.slot}:${System.identityHashCode(own)}") { MakeOrg(own) }
    LaunchedEffect(m.id.value, m.handle.value) { if (m.step == MakeOrg.Step.Details) m.typed() }
    BackHandler(m.step == MakeOrg.Step.Look || m.step == MakeOrg.Step.Making) { if (m.step == MakeOrg.Step.Look) m.details() }
    when (m.step) {
        MakeOrg.Step.Details -> Details(m, nav)
        MakeOrg.Step.Look -> LookAt(m)
        MakeOrg.Step.Making -> BeginPage("Making ${m.form.title}…", face = m.form.who) { Waiting("Making ${m.form.title}…") }
        MakeOrg.Step.Ready -> Ready(m)
    }
}

private val OrgForm.who get() = orgWho(orgId.ifBlank { name }, name.trim(), logoUrl)
private fun strong(before: String, word: String, after: String): AnnotatedString = buildAnnotatedString { append(before); withStyle(SpanStyle(fontWeight = FontWeight(600))) { append(word) }; append(after) }

@Composable
private fun Details(m: MakeOrg, nav: Nav) {
    val f = m.form
    BeginPage("Make an organization", { nav.back() }, foot = { Button("Next", { Feel.tap(); m.look() }, Modifier.fillMaxWidth(), big = true, enabled = m.ready) }) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Bottom) {
            LogoPick(f.who, m.own, onSent = m::pictured)
            Spacer(Modifier.width(14.dp))
            Column(Modifier.weight(1f)) {
                Labeled("Name") { Input(f.name, m::named, "Acme", label = "Name", keyboard = KeyboardOptions(capitalization = KeyboardCapitalization.Words, imeAction = ImeAction.Next)) }
            }
        }
        Spacer(Modifier.height(6.dp))
        IdField("Organization id", m.id, "acme")
        Spacer(Modifier.height(6.dp))
        IdField("Your handle", m.handle, "alex", after = ".${m.id.value.ifEmpty { "acme" }}", last = true)
        if (m.handle.ok && m.id.value.isNotEmpty()) Text(strong("You’ll be ", "${m.handle.value}.${m.id.value}", "."), style = Type.body, modifier = Modifier.padding(top = 18.dp, start = 2.dp))
        if (Beetle.seat !== m.own) Text("New organizations are made from your individual account, ${bare(m.own.id)}.", style = Type.small, modifier = Modifier.padding(top = 10.dp, start = 2.dp))
    }
}

/** Nothing is made before this was read: an id is for good. */
@Composable
private fun LookAt(m: MakeOrg) {
    val f = m.form
    BeginPage("Make ${f.title}?", { m.details() }, face = f.who, foot = { Button("Make ${f.title}", { Feel.send(); m.make() }, Modifier.fillMaxWidth(), big = true) }) {
        Fact(Ph.User, strong("You’ll be ", "${f.handle}.${f.orgId}", ", its owner."))
        Fact(Ph.HouseSimple, AnnotatedString("It gets a Home and silicons of its own. They belong to ${f.title}, not to you."))
        Fact(Ph.ChatCircle, AnnotatedString("Chats in ${f.title} are separate from your own."))
        Fact(Ph.LockSimple, AnnotatedString("The id ${f.orgId} can’t be changed."))
        m.problem?.let { Trouble(it, m.own, Modifier.padding(top = 14.dp), Then.MAKE) }
    }
}

@Composable
private fun Ready(m: MakeOrg) {
    val context = LocalContext.current
    BeginPage("${m.form.title} is ready", face = m.form.who, foot = { Button("Continue", { m.over(); SignInFlow.start(context, m.form.account, Then.WELCOME) }, Modifier.fillMaxWidth(), big = true) }) {
        Lead("Choose ", bare(m.form.account), " on the next page.")
    }
}

/** There is no individual sign-in on this phone to make one from. */
@Composable
private fun NoneOfTheirOwn(nav: Nav) {
    val context = LocalContext.current
    BeginPage("Make an organization", { nav.back() }, foot = { Button("Continue", { SignInFlow.start(context, then = Then.MAKE) }, Modifier.fillMaxWidth(), big = true) }) {
        Lead("New organizations are made from your individual account. Choose it on the next page: it has no organization after its name.")
    }
}

/** Who else is in it: once, as it was opened for the first time. */
@Composable
fun OrgWelcomeScreen(nav: Nav) {
    val org = Beetle.repo.me.collectAsState().value?.org
    if (org == null) { LaunchedEffect(Unit) { nav.drop(Screen.OrgWelcome) }; return }
    val m: InviteModel = viewModel(key = "invite:welcome:${org.orgId}") { InviteModel() }
    LaunchedEffect(Unit) { Beetle.prefs.orgGreeted = true }                  // (Who made it isn't told that they are in it.)
    BeginPage("Who else is in ${org.title}?", foot = { Button(if (m.sent > 0) "Done" else "Skip for now", { nav.drop(Screen.OrgWelcome) }, Modifier.fillMaxWidth(), look = if (m.sent > 0) Look.Primary else Look.Secondary, big = true) }) {
        InviteBox(m)
    }
}
