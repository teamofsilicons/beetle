package com.teamofsilicons.beetle.settings

import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.data.Me
import com.teamofsilicons.beetle.home.accounts
import com.teamofsilicons.beetle.org.Orgs
import com.teamofsilicons.beetle.ui.Ph
import com.teamofsilicons.beetle.ui.Screen

// What Settings is made of: the same sections, in the same order and words, as on the web and on a computer, each
// with a page of its own, and every setting in them by the words somebody would look for it with.

enum class SettingsPart(val id: String, val label: String, val icon: String) {
    General("general", "General", Ph.GearSix),
    Notifications("notifications", "Notifications", Ph.Bell),
    Calls("calls", "Calls", Ph.Phone),
    Storage("storage", "Storage", Ph.HardDrive),
    // The organization of this account (org/): which of them there are goes by what this person may do in it.
    Org("org", "Overview", Ph.Buildings),
    OrgProfile("org-profile", "Profile", Ph.IdentificationCard),
    OrgMembers("org-members", "Members", Ph.Users),
    OrgTeams("org-teams", "Teams", Ph.UsersThree),
    OrgInvites("org-invites", "Invitations and links", Ph.EnvelopeSimple),
    OrgSilicons("org-silicons", "Silicons", Ph.Sparkle),
    OrgHome("org-home", "Home and usage", Ph.HouseSimple),
    OrgGuests("org-guests", "Guests", Ph.UserPlus),
    OrgActivity("org-activity", "Activity", Ph.ChartBar),
    OrgSecurity("org-security", "Security", Ph.ShieldCheck),
    OrgOwners("org-owners", "Ownership", Ph.Crown),
    OrgLeave("org-leave", "Leave", Ph.SignOut),
    Home("home", "Home", Ph.HouseSimple),
    Silicons("silicons", "Your silicons", Ph.Robot),
    Widgets("widgets", "Widgets", Ph.SquaresFour),
    Computer("computer", "What silicons may do", Ph.DeviceMobile),
    Account("account", "Account", Ph.UserCircle),
    Devices("devices", "Devices", Ph.Devices),
    Privacy("privacy", "Privacy", Ph.LockSimple),
    Data("data", "Your data", Ph.Folder),
    Blocked("blocked", "Blocked", Ph.Prohibit),
    Rules("rules", "Rules and reports", Ph.Flag),
    Updates("updates", "Updates and apps", Ph.DownloadSimple),
    Help("help", "Help", Ph.Question);

    /** The page it is. Two of them had one before Settings did, and other places open those. */
    val screen: Screen get() = when (this) { Computer -> Screen.PhoneTools; Devices -> Screen.Devices; else -> Screen.Section(this) }

    companion object {
        /** How the list is grouped, each group under its heading. The organization's has its name. */
        val GROUPS = listOf(
            null to listOf(General, Notifications, Calls, Storage),
            "Organization" to listOf(Org, OrgProfile, OrgMembers, OrgTeams, OrgInvites, OrgSilicons, OrgHome, OrgGuests, OrgActivity, OrgSecurity, OrgOwners, OrgLeave),
            "Silicons" to listOf(Home, Silicons, Widgets),
            "This phone" to listOf(Computer),
            "Account" to listOf(Account, Devices, Privacy, Data, Blocked, Rules, Updates, Help),
        )

        /** Those of them [me] has. [offered]: somebody offers them ownership of the organization. */
        fun groups(me: Me?, offered: Boolean = false): List<Pair<String?, List<SettingsPart>>> {
            val org = me?.org
            fun has(p: SettingsPart): Boolean = when (p) {
                Org, OrgProfile, OrgMembers, OrgTeams, OrgSilicons, OrgLeave -> org != null
                OrgInvites -> org != null && me.can.invite
                OrgHome, OrgGuests -> org != null && me.can.settings
                OrgActivity -> org != null && (me.can.activity == "all" || me.can.activity == "teams")
                OrgSecurity -> org != null && me.can.security
                OrgOwners -> org != null && (me.can.owners || offered)
                // An organization's silicons are in its own part, and its Home is there for who may see it.
                Silicons -> org == null
                Home -> org == null || me.can.home
                else -> true
            }
            return GROUPS.mapNotNull { (title, parts) -> parts.filter(::has).takeIf { it.isNotEmpty() }?.let { (if (Org in parts) org!!.title else title) to it } }
        }

        /** By its name in an address: `beetle://settings/home`, `…/settings?tab=home`, and the ones from before (`beetle://usage`). */
        fun named(id: String?): SettingsPart? = when (val n = id?.trim('/')?.lowercase()) { "usage" -> Home; else -> entries.firstOrNull { it.id == n } }
        /** The page at `beetle://[host]/[section]`; null for an address that is no page of Settings. */
        fun at(host: String?, section: String?): Screen? = when (host?.lowercase()) { "settings" -> named(section)?.screen ?: Screen.Settings; "home", "usage", "computer" -> named(host)?.screen; else -> null }
        fun of(s: Screen?): SettingsPart? = when (s) { is Screen.Section -> s.part; Screen.PhoneTools -> Computer; Screen.Devices -> Devices; else -> null }
    }
}

