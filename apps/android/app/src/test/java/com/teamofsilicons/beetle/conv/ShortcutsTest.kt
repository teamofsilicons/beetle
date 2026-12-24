package com.teamofsilicons.beetle.conv

import com.teamofsilicons.beetle.data.RailItem
import org.junit.Assert.assertEquals
import org.junit.Test

class ShortcutsTest {
    private val ana = RailItem(key = "c:a", title = "Ana")
    private val bo = RailItem(key = "c:b", title = "Bo")
    private val si = RailItem(key = "s:s", title = "Sky", kind = "silicon", handle = "s")

    @Test fun frequentThenRecentWithBothKindsNearTheFront() {
        val chats = listOf(ana, bo, si)
        assertEquals(listOf(bo, si, ana), Shortcuts.suggested(chats, listOf(ana.key, bo.key, bo.key)))
        assertEquals(listOf(si, bo, ana), Shortcuts.suggested(chats, listOf(si.key, bo.key, ana.key)))
        assertEquals(listOf(ana, si, bo), Shortcuts.suggested(chats, emptyList()))
    }

    @Test fun skipsRemovedRequestsAndUnfinishedSilicons() {
        val chats = listOf(ana.copy(request = true), si.copy(stage = "setup", role = "custodian"), bo)
        assertEquals(listOf(bo), Shortcuts.suggested(chats, listOf("c:gone", ana.key, si.key)))
    }
}
