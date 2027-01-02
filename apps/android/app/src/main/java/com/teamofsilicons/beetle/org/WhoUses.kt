package com.teamofsilicons.beetle.org

import com.teamofsilicons.beetle.ui.LocalGround
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.runtime.rememberCoroutineScope
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.data.SiliconSpec
import com.teamofsilicons.beetle.data.json
import com.teamofsilicons.beetle.data.decode
import com.teamofsilicons.beetle.home.PageBody
import com.teamofsilicons.beetle.net.Api
import com.teamofsilicons.beetle.net.ApiError
import com.teamofsilicons.beetle.ui.Avatar
import com.teamofsilicons.beetle.ui.Button
import com.teamofsilicons.beetle.ui.Card
import com.teamofsilicons.beetle.ui.ListRow
import com.teamofsilicons.beetle.ui.Look
import com.teamofsilicons.beetle.ui.Nav
import com.teamofsilicons.beetle.ui.Ph
import com.teamofsilicons.beetle.ui.Screen
import com.teamofsilicons.beetle.ui.SectionLabel
import com.teamofsilicons.beetle.ui.Told
import com.teamofsilicons.beetle.ui.Toggle
import com.teamofsilicons.beetle.ui.TopBar
import com.teamofsilicons.beetle.ui.Type
import com.teamofsilicons.beetle.ui.Ui
import com.teamofsilicons.beetle.ui.bare
import com.teamofsilicons.beetle.ui.chat.ShareSheet
import com.teamofsilicons.beetle.ui.rememberSilicon
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

// Who can use a silicon of an organization (docs/organizations.md, 4.14; web/org-who.js): the page of one, and the same question
// where one is made.

/** As it is sent: a null [Chosen.who] says "like the rest". */
fun Chosen.wire(): JsonObject = JsonObject(mapOf(
    "who" to (who?.let(::JsonPrimitive) ?: JsonNull), "teams" to JsonArray(teams.map(::JsonPrimitive)), "people" to JsonArray(people.map(::JsonPrimitive)),
))

/** Who made a silicon, where that alone lets them use it. */
class Maker(val uuid: String, val name: String, val me: Boolean)
fun makerOf(uuid: String?, people: List<Member>, me: String?): Maker? = people.firstOrNull { it.uuid == uuid }?.takeIf { !it.runs }?.let { Maker(it.uuid, it.title, it.uuid == me) }

/** Who can use one whatever is chosen. */
fun alwaysCan(maker: Maker?): (Member) -> String? = { m ->
    if (m.runs) "${roleName(m.role)}, always" else if (maker != null && m.uuid == maker.uuid) "${if (maker.me) "You" else "Made it"}, always" else null
}

object UseWords {
    fun always(maker: Maker?) = when { maker == null -> "Owners and admins can always use it."; maker.me -> "You, owners and admins can always use it."; else -> "Owners, admins and ${maker.name}, who made it, can always use it." }
    fun nobody(maker: Maker?) = if (maker == null) "Nobody yet, so only owners and admins can use it." else "Nobody yet, so only ${if (maker.me) "you" else maker.name}, owners and admins can use it."
    fun only(name: String, org: String) = "Only these people can talk to $name. $org’s other silicons can still read its files, so don’t keep secrets in it."
    fun rest(now: String?) = when (now) { null -> "As its owners and admins decide for new silicons."; "everyone" -> "Now: everyone."; else -> "Now: only who is chosen." }
    fun lost(names: List<String>, silicon: String) = if (names.isEmpty()) "Saved." else "${if (names.size > 2) "${names[0]} and ${names.size - 1} others" else listed(names)} can’t use $silicon any more."
    fun why(why: String?, teams: List<Team>, org: String): String = when {
        why == "everyone" -> "Everyone in $org"; why == "owner" -> "Owner"; why == "admin" -> "Admin"; why == "maker" -> "Made it"; why == "person" -> "Chosen"
        why?.startsWith("team:") == true -> teams.firstOrNull { it.id == why.removePrefix("team:") }?.name ?: "In a team"
        else -> ""
    }
}

