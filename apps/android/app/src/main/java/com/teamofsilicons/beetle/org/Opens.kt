package com.teamofsilicons.beetle.org

import com.teamofsilicons.beetle.settings.SettingsPart
import com.teamofsilicons.beetle.ui.Screen
import kotlinx.serialization.Serializable

/** What a notice about an organization says: who asks to come in, what was answered. Locked on its way like a message's words (notify/Sealed.kt). */
@Serializable
data class OrgNews(val title: String = "", val text: String = "") {
    companion object {
        /** In words of our own, where Beetle's didn't come: [what] happened, in [place]. */
        fun of(what: String?, place: String?): OrgNews = when (what) {
            "asked" -> OrgNews("Somebody asks to be let in", "Open Beetle to see who, and to answer.")
            "let_in" -> OrgNews("You’ve been let in", "Open Beetle to see where.")
            "silicon_asked" -> OrgNews("Somebody asks for a silicon", "Open Beetle to see which, and to answer.")
            "silicon_answered" -> OrgNews("Your request for a silicon was answered", "Open Beetle to see the answer.")
            "owner_offer" -> OrgNews("You’re offered ownership of ${place ?: "an organization"}", "You can accept or decline.")
            else -> OrgNews("Something new in ${place ?: "Beetle"}", "Open Beetle to see it.")
        }
    }
}

/** Beetle's own addresses, as its notices say them, and the pages of this app they are (docs/organizations.md, 9). */
object Opens {
    /** The page at [address] ("/#/org/invites", "/#/s/pebble.acme/settings/who"). Null for just Beetle, and for one this app doesn't know. */
    fun at(address: String?): Screen? {
        val way = address?.substringAfter('#', "")?.substringBefore('?')?.trim('/')?.split('/')?.filter { it.isNotEmpty() } ?: return null
        val second = way.getOrNull(1)
        return when (way.firstOrNull()) {
            "s" -> second?.let { h -> if (way.getOrNull(2) != "settings") Screen.Chat("s:$h") else if (way.getOrNull(3) == "who") Screen.WhoUses(h) else Screen.Info("s:$h") }
            "org" -> when (second) {
                null -> Screen.Section(SettingsPart.Org)
                "new" -> Screen.MakeOrg
                "invite" -> way.getOrNull(2)?.let(Screen::Invited)
                "join" -> way.getOrNull(2)?.let(Screen::JoinOrg)
                "members" -> way.getOrNull(2)?.let(Screen::OrgMember) ?: Screen.Section(SettingsPart.OrgMembers)
                "teams" -> way.getOrNull(2)?.let(Screen::OrgTeam) ?: Screen.Section(SettingsPart.OrgTeams)
                else -> (SettingsPart.named("org-$second") ?: SettingsPart.Org).screen
            }
            "invite" -> second?.let(Screen::GuestIn)
            "accounts" -> if (second == "add") Screen.AddAccount else null
            "requests" -> second?.let(Screen::SiliconAsk)
            "settings" -> SettingsPart.named(second)?.screen ?: Screen.Settings
            else -> null
        }
    }
}
