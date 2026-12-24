package com.teamofsilicons.beetle.ui.chat

import com.teamofsilicons.beetle.data.Reaction
import com.teamofsilicons.beetle.data.Who
import org.junit.Assert.assertEquals
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

/** A message's reactions the moment one is pressed, before Beetle has answered. */
class ReactedTest {
    private val me = Who(id = "c:dev", name = "Dev", me = true)
    private val ana = Who(id = "c:ana", name = "Ana")

    @Test fun aNewOneIsTheCarbonsOwn() {
        val got = reacted(emptyList(), ReactAsk("👍"), me)
        assertEquals(listOf(Reaction("👍", 1, true, listOf("You"), who = listOf(me))), got)
    }

    @Test fun givenTooItCountsOnceMore() {
        val got = reacted(listOf(Reaction("👍", 1, false, listOf("Ana"), who = listOf(ana))), ReactAsk("👍"), me)
        assertEquals(2, got.single().count)
        assertTrue(got.single().mine)
        assertEquals(listOf(ana, me), got.single().who)
    }

    @Test fun takenBack() {
        val both = listOf(Reaction("👍", 2, true, listOf("Ana", "You"), who = listOf(ana, me)), Reaction("🎉", 1, true, listOf("You"), who = listOf(me)))
        val got = reacted(reacted(both, ReactAsk("👍", remove = true), me), ReactAsk("🎉", remove = true), me)
        assertEquals(listOf(Reaction("👍", 1, false, listOf("Ana"), who = listOf(ana))), got)
    }

    @Test fun askingForWhatAlreadyIsChangesNothing() {
        val mine = listOf(Reaction("👍", 1, true, listOf("You")))
        assertSame(mine, reacted(mine, ReactAsk("👍"), me))
        val theirs = listOf(Reaction("👍", 1, false, listOf("Ana")))
        assertSame(theirs, reacted(theirs, ReactAsk("👍", remove = true), me))
        assertSame(theirs, reacted(theirs, ReactAsk("🎉", remove = true), me))
    }

    @Test fun oneOfSiliconDmsOwnKeepsItsPicture() {
        assertEquals("/e/party.png", reacted(emptyList(), ReactAsk(":party:", image = "/e/party.png"), me).single().image)
    }
}
