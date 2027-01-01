package com.teamofsilicons.beetle.call

import com.teamofsilicons.beetle.data.CallAdded
import com.teamofsilicons.beetle.data.Features
import com.teamofsilicons.beetle.data.GroupCall
import com.teamofsilicons.beetle.data.NotRung
import com.teamofsilicons.beetle.data.RingAccount
import com.teamofsilicons.beetle.data.RingCall
import com.teamofsilicons.beetle.data.Who

// Who comes to a call that is on and who leaves it: adding somebody (`POST /api/calls/:ringid/invite`), taking somebody
// off it (`…/remove`), one that goes on in a group and can still be joined (`…/join`), and how a call that grew or shrank
// is shown. The iPhone's and the Mac's own is apps/apple/Shared/Core/CallAdding.swift; nothing of Android is in here.
// Ring's own rules: whoever is on a call may add others. Whoever placed it may take anybody off it, the others those they
// added; for one who is still being rung, that stops the ring.

/** As many as Beetle takes at once. */
const val MOST_ADDED = 20

/** Someone else on a call of several: [on] it, or still being rung. [may]: the carbon can take them off it, or stop their ring. */
data class Face(val who: Who, val on: Boolean, val may: Boolean = false)

/** What a call goes by: who it is with, or everybody's names. */
data class CallTitle(val who: Who, val title: String, val group: Boolean = false)

private val Who.key: String get() = uuid?.ifBlank { null } ?: id

/** The ids of everybody on it or still rung, the carbon's own too: nobody of them can be added. */
val RingCall.there: Set<String>
    get() = (participants.filter { it.state == "joined" }.map { it.account.id } + invitations.filter { it.state == "ringing" }.mapNotNull { it.to?.id }).toSet()

/**
 * Who else is on a call of several: joined, or still rung, in the order they were rung. [me]: the carbon's key. [asking]:
 * those Beetle was asked to ring and has not answered about. [known]: as the carbon's own chats call them.
 */
fun RingCall.seats(me: String, asking: List<Who> = emptyList(), known: (Who) -> Who = { it }): List<Face> {
    if (invitations.size < 2 && asking.isEmpty()) return emptyList()
    val out = LinkedHashMap<String, Face>()
    for (a in listOf(createdBy) + invitations.map { it.to }) {
        if (a == null || a.key.isBlank() || a.key == me || a.key in out) continue
        val on = participants.any { it.state == "joined" && it.account.key == a.key }
        if (on || invitations.any { it.state == "ringing" && it.to?.key == a.key }) out[a.key] = Face(known(a.who), on, may = mayRemove(a, me))
    }
    return out.values + asking.filter { w -> out.values.none { it.who.id == w.id } }.map { Face(it, on = false) }
}

/**
 * The same, with what the call goes by as people come and go. [began]: what it went by at first; null for a chat's own
 * call, which keeps the chat's name. No name in the answer: it stays as it is.
 */
fun RingCall.seated(me: String, asking: List<Who>, began: CallTitle?, known: (Who) -> Who = { it }): Pair<List<Face>, CallTitle?> {
    val people = seats(me, asking, known)
    if (began == null) return people to null
    if (invitations.size < 2 && asking.isEmpty()) return emptyList<Face>() to began
    val one = people.firstOrNull() ?: return emptyList<Face>() to null
    if (people.size == 1) {
        val same = one.who.id == began.who.id
        // Alone on it while somebody is still rung: that they are not there yet has to show.
        return (if (one.on || state == "ringing") emptyList() else people) to
            CallTitle(if (same) began.who else one.who, if (same && began.title.isNotBlank()) began.title else one.who.label)
    }
    val title = Calls.namesOf(people.map { it.who.label })
    return people to CallTitle(Who(id = ringid, name = title), title, group = true)
}

/** Whether the carbon ([me]: their key) may take this one off the call, or stop their ring. Ring has the last word. */
fun RingCall.mayRemove(them: RingAccount, me: String): Boolean =
    me.isNotBlank() && them.key.isNotBlank() && them.key != me && (createdBy?.key == me || invitations.any { it.to?.key == them.key && it.from?.key == me })

/** Somebody took the carbon off it: no hanging up of their own. */
fun RingCall.wasRemoved(me: String): Boolean = participants.any { it.removed && it.state != "joined" && it.account.key == me }

