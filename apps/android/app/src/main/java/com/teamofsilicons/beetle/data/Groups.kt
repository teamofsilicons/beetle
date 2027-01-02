package com.teamofsilicons.beetle.data

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject

// A group as Beetle tells of it (GET /api/chats/<id>): how many are in it, who may do what, who is invited, its link
// and who asks to come in. A Beetle from before this says none of it, and then the page shows what it always did.

/** How many are in a group: people and silicons. Whoever is only invited, or has no account any more, is not in it. */
@Serializable
data class GroupCount(val people: Int = 0, val silicons: Int = 0) {
    val all: Int get() = people + silicons

    /** "1 person", "5 people", "3 people, 2 silicons". */
    val words: String get() = listOfNotNull(
        when (people) { 0 -> null; 1 -> "1 person"; else -> "$people people" },
        when (silicons) { 0 -> null; 1 -> "1 silicon"; else -> "$silicons silicons" },
    ).joinToString(", ").ifEmpty { "Nobody" }

    companion object {
        /** Counted here, as Beetle does, when it did not say. */
        fun of(members: List<Who>): GroupCount {
            val all = members.filter { !it.pending && !it.deleted && !it.legacy }
            val silicons = all.count { it.isSilicon }
            return GroupCount(all.size - silicons, silicons)
        }
    }
}

/** What the one who looks may do in a group, as Beetle says. */
@Serializable
data class GroupMay(
    val name: Boolean = false, val description: Boolean = false, val picture: Boolean = false, val invite: Boolean = false,
    /** Make owners, take people out, and say who may do the rest. */
    val manage: Boolean = false,
    val leave: Boolean = false,
    /** Its only owner, who chooses the next one when they leave. */
    val heir: Boolean = false,
    /** It can be ended for everybody. */
    val end: Boolean = false,
)

/** What can be left to everyone in a group or kept to its owners, in the order it is shown. */
enum class GroupRule(val id: String, val label: String) {
    Name("name", "Change the name"),
    Description("description", "Change the description"),
    Picture("picture", "Change the picture"),
    Invite("invite", "Add people"),
}

/** Someone asked into a group who has not answered yet, and who asked them when Silicon DM says. */
@Serializable
data class GroupGuest(val id: String = "", val name: String = "", val pfp: String? = null, val kind: String? = null, val uuid: String? = null, val seed: String? = null, val deleted: Boolean = false, val by: Who? = null) {
    val who: Who get() = Who(id = id, name = name, pfp = pfp, kind = kind, uuid = uuid, seed = seed, deleted = deleted)
}

/** How many are in it: one number, wherever it is shown. */
val ChatInfo.number: GroupCount get() = count ?: GroupCount.of(members)
/** Who is in it. (To the apps Beetle still lists the invited among them.) */
val ChatInfo.inside: List<Who> get() = members.filter { !it.pending }
val ChatInfo.guests: List<GroupGuest> get() = (invited ?: members.filter { it.pending }.map { GroupGuest(it.id, it.name, it.pfp, it.kind, it.uuid, it.seed, it.deleted) }).filter { !it.deleted }
val ChatInfo.owners: Int get() = inside.count { it.owner && !it.deleted }
/** Who could own it next. */
val ChatInfo.heirs: List<Who> get() = inside.filter { !it.me && !it.deleted && !it.legacy }

// A Beetle from before `may` says only whether this is one of its owners.
val ChatInfo.mayName: Boolean get() = may?.name ?: canManage
val ChatInfo.mayDescribe: Boolean get() = may?.description ?: false
val ChatInfo.mayPicture: Boolean get() = may?.picture ?: canManage
val ChatInfo.mayInvite: Boolean get() = may?.invite ?: canManage
val ChatInfo.mayManage: Boolean get() = may?.manage ?: false
val ChatInfo.mayTakeOut: Boolean get() = may?.manage ?: canManage
val ChatInfo.mayLeave: Boolean get() = may?.leave ?: true

/** You first, then its owners, then who is there, then the rest by name. */
fun ChatInfo.sorted(here: Set<String>): List<Who> = inside.sortedWith(
    compareBy<Who> { (if (it.me) 0 else 4) + (if (it.owner) 0 else 2) + (if (it.id in here) 0 else 1) }.thenBy { it.label.lowercase() },
)

/** The link a group is joined by, and who used it and waits to be let in. */
@Serializable
data class GroupLink(
    /** Null while it has none. */
    val link: String? = null,
    /** Whoever opens it asks first, and is let in by someone there. */
    val ask: Boolean = false,
    val requests: List<Ask> = emptyList(),
) {
    @Serializable
    data class Ask(val id: String = "", val who: Who = Who())
}

/** What a group's link opens: the group as it is shown to who is not in it yet. */
@Serializable
data class GroupJoin(val group: Shown = Shown(), val by: Who? = null, val ask: Boolean = false, val me: State? = null, val chat: Chat? = null) {
    @Serializable
    data class Shown(val title: String = "", val description: String = "", val pfp: String? = null, val seed: String = "", val count: GroupCount? = null)
    @Serializable
    data class State(val state: String = "out")
    /** The chat, once they are in it. */
    @Serializable
    data class Chat(val id: String = "")

    /** in, asked, invited, or out. */
    val state: String get() = me?.state ?: "out"

    companion object {
        private val TOKEN = Regex("^/?#/join/([0-9a-f]{40})$")
        /** The token in a link of this Beetle's ("…/#/join/<40 letters and digits>"), or null. */
        fun token(url: String, base: String): String? {
            val at = base.trimEnd('/')
            return if (url.startsWith(at, ignoreCase = true)) TOKEN.find(url.substring(at.length))?.groupValues?.get(1) else null
        }
    }
}

/**
 * Why a file in a chat can't be opened, in Beetle's own words (server/latecomers.js). Anything else that goes wrong
 * with a file (no network, a Beetle that is restarting) is not one of these, and is tried again as ever.
 */
data class FileRefusal(val code: String, val words: String) {
    /** Nothing will bring it back. */
    val over: Boolean get() = code == "file_gone"

    companion object {
        private val CODES = setOf("file_gone", "file_closed", "sender_away", "share_pending", "not_in_chat", "file_busy")

        /** From what Beetle answered: `{ error: { code, message, hint } }`. */
        fun of(body: String): FileRefusal? {
            val e = (runCatching { BeetleJson.parseToJsonElement(body) }.getOrNull() as? JsonObject)?.obj("error") ?: return null
            val code = e.str("code")?.takeIf { it in CODES } ?: return null
            return FileRefusal(code, listOfNotNull(e.str("message"), e.str("hint")).joinToString(" "))
        }
    }
}
