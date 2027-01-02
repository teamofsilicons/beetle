package com.teamofsilicons.beetle.data

/** Who this phone is signed in as. [detail] is under their name: the id, or what kind of account it is. */
data class AccountHere(val who: Who, val detail: String? = null) { val id: String get() = who.uuid ?: who.id }

/**
 * The accounts on this phone, in the order they are shown behind the photo over the chats (ui/ChatsBars.kt). This is the one
 * place to fill once Beetle can be signed in to several (your own, and those of your organizations).
 */
object Accounts {
    fun here(me: Me?): List<AccountHere> = listOfNotNull(me?.account?.let { a -> AccountHere(a.asWho(), a.id.ifBlank { null }) })

    /** The one Beetle shows now. */
    fun now(me: Me?): String? = here(me).firstOrNull()?.id

    /** Another one was chosen. */
    fun choose(a: AccountHere, me: Me?) { if (a.id == now(me)) return }
}

fun Account.asWho() = Who(id = id, name = name, pfp = pfpUrl, uuid = uuid, kind = "carbon")
