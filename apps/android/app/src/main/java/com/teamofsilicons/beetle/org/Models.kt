package com.teamofsilicons.beetle.org

import com.teamofsilicons.beetle.data.Account
import com.teamofsilicons.beetle.data.Who
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.builtins.serializer
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.JsonTransformingSerializer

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
    val handle: String = "", @Serializable(with = NamesOnly::class) val teams: List<String> = emptyList(), val by: Named = Named(), @SerialName("ends_at") val endsAt: String? = null, val url: String = "",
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

/** Names, also where each comes with its id. */
internal object NamesOnly : JsonTransformingSerializer<List<String>>(ListSerializer(String.serializer())) {
    override fun transformDeserialize(element: JsonElement): JsonElement =
        if (element is JsonArray) JsonArray(element.mapNotNull { (it as? JsonObject)?.get("name") ?: it as? JsonPrimitive }) else JsonArray(emptyList())
}

// ---------- making one, and coming into one ----------

/** Whether an id can be had, and what is free in its place. */
@Serializable
data class Available(val available: Boolean = false, val why: String? = null, val ideas: List<String> = emptyList())

/** An organization by its name and picture alone. */
@Serializable
data class OrgShort(@SerialName("org_id") val orgId: String = "", val name: String = "", @SerialName("logo_url") val logo: String? = null) {
    val who: Who get() = orgWho(orgId, name, logo)
    val title: String get() = name.ifBlank { orgId }
}

/** What making one or joining one answers: the account in it, which is opened with a tap at Silicon Accounts. [state]: how far it is, or "asked" where its admins let people in. */
@Serializable
data class OrgCome(val state: String? = null, val org: OrgShort = OrgShort(), @SerialName("work_account") val account: Account? = null)

@Serializable
data class LogoSent(@SerialName("logo_id") val id: String = "", val url: String? = null)

/** What a link to an organization says to who opens it. */
@Serializable
data class LinkSeen(
    val org: OrgShort = OrgShort(), val by: Named = Named(), @Serializable(with = NamesOnly::class) val teams: List<String> = emptyList(),
    val ask: Boolean = false, @SerialName("ends_at") val endsAt: String? = null, val me: LinkMe? = null,
)

/** new, member, asked or individual_only. [signIn]: this sign-in is from before organizations, and Silicon Accounts asks once more first. */
@Serializable
data class LinkMe(val id: String = "", val state: String = "new", val handle: String = "", @SerialName("sign_in") val signIn: String? = null)

// ---------- an organization from inside ----------

/** What somebody may do with a silicon. Pages show and hide by this, never by the role. */
@Serializable
data class SiliconCan(
    val use: Boolean = true, val manage: Boolean = true, val log: Boolean = true, val files: Boolean = true,
    /** Say who can use it; let guests in; take it off Beetle. */
    val who: Boolean = false, val guests: Boolean = true, val remove: Boolean = true,
)

@Serializable
data class Team(
    val id: String = "", val name: String = "", val description: String? = null, val members: List<String> = emptyList(), val admins: List<String> = emptyList(),
    /** One whose members are admins at Silicon Organizations. */
    @SerialName("admin_team") val adminTeam: Boolean = false, val silicons: List<String> = emptyList(), val rights: List<String> = emptyList(),
)

@Serializable
data class Teams(val teams: List<Team> = emptyList())

/** A link that lets people in. */
@Serializable
data class OrgLink(
    val id: String = "", val url: String = "", val teams: List<Named> = emptyList(), val max: Int? = null, val used: Int = 0, @SerialName("ends_at") val endsAt: String? = null,
    val ask: Boolean = false, val by: Named = Named(),
    /** on, off, over, or by_hand (its maker is signed in nowhere, so who opens it waits for a yes); and why it isn't on. */
    val state: String = "on", val why: String? = null,
)