/** Three ways, as one question. [now]: what the organization decided for all that say nothing of their own. */
@Composable
fun UseWays(use: Chosen, now: String?, name: String, org: String, teams: List<Team>, people: List<Member>, maker: Maker?, onSet: (Chosen) -> Unit) {
    var picking by remember { mutableStateOf(false) }
    Ways {
        Way("Like the rest of $org", UseWords.rest(now), use.who == null) { if (use.who != null) onSet(Chosen()) }
        Way("Everyone in $org", on = use.who == "everyone") { if (use.who != "everyone") onSet(Chosen("everyone")) }
        Way("Only who I choose", on = use.who == "chosen", divider = false, more = {
            if (use.none) Text(UseWords.nobody(maker), style = Type.small, modifier = Modifier.padding(bottom = 10.dp))
            ChosenChips(use, teams, people, add = "Add teams or people", onAdd = { picking = true }, onChange = onSet)
            Text(UseWords.only(name, org), style = Type.small, modifier = Modifier.padding(top = 10.dp))
        }) { if (use.who != "chosen") picking = true }
    }
    if (picking) PickWho("Who can use $name?", use, teams, people, { picking = false }, always = alwaysCan(maker)) { picking = false; onSet(it) }
}

/** The part "Who can use it" of a silicon's settings. */
@Composable
fun WhoUsesScreen(handle: String, nav: Nav) {
    val (spec, took) = rememberSilicon(handle)
    val me = Beetle.repo.me.collectAsState().value
    val org = me?.org
    val book = Orgs.book
    val page = book.who(handle)
    var everybody by rememberSaveable { mutableStateOf(false) }
    var out by remember { mutableStateOf<Guest?>(null) }
    val share = if (spec?.letsIn == true) book.share(handle) else null
    val name = spec?.name ?: Beetle.repo.item("s:$handle")?.title ?: handle

    /** At once, and for ten seconds the way back. */
    fun save(use: Chosen? = null, open: Boolean? = null, back: (() -> Unit)? = null) {
        val was = page.value ?: return
        page.set(was.copy(use = use ?: was.use, open = open ?: was.open))
        doing {
            try {
                val got = Beetle.api.put("/api/silicons/${Api.enc(handle)}/who", if (use != null) json("use" to use.wire()) else json("open" to open)).decode<WhoUses>()
                page.set(got)
                Orgs.changed("silicons")
                Told.say(UseWords.lost(got.lost, name), if (back != null) "Undo" else null, secs = if (back != null) 10 else 4) { back?.invoke() }
            } catch (e: ApiError) { page.set(was); throw e }
        }
    }

    Column(Modifier.fillMaxSize().background(LocalGround.current)) {
        TopBar("Who can use $name", onBack = { nav.back() })
        PageBody {
            if (org == null) return@PageBody
            Live(page, book.teams, book.members) {
                val who = page.value!!
                val teams = book.teams.value!!.teams
                val people = book.members.value!!.members
                // Only while they may make silicons: Beetle knows.
                val maker = makerOf(who.people.firstOrNull { it.why == "maker" }?.uuid, people, me.account?.uuid)
                Spacer(Modifier.height(14.dp))
                UseWays(who.use, who.orgUse, name, org.title, teams, people, maker) { next -> val was = who.use; save(use = next) { save(use = was) } }
                Hint(UseWords.always(maker))

                SectionLabel(if (who.all) "Who that is now: ${plural(who.people.size, "person", "people")}" else "Who that is now")
                val shown = if (everybody) who.people else who.people.take(6)
                Card {
                    shown.forEach { p ->
                        ListRow(p.name, leading = { Avatar(p.who, size = 34.dp) }, divider = p != shown.last() || who.people.size > shown.size, trailing = { Text(UseWords.why(p.why, teams, org.title), style = Type.small) })
                    }
                    if (who.people.size > shown.size) ListRow("All ${who.people.size}", icon = Ph.CaretDown, divider = false) { everybody = true }
                }
                if (!who.all) Hint("Others you don’t see may be able to use it too.")

                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Bottom) {
                    SectionLabel("Guests", Modifier.weight(1f))
                    if (spec?.can?.guests == true) Act("Invite", look = Look.Ghost, icon = Ph.UserPlus) { nav.go(Screen.LetIn(handle)) }
                }
                share?.value?.asked?.takeIf { it.isNotEmpty() }?.let { asked -> AskedCard(handle, name, asked, { "asks to talk to $name" }) { share.set(it); page.read() }; Spacer(Modifier.height(10.dp)) }
                if (who.guests.isEmpty()) Hint("Nobody from outside ${org.title} talks to $name.", first = true)
                else Card { who.guests.forEach { g -> GuestRow(g, g != who.guests.last()) { out = g } } }

                out?.let { g -> TakeGuestOut(handle, name, g, { out = null }) { page.read() } }

                SectionLabel("Who can write to it")
                Card {
                    ListRow(
                        "Anyone", detail = if (who.open) "Everybody with a Silicon Account can write to $name." else "Off: only who can use it, its guests and ${org.title}’s other silicons. Anyone else is told so.", divider = false,
                        trailing = { Toggle(who.open, { on -> save(open = on) { save(open = !on) } }, enabled = !LocalAway.current) },
                    )
                }
                Hint(oneHome(org.title))
                Spacer(Modifier.height(24.dp))
            }
        }
    }
    // Who waits is beside the page: without it the rest is still there.
    LaunchedEffect(share) { share?.read(); if (share != null) book.news.collect { share.read() } }
    LaunchedEffect(page.value?.use) { if (spec != null && page.value != null && spec.use != page.value!!.use) took(spec.copy(use = page.value!!.use)) }
}