/** The carbon themself on it: by their account, else as whoever placed it, or was rung here ([invitation]). */
fun RingCall.meAmong(account: String?, incoming: Boolean, invitation: String?): RingAccount? =
    (listOf(createdBy) + invitations.map { it.to } + participants.map { it.account }).filterNotNull().firstOrNull { it.id.isNotBlank() && it.id == account }
        ?: if (incoming) invitations.firstOrNull { it.invitationId == invitation }?.to else createdBy

/** Whose ring is over, of those added from here ([added], by invitation), and how it ended. */
data class Settled(val invitation: String, val who: Who, val state: String)

fun RingCall.settled(added: Map<String, Who>): List<Settled> = invitations.mapNotNull { i -> if (i.state == "ringing") null else added[i.invitationId]?.let { Settled(i.invitationId, it, i.state) } }

/** Who was not rung. One who is on it or rung all the same (asked again after a break, or added by somebody else meanwhile) is not missing. */
val CallAdded.missed: List<NotRung> get() = call.there.let { there -> notRung.filter { it.id !in there } }

/** Those of [who] that were rung, by their invitation. */
fun CallAdded.rung(who: List<Who>): Map<String, Who> {
    val no = missed.map { it.id }.toSet()
    return who.filter { it.id !in no }.mapNotNull { w -> call.invitations.lastOrNull { it.to?.id == w.id }?.let { it.invitationId to w } }.toMap()
}

/** Ring lets whoever is on a call add to it: while it is on, and while it still rings for the one who placed it. */
fun canAdd(ui: CallUi, features: Features): Boolean = features.addToCall && stands(ui)

/** It is there to be added to, or taken from. (Joining again: for Ring they are on it all along.) */
fun stands(ui: CallUi): Boolean = ui.ringid != null && (ui.phase == Phase.Ringing || ui.phase == Phase.On || (ui.phase == Phase.Joining && ui.answeredAt != null))

// ---------- what is said of it ----------

private fun onAnother(who: List<String>) = "${Calls.namesOf(who)} ${if (who.size == 1) "is" else "are"} on another call."

/** Who was not rung, and why in a few words. */
fun notRungWords(missed: List<NotRung>): String? {
    val (busy, rest) = missed.filter { it.label.isNotBlank() }.partition { it.code == "busy" }
    return listOfNotNull(
        busy.takeIf { it.isNotEmpty() }?.let { onAnother(it.map(NotRung::label)) },
        rest.takeIf { it.isNotEmpty() }?.let { l -> "Couldn’t ring ${Calls.namesOf(l.map(NotRung::label))}." + (l.singleOrNull()?.message?.ifBlank { null }?.let { " $it" } ?: "") },
    ).joinToString(" ").ifBlank { null }
}

/** Who was rung and did not come. Nothing of those who did, or whose ring was only put away. */
fun didNotCome(over: List<Settled>): String? {
    fun those(state: String) = over.filter { it.state == state }.map { it.who.label }.takeIf { it.isNotEmpty() }
    return listOfNotNull(
        those("declined")?.let { "${Calls.namesOf(it)} declined." },
        those("missed")?.let { "${Calls.namesOf(it)} didn’t pick up." },
        those("busy")?.let(::onAnother),
    ).joinToString(" ").ifBlank { null }
}

/** Those still being rung while the call is on, in a line. */
fun stillRung(ui: CallUi): String? =
    if (ui.over || ui.phase == Phase.Ringing || ui.phase == Phase.Starting) null else ui.people.filter { !it.on }.map { it.who.label }.takeIf { it.isNotEmpty() }?.let { "Ringing ${Calls.namesOf(it)}…" }

/** "Ana and Nova are on a call". */
val GroupCall.words: String
    get() {
        val names = on.map { if (it.isSilicon) it.label else it.label.trim().split(Regex("\\s+")).first() }
        if (names.isEmpty()) return "A call is going on"
        val all = maxOf(count, names.size)
        // (Of many, Beetle may name only the first.)
        val first = minOf(2, names.size)
        val said = if (all > names.size) "${names.take(first).joinToString(", ")} and ${all - first} other${if (all - first == 1) "" else "s"}" else Calls.namesOf(names)
        return "$said ${if (all == 1) "is" else "are"} on a call"
    }
