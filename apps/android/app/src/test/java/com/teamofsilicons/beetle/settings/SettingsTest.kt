package com.teamofsilicons.beetle.settings

import com.teamofsilicons.beetle.data.Me
import com.teamofsilicons.beetle.org.Can
import com.teamofsilicons.beetle.org.Org
import com.teamofsilicons.beetle.ui.Nav
import com.teamofsilicons.beetle.ui.Screen
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.nio.file.Files

/** Settings on a phone: the sections, where a setting is found, and how a section opens. */
class SettingsTest {
    @Test fun everySectionHasItsPlace() {
        val listed = SettingsPart.GROUPS.flatMap { it.second }
        assertEquals(SettingsPart.entries, listed)
        assertEquals(listed.size, listed.map { it.id }.distinct().size)
        listed.forEach { assertEquals(it, SettingsPart.of(it.screen)) }
    }

    @Test fun withoutAnOrganizationTheListIsWhatItWas() {
        val own = SettingsPart.groups(Me(member = true))
        assertEquals(listOf(null, "Silicons", "This phone", "Account"), own.map { it.first })
        val listed = own.flatMap { it.second }
        assertEquals(listOf("General", "Notifications", "Calls", "Storage", "Home", "Your silicons", "Widgets", "What silicons may do", "Account", "Devices", "Privacy", "Your data", "Blocked", "Rules and reports", "Updates and apps", "Help"), listed.map { it.label })
        assertEquals("general notifications calls storage home silicons widgets computer account devices privacy data blocked rules updates help", listed.joinToString(" ") { it.id })
    }

    @Test fun anOrganizationsPagesGoByWhatSomebodyMay() {
        fun parts(can: Can, role: String, offered: Boolean = false) = SettingsPart.groups(Me(member = true, org = Org(orgId = "acme", name = "Acme", role = role), can = can), offered)
            .single { it.first == "Acme" }.second.joinToString(" ") { it.id.removePrefix("org-") }
        val member = Can(home = false, usage = false, configure = false, make = false, ask = true, invite = false, settings = false, activity = "own", security = false, owners = false)
        assertEquals("org profile members teams silicons leave", parts(member, "member"))
        assertEquals("org profile members teams silicons owners leave", parts(member, "member", offered = true))
        assertEquals("org profile members teams silicons activity leave", parts(member.copy(activity = "teams"), "member"))
        assertEquals("org profile members teams invites silicons home guests activity security leave", parts(member.copy(invite = true, settings = true, activity = "all", security = true), "admin"))
        // Their silicons are in the organization's part, and its Home is only there for who may see it.
        val all = SettingsPart.groups(Me(member = true, org = Org(orgId = "acme", name = "Acme"), can = member)).flatMap { it.second }
        assertTrue(SettingsPart.Home !in all && SettingsPart.Silicons !in all && SettingsPart.Privacy in all)
    }

    @Test fun addressesLeadWhereTheySay() {
        assertEquals(Screen.Settings, SettingsPart.at("settings", null))
        assertEquals(Screen.Section(SettingsPart.Home), SettingsPart.at("settings", "home"))
        assertEquals(Screen.PhoneTools, SettingsPart.at("computer", null))
        assertEquals(Screen.Section(SettingsPart.Home), SettingsPart.at("usage", null))
        // One this phone hasn't got opens Settings at its start; what is no page of it opens nothing.
        assertEquals(Screen.Settings, SettingsPart.at("settings", "shortcuts"))
        assertNull(SettingsPart.at("chat", "s:a"))
    }

    @Test fun aSettingIsFoundByOtherWords() {
        val all = SettingsSearch.fixed(true)
        fun find(q: String) = SettingsSearch.find(q, all)
        assertTrue(find("  ").isEmpty())
        assertEquals("Quiet while I’m at a computer", find("mute computer").first().title)
        assertEquals(SettingsPart.Account, find("log out").first().part)
        assertEquals("Version", find("version").first().title)
        assertTrue(find("qqzz").isEmpty())
        assertEquals(all.size, all.map { it.title }.distinct().size)
        // A guest has no Home to set anything in.
        assertTrue(SettingsSearch.fixed(false).none { it.part == SettingsPart.Home || it.part == SettingsPart.Silicons })
    }

    @Test fun aSectionOpensInSettings() {
        val nav = Nav()
        nav.settings(SettingsPart.Home)
        assertEquals(listOf(Screen.Chats, Screen.Settings, Screen.Section(SettingsPart.Home)), nav.stack.toList())
        // Another one takes its place, with whatever was open in it.
        nav.go(Screen.HomeModels)
        nav.settings(SettingsPart.Computer)
        assertEquals(listOf(Screen.Chats, Screen.Settings, Screen.PhoneTools), nav.stack.toList())
        nav.settings(SettingsPart.Computer)
        assertEquals(3, nav.stack.size)
        nav.leave(Screen.Settings)
        assertEquals(listOf<Screen>(Screen.Chats), nav.stack.toList())
        // From a chat it opens over it, and back leads there.
        nav.go(Screen.Chat("s:a"))
        nav.settings(SettingsPart.Home)
        nav.back()
        assertEquals(Screen.Chat("s:a"), nav.top)
    }

    @Test fun whatIsKeptIsCountedOnceAndCleared() {
        val dir = Files.createTempDirectory("stored").toFile()
        File(dir, "a").mkdirs()
        File(dir, "a/one").writeBytes(ByteArray(10))
        File(dir, "two").writeBytes(ByteArray(5))
        assertEquals(15, Stored.measure(listOf(dir, File(dir, "a/.."), File(dir, "none"))))
        runBlocking { Stored.empty(listOf(dir)) }
        assertTrue(dir.isDirectory)
        assertEquals(0, Stored.measure(listOf(dir)))
        dir.delete()
    }
}
