package com.teamofsilicons.beetle.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** Who an "@" finds, and which chat is still a stranger's request. */
class PeopleTest {
    private val all = listOf(
        Who(id = "c:mia", name = "Mia Park"),
        Who(id = "si:scout", name = "Scout"),
        Who(id = "c:bo", name = "Bo Li"),
        Who(id = "c:ana", name = "Ana Bosch"),
        Who(id = "c:jumbo", name = "Tom"),
    )
    private fun ids(words: String) = matching(words, all).map { it.id }

    @Test fun nothingTypedKeepsEveryoneInOrder() = assertEquals(all.map { it.id }, ids(""))

    @Test fun namesThatBeginWithItComeFirstThenAWordOfThemThenAnywhere() =
        assertEquals(listOf("c:bo", "c:ana", "c:jumbo"), ids("bo"))

    @Test fun anIdFindsThemToo() {
        assertEquals(listOf("si:scout"), ids("@sco"))
        assertEquals(listOf("si:scout"), ids("si:"))
        assertEquals(listOf("c:mia"), ids("PARK"))
    }

    @Test fun nobodyIsFoundForWordsNobodyHas() = assertEquals(emptyList<String>(), ids("zed"))

    @Test fun aRequestIsFoundByItsConversationOnly() {
        val asked = Invitation(kind = "request", id = "r1", cid = "conv-9")
        val group = Invitation(kind = "group", id = "g1", cid = "conv-2")
        val waiting = listOf(group, asked)
        assertEquals(asked, waiting.requestIn("c:conv-9"))
        assertNull("an invitation to a group is not a stranger's chat", waiting.requestIn("c:conv-2"))
        assertNull(waiting.requestIn("s:conv-9"))
        assertNull(waiting.requestIn("c:conv-1"))
    }
}