/** A line under a card, about it. */
@Composable
fun Hint(text: String, first: Boolean = false) = Text(text, style = Type.small, modifier = Modifier.padding(start = 4.dp, end = 4.dp, top = if (first) 0.dp else 8.dp))

/** Somebody from outside who talks to a silicon. */
@Composable
fun GuestRow(g: Guest, divider: Boolean, about: String? = null, onOut: () -> Unit) =
    FaceRow({ Avatar(g.who, size = 34.dp) }, g.title, about ?: listOfNotNull(bare(g.id), g.by?.name?.takeIf { it.isNotBlank() }?.let { "let in by $it" }, instant(g.since)?.let { day(it) }).joinToString(" · "), divider) { Button("Take out", onOut, Modifier.semantics { contentDescription = "Take ${g.title} out" }, look = Look.Secondary, enabled = !LocalAway.current) }

/** Asked first: they can't simply be put back, only invited again. */
@Composable
fun TakeGuestOut(handle: String, name: String, g: Guest, onDone: () -> Unit, then: suspend () -> Unit) {
    var busy by remember { mutableStateOf(false) }
    Confirm("Take ${g.title} out?", "${g.title} can’t talk to $name any more. To come back, ${g.title} needs a new invitation.", "Take out", onDone, danger = true, busy = busy) {
        busy = true
        doing({ busy = false }) { Beetle.api.delete("/api/silicons/${Api.enc(handle)}/share/guests/${Api.enc(g.id)}"); onDone(); Told.say("${g.title} can’t talk to $name any more."); then() }
    }
}

/** The same question where one is made. [name]: what it is called so far. */
@Composable
fun UseField(use: Chosen, name: String, onSet: (Chosen) -> Unit) {
    val me = Beetle.repo.me.collectAsState().value
    val org = me?.org ?: return
    val book = Orgs.book
    val reads = listOf(book.inside, book.teams, book.members)
    suspend fun read() = coroutineScope { reads.map { async { it.read() } }.awaitAll() }
    LaunchedEffect(Unit) { launch { read() } }
    val teams = book.teams.value?.teams
    val people = book.members.value?.members
    val maker = makerOf(me.account?.uuid, people.orEmpty(), me.account?.uuid)
    Column(Modifier.padding(top = 18.dp)) {
        Text("Who can use it?", style = Type.label, modifier = Modifier.padding(start = 2.dp, bottom = 6.dp))
        val problem = reads.firstNotNullOfOrNull { it.problem }
        if (teams != null && people != null) UseWays(use, book.inside.value?.settings?.use, name.ifBlank { "it" }, org.title, teams, people, maker, onSet)
        else if (problem != null) Failed(problem) { Beetle.scope.launch { read() } }
        else Lines(3)
        Hint(UseWords.always(maker))
        Hint("${oneHome(org.title)} $TELL_ONLY")
    }
}
