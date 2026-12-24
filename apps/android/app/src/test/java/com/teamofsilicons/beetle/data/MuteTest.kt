package com.teamofsilicons.beetle.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

/** Muted chats in the list. */
class MuteTest {
    private val list = listOf(RailItem(key = "s:pebble", unread = 2), RailItem(key = "c:a", unread = 5, muted = true), RailItem(key = "c:b", unread = 1))

    @Test fun mutingAndBack() {
        val quiet = list.muted("s:pebble", true)
        assertTrue(quiet.first { it.key == "s:pebble" }.muted)
        assertEquals(2, quiet.first { it.key == "s:pebble" }.unread)       // its count stays: it is only drawn grey
        assertEquals(list, quiet.muted("s:pebble", false))
    }

    @Test fun nothingChangesForWhatAlreadyIsOrIsNotThere() {
        assertSame(list, list.muted("c:a", true))
        assertSame(list, list.muted("c:gone", true))
    }

    @Test fun theBadgeLeavesMutedChatsOut() {
        assertEquals(3, list.unreadHeard())
        assertEquals(8, list.muted("c:a", false).unreadHeard())
        assertEquals(0, emptyList<RailItem>().unreadHeard())
    }

    @Test fun readFromBeetle() {
        val got = BeetleJson.decodeFromString(Rail.serializer(), """{"items":[{"key":"c:a","muted":true,"unread":4},{"key":"c:b","unread":1}],"unread":1}""")
        assertEquals(listOf(true, false), got.items.map { it.muted })
    }
}
