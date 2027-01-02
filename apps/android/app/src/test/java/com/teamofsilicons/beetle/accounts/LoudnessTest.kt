package com.teamofsilicons.beetle.accounts

import com.teamofsilicons.beetle.notify.Sealed
import com.teamofsilicons.beetle.org.OrgNews
import com.teamofsilicons.beetle.org.Opens
import com.teamofsilicons.beetle.settings.SettingsPart
import com.teamofsilicons.beetle.ui.Screen
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant

/** How loud an account is, what a notice about an organization says and opens, and the words for one that is shut. */
class LoudnessTest {
    // 1 January 2027 is a Friday (5).
    private fun at(t: String) = Instant.parse("2027-01-${t}:00Z")

    @Test fun `quiet hours over midnight belong to the day they begin on`() {
        val q = QuietHours(days = listOf(5), from = "22:00", to = "07:00", tz = "UTC")
        assertFalse(q.hold(at("01T21:59"))); assertTrue(q.hold(at("01T22:00")))
        assertTrue(q.hold(at("02T06:59"))); assertFalse(q.hold(at("02T07:00")))
        assertFalse("Saturday's own night", q.hold(at("02T23:00"))); assertFalse("Thursday's night", q.hold(at("01T03:00")))
    }

    @Test fun `quiet hours in a day, where they were set`() {
        val q = QuietHours(days = listOf(5), from = "12:00", to = "13:00", tz = "Asia/Kolkata")
        assertTrue(q.hold(at("01T06:45"))); assertFalse(q.hold(at("01T12:30")))
        // A place this phone doesn't know is its own.
        QuietHours(tz = "Nowhere/There").hold()
    }

    @Test fun `a mute ends by itself`() {
        assertTrue(Mute(null).holds())
        assertTrue(Mute("2027-01-01T10:00:00Z").holds(at("01T09:59"))); assertFalse(Mute("2027-01-01T10:00:00Z").holds(at("01T10:00")))
        assertFalse("not a time", Mute("soon").holds())
    }

    @Test fun `what is set, in words`() {
        val t = { s: String -> s }
        assertEquals("", LoudWords.of(null, t))
        assertEquals("Tells you everything", LoudWords.of(Loud(), t))
        assertEquals("Muted", LoudWords.of(Loud(mute = Mute()), t))
        assertEquals("Quiet from 22:00 to 07:00, every day", LoudWords.of(Loud(quiet = QuietHours()), t))
        assertEquals("Quiet from 22:00 to 07:00, on weekdays", LoudWords.of(Loud(quiet = QuietHours(days = listOf(5, 1, 2, 3, 4))), t))
    }

    @Test fun `a notice opens the page it speaks of`() {
        assertEquals(Screen.Section(SettingsPart.OrgInvites), Opens.at("/#/org/invites"))
        assertEquals(Screen.Section(SettingsPart.Org), Opens.at("/#/org"))
        assertEquals(Screen.Section(SettingsPart.OrgSilicons), Opens.at("/#/org/silicons?ask=1"))
        assertEquals(Screen.OrgMember("u-1"), Opens.at("/#/org/members/u-1"))
        assertEquals(Screen.Invited("7"), Opens.at("/#/org/invite/7"))
        assertEquals(Screen.JoinOrg("abc"), Opens.at("https://beetle.test/#/org/join/abc"))
        assertEquals(Screen.Chat("s:pebble.acme"), Opens.at("/#/s/pebble.acme"))
        assertEquals(Screen.WhoUses("pebble.acme"), Opens.at("/#/s/pebble.acme/settings/who"))
        assertEquals(Screen.AddAccount, Opens.at("/#/accounts/add"))
        for (a in listOf(null, "", "/#/", "/", "/#/somewhere/else")) assertNull(Opens.at(a))
    }

    @Test fun `what Beetle sealed for an organization is read here`() {
        val words = "qvvJVwLBsZd7A6YCy7d4jpaj5M6nsmHsyj9fqJIgtiASjTceJ1HSnS4L2BHUJDyigEmhd6zF7b/sF9mW4+P7A3mgD0bTM1nrCfILb4AdM4C/cKrv1Uu1uA0eVKpL3NGsH3hgl3NEd2w="
        val key = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8"
        val at = "1796724000000"
        assertEquals(OrgNews("Kim Park wants to join Acme", "Hi, it’s Kim from support"), Sealed.news(words, key, "c:dev.acme", "asked", at))
        assertNull(Sealed.news(words, key, "c:dev", "asked", at)); assertNull(Sealed.news(words, key, "c:dev.acme", "let_in", at)); assertNull(Sealed.news(words, key, "c:dev.acme", "asked", null))
    }

    @Test fun `without its words a notice still says what it is about`() {
        for (what in listOf("asked", "let_in", "silicon_asked", "silicon_answered", "owner_offer", "", null)) OrgNews.of(what, "Acme").let { assertTrue(it.title.isNotBlank() && it.text.isNotBlank()) }
        assertEquals("You’re offered ownership of Acme", OrgNews.of("owner_offer", "Acme").title)
    }

    @Test fun `one that is shut says what has to be allowed`() {
        assertEquals("Acme hasn’t allowed Silicon DM, and Beetle needs it. An owner or admin can turn it on.", ShutWords.text("Acme", "dm"))
        assertEquals("Acme hasn’t allowed Beetle. An owner or admin can turn it on.", ShutWords.text("Acme", "beetle"))
        for (a in listOf(null, "", "something-new")) assertEquals("Acme hasn’t allowed an app that Beetle needs. An owner or admin can turn it on.", ShutWords.text("Acme", a))
    }
}