/** One thing that can be set, as the search finds it: its title, its section, other words for it, and its own page where it has one. */
data class SettingsFind(val title: String, val part: SettingsPart, val words: String = "", val screen: Screen? = null)

object SettingsSearch {
    /** Every word of [q] is in the title, the section or the other words; what begins with it comes first, then what has it as it was written. */
    fun find(q: String, all: List<SettingsFind>): List<SettingsFind> {
        val words = q.lowercase().split(Regex("\\s+")).filter { it.isNotEmpty() }
        if (words.isEmpty()) return emptyList()
        fun text(f: SettingsFind) = "${f.title} ${f.part.label} ${f.words}".lowercase()
        val said = words.joinToString(" ")
        return all.filter { f -> val t = text(f); words.all { it in t } }.sortedBy { if (it.title.lowercase().startsWith(words[0])) 0 else if (said in text(it)) 1 else 2 }
    }

    /** What every phone has, in the order of the sections. [member]: who has a Home here. */
    fun fixed(member: Boolean): List<SettingsFind> = buildList {
        add(SettingsFind("Who answers when you ask", SettingsPart.General, "ask assistant default silicon voice"))
        add(SettingsFind("Hold the power button to ask", SettingsPart.General, "assistant digital default shortcut"))
        add(SettingsFind("Ask from Quick Settings", SettingsPart.General, "tile shortcut"))
        add(SettingsFind("Celebrations", SettingsPart.General, "festivals holidays new year national days party decorations off"))
        add(SettingsFind("Celebrate my birthday", SettingsPart.General, "born birth day month cake festive"))
        add(SettingsFind("Hidden chats", SettingsPart.General, "restore bring back archive"))
        add(SettingsFind("Notifications", SettingsPart.Notifications, "messages alerts sounds previews badge"))
        add(SettingsFind("Quiet while I’m at a computer", SettingsPart.Notifications, "mute silent do not disturb focus"))
        add(SettingsFind("Floating chats", SettingsPart.Notifications, "bubbles over other apps"))
        add(SettingsFind("Live updates", SettingsPart.Notifications, "status bar while a silicon works"))
        add(SettingsFind("Muted chats", SettingsPart.Notifications, "unmute silent"))
        add(SettingsFind("Calls ring in Beetle", SettingsPart.Calls, "ring answer incoming silicon ring"))
        add(SettingsFind("Microphone", SettingsPart.Calls, "permission voice sound"))
        add(SettingsFind("Camera", SettingsPart.Calls, "permission video"))
        add(SettingsFind("What is kept on this phone", SettingsPart.Storage, "space clear cache chats photos media size delete"))
        if (member) {
            add(SettingsFind("AI accounts", SettingsPart.Home, "add connect provider claude chatgpt codex gemini google openai anthropic opencode pi subscription"))
            add(SettingsFind("What is left of each account", SettingsPart.Home, "usage limits weekly hour resets starts over percent"))
            add(SettingsFind("Sign in again", SettingsPart.Home, "log in signed out expired account"))
            add(SettingsFind("API keys", SettingsPart.Home, "openrouter groq token key"))
            add(SettingsFind("Check or try an account", SettingsPart.Home, "test works ping chat"))
            add(SettingsFind("Rename or remove an account", SettingsPart.Home, "delete name"))
            add(SettingsFind("Which model does what", SettingsPart.Home, "models order opus sonnet gpt routing board lists thinking speed fast", Screen.HomeModels))
            add(SettingsFind("Activity", SettingsPart.Home, "last 24 hours requests tokens failed"))
            add(SettingsFind("New silicon", SettingsPart.Silicons, "create make add", Screen.NewSilicon()))
            add(SettingsFind("Bring one you already have", SettingsPart.Silicons, "adopt reuse existing silicon key", Screen.BringSilicon))
        }
        add(SettingsFind("Widgets", SettingsPart.Widgets, "home screen add"))
        add(SettingsFind("What each silicon may use", SettingsPart.Computer, "phone tools calendar contacts photos health music reminders motion location always allow ask deny permissions"))
        add(SettingsFind("What Beetle may do", SettingsPart.Computer, "permissions location wi-fi bluetooth alarms timers notifications allow android"))
        add(SettingsFind("Places", SettingsPart.Computer, "home office geofence location save"))
        add(SettingsFind("Triggers", SettingsPart.Computer, "rules reminders when i arrive automation"))
        add(SettingsFind("Your name and photo", SettingsPart.Account, "profile picture silicon accounts id"))
        add(SettingsFind("What your sign-in may use", SettingsPart.Account, "apps sign in again add briefcase access"))
        add(SettingsFind("Sign out", SettingsPart.Account, "log out leave"))
        add(SettingsFind("Your devices", SettingsPart.Devices, "phone computer mac pc tablet"))
        add(SettingsFind("What silicons do on your computers", SettingsPart.Devices, "terminal command running stop allow history log"))
        add(SettingsFind("How Beetle is used", SettingsPart.Privacy, "privacy counting analytics count statistics switch off"))
        add(SettingsFind("Get a copy of your data", SettingsPart.Data, "download export everything gdpr"))
        add(SettingsFind("Delete my account", SettingsPart.Data, "close remove leave erase"))
        add(SettingsFind("Blocked", SettingsPart.Blocked, "unblock people silicons block list"))
        add(SettingsFind("What you reported", SettingsPart.Rules, "report abuse spam scam decision object appeal"))
        add(SettingsFind("Terms, rules and privacy", SettingsPart.Rules, "legal policy conditions contact"))
        add(SettingsFind("Version", SettingsPart.Updates, "update new about build"))
        add(SettingsFind("Beetle for other devices", SettingsPart.Updates, "download mac windows android iphone ipad app get"))
        add(SettingsFind("Everything Beetle can do", SettingsPart.Help, "features how to guide new"))
    }

