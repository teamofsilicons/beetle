package com.teamofsilicons.beetle.org

import com.teamofsilicons.beetle.data.Account
import com.teamofsilicons.beetle.data.Who
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

// What Beetle says of organizations (docs/organizations.md, section 9).

/** Where an account is. */
@Serializable
data class Space(val kind: String = "individual", val name: String = "", @SerialName("org_id") val orgId: String? = null, @SerialName("logo_url") val logo: String? = null)

/** The organization of an account, and what the person is there. */
@Serializable
data class Org(
    @SerialName("org_id") val orgId: String = "", val name: String = "", @SerialName("logo_url") val logo: String? = null,
    val role: String? = null, @SerialName("manage_admins") val manageAdmins: Boolean = false,
    val teams: List<MyTeam> = emptyList(),
    /** ok, old (Silicon Organizations isn't answering), sign_in (they have to sign in again to change something), blocked. */
    val state: String = "ok",
) {
    val title: String get() = name.ifBlank { orgId }
}

@Serializable
data class MyTeam(val id: String = "", val name: String = "", val admin: Boolean = false)

/** What this account may do. Pages show and hide by this, never by the role. */
@Serializable
data class Can(
    val home: Boolean = true, val usage: Boolean = true, val configure: Boolean = true, val make: Boolean = true, val ask: Boolean = false,
    val invite: Boolean = false, val members: String? = null, val teams: Boolean = false, @SerialName("team_admin") val teamAdmin: List<String> = emptyList(),
    val settings: Boolean = false, val activity: String? = null, val security: Boolean = false, val owners: Boolean = false, val bring: Boolean = false,
)

/** An organization's picture as a face in a list. */
fun orgWho(orgId: String, name: String, logo: String?) = Who(id = "org:$orgId", name = name.ifBlank { orgId }, pfp = logo, kind = "org", uuid = "org:$orgId")

fun roleName(role: String?): String = when (role) { "owner" -> "Owner"; "admin" -> "Admin"; "member" -> "Member"; else -> "" }

// ---------- the accounts on this phone ----------

@Serializable
data class Unread(val chats: Int = 0, val calls: Int = 0) { val all: Int get() = chats + calls }

@Serializable
data class NotifyNow(val muted: Boolean = false, @SerialName("muted_until") val until: String? = null, @SerialName("quiet_now") val quiet: Boolean = false)

@Serializable
data class DeviceAccount(
    val account: Account = Account(), val space: Space = Space(), val role: String? = null, val chosen: Boolean = true,
    val state: String = "ok", val why: String? = null, val unread: Unread = Unread(), val notify: NotifyNow = NotifyNow(),
)

/** An organization they are in with no sign-in for it on this phone. */
@Serializable
data class OrgBeside(@SerialName("org_id") val orgId: String = "", val name: String = "", @SerialName("logo_url") val logo: String? = null, @SerialName("work_account") val account: Account = Account(), val role: String? = null) {
    val who: Who get() = orgWho(orgId, name, logo)
}

/** An organization asked them to come in. */
@Serializable
data class Invite(
    val id: String = "", @SerialName("org_id") val orgId: String = "", @SerialName("org_name") val name: String = "", @SerialName("logo_url") val logo: String? = null,
    val handle: String = "", val teams: List<String> = emptyList(), val by: Named = Named(), @SerialName("ends_at") val endsAt: String? = null, val url: String = "",
    // As whoever invited sees it.
    val to: String = "", val status: String = "pending", val admin: Boolean = false, @SerialName("sent_at") val sentAt: String? = null,
) {
    val who: Who get() = orgWho(orgId, name, logo)
    val title: String get() = name.ifBlank { orgId }
}

@Serializable
data class Named(val name: String = "", val pfp: String? = null, val id: String = "", val uuid: String? = null) { val who: Who get() = Who(id = id, name = name, pfp = pfp, uuid = uuid, kind = "carbon") }

/** There is a sign-in of their own, and they never chose to use Beetle with it. */
@Serializable
data class NotChosen(val id: String = "")

@Serializable
data class DeviceAccounts(
    val max: Int = 10, val accounts: List<DeviceAccount> = emptyList(), val orgs: List<OrgBeside> = emptyList(), val invites: List<Invite> = emptyList(),
    /** Silicon Organizations didn't answer: the two lists above may be missing some. */
    val away: Boolean = false,
    val individual: NotChosen? = null,
)
