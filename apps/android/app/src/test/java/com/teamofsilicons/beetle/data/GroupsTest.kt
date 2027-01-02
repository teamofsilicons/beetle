package com.teamofsilicons.beetle.data

import com.teamofsilicons.beetle.ui.GroupArt
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** What a group says of itself: how many are in it, who may do what, its link, and why a file stays shut. */
class GroupsTest {
    private fun info(json: String): ChatInfo = BeetleJson.parseToJsonElement(json).decode()

    @Test fun theCountIsBeetlesOwn() {
        val g = info("""{"id":"g","kind":"group","members":[{"id":"c:a"},{"id":"c:b","pending":true}],"count":{"all":3,"people":2,"silicons":1}}""")
        assertEquals("2 people, 1 silicon", g.number.words)
        assertEquals(3, g.number.all)
    }

    @Test fun anOlderBeetleIsCountedHereWithoutTheInvitedAndTheGone() {
        val g = info("""{"id":"g","kind":"group","canManage":true,"members":[{"id":"c:a","me":true},{"id":"si:s"},{"id":"c:b","pending":true},{"id":"c:d","deleted":true},{"id":"c:l","legacy":true}]}""")
        assertEquals("1 person, 1 silicon", g.number.words)
        assertEquals(listOf("c:b"), g.guests.map { it.id })
        assertFalse("c:b" in g.inside.map { it.id })
        // It says only whether they own it: what it could do before still can be.
        assertTrue(g.mayName && g.mayPicture && g.mayInvite && g.mayTakeOut && g.mayLeave)
        assertFalse(g.mayManage || g.mayDescribe)
    }

    @Test fun whoMayIsAsBeetleSays() {
        val g = info("""{"id":"g","kind":"group","canManage":false,"members":[],"permissions":{"name":"owners","invite":"everyone"},"may":{"name":false,"invite":true,"leave":true}}""")
        assertTrue(g.mayInvite)
        assertFalse(g.mayName || g.mayTakeOut || g.mayManage)
        assertEquals("owners", g.permissions?.get("name"))
    }

    @Test fun youComeFirstThenOwnersThenWhoIsThere() {
        val g = info("""{"id":"g","members":[{"id":"c:z","name":"Zoe"},{"id":"c:b","name":"Bo"},{"id":"c:o","name":"Ola","owner":true},{"id":"c:m","name":"Me","me":true}]}""")
        assertEquals(listOf("c:m", "c:o", "c:z", "c:b"), g.sorted(setOf("c:z")).map { it.id })
        assertEquals(listOf("c:z", "c:b", "c:o"), g.heirs.map { it.id })
    }

    @Test fun onlyThisBeetlesOwnJoinLinksAreTaken() {
        val t = "0123456789abcdef0123456789abcdef01234567"
        assertEquals(t, GroupJoin.token("https://beetle.example/#/join/$t", "https://beetle.example"))
        assertNull(GroupJoin.token("https://elsewhere.example/#/join/$t", "https://beetle.example"))
        assertNull(GroupJoin.token("https://beetle.example.evil/#/join/$t", "https://beetle.example"))
        assertNull(GroupJoin.token("https://beetle.example/#/join/${t}0", "https://beetle.example"))
        assertNull(GroupJoin.token("https://beetle.example/#/c/abc", "https://beetle.example"))
    }

    @Test fun aLinkSaysWhereTheyStand() {
        val j: GroupJoin = BeetleJson.parseToJsonElement("""{"group":{"title":"Garden","count":{"people":2,"silicons":0}},"by":{"id":"c:a","name":"Ana"},"ask":true,"me":{"id":"r1","state":"asked"}}""").decode()
        assertEquals("asked", j.state)
        assertEquals("out", BeetleJson.parseToJsonElement("""{"group":{"title":"G"},"me":null}""").decode<GroupJoin>().state)
    }

    @Test fun onlyBeetlesOwnRefusalsAreAReason() {
        val away = FileRefusal.of("""{"error":{"code":"sender_away","message":"Ana sent this before you joined.","hint":"It opens when Ana is back."}}""")
        assertEquals("Ana sent this before you joined. It opens when Ana is back.", away?.words)
        assertFalse(away!!.over)
        assertTrue(FileRefusal.of("""{"error":{"code":"file_gone","message":"Gone."}}""")!!.over)
        assertNull(FileRefusal.of("""{"error":{"code":"upstream","message":"x"}}"""))
        assertNull(FileRefusal.of("<html>"))
    }

    @Test fun theLastEmojiIsTakenWhole() {
        assertEquals("🐝", GroupArt.last("🐞🐝"))
        assertEquals("🇮🇳", GroupArt.last("a🇮🇳"))
        assertEquals("👩🏽‍🚀", GroupArt.last("🐝👩🏽‍🚀"))
        assertEquals("❤️", GroupArt.last("❤️"))
        assertNull(GroupArt.last("abc 12"))
    }
}