    /** What there is about the organization, in words somebody would look for it with. */
    fun ofOrg(me: Me): List<SettingsFind> = buildList {
        add(SettingsFind("Overview", SettingsPart.Org, "organization dashboard ${me.org?.title}"))
        add(SettingsFind("Profile", SettingsPart.OrgProfile, "organization name photo picture logo id"))
        add(SettingsFind("Members", SettingsPart.OrgMembers, "people person role admin owner handle remove"))
        add(SettingsFind("Teams", SettingsPart.OrgTeams, "group groups department"))
        add(SettingsFind("Invitations and links", SettingsPart.OrgInvites, "invite add people join link qr code email"))
        add(SettingsFind("Silicons", SettingsPart.OrgSilicons, "agents ais who can use make ask bring"))
        if (me.makes || me.asks) add(SettingsFind(if (me.makes) "New silicon" else "Ask for a silicon", SettingsPart.OrgSilicons, "create make add", Screen.NewSilicon()))
        add(SettingsFind("Who can see the Home and usage", SettingsPart.OrgHome, "rights limits model accounts make silicons"))
        add(SettingsFind("Guests", SettingsPart.OrgGuests, "outside visitor outsiders"))
        add(SettingsFind("Activity", SettingsPart.OrgActivity, "usage log history who when messages calls download csv"))
        add(SettingsFind("Security", SettingsPart.OrgSecurity, "sign out signed in devices sessions"))
        add(SettingsFind("Ownership", SettingsPart.OrgOwners, "owner vote step down hand over"))
        add(SettingsFind("Leave", SettingsPart.OrgLeave, "quit go exit organization"))
        add(SettingsFind("What admins see about you", SettingsPart.Privacy, "privacy activity"))
    }

    /** The same with each silicon and each account of theirs, found by its name. */
    fun all(): List<SettingsFind> {
        val repo = Beetle.repo
        val member = repo.me.value?.member == true
        val me = repo.me.value
        val shown = SettingsPart.groups(me, Orgs.offered).flatMap { it.second }.toSet()
        val loud = if (me?.org == null && !Beetle.accounts.several) emptyList() else listOf(
            SettingsFind("Mute an account", SettingsPart.Notifications, "silence unmute hour tomorrow"),
            SettingsFind("Quiet hours", SettingsPart.Notifications, "night sleep silent days do not disturb"),
        )
        if (!member) return (fixed(false) + loud).filter { it.part in shown }
        if (me?.org != null) return (fixed(true) + loud).filter { it.part in shown } + ofOrg(me).filter { it.part in shown } +
            repo.home.value?.accounts.orEmpty().filter { me.can.home }.map { SettingsFind(it.name, SettingsPart.Home, "account ${it.plan.orEmpty()}") }
        return fixed(true) + loud + repo.silicons.value.filter { it.role != "guest" && it.stage == "deployed" }
            .map { SettingsFind(it.name, SettingsPart.Silicons, "${it.id} name photo models apps prompts dna logs pause restart share remove", Screen.Info("s:${it.handle}")) } +
            repo.home.value?.accounts.orEmpty().map { SettingsFind(it.name, SettingsPart.Home, "account ${it.plan.orEmpty()}") }
    }
}
