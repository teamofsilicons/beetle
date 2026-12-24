package com.teamofsilicons.beetle.open

import com.teamofsilicons.beetle.data.BeetleJson
import com.teamofsilicons.beetle.data.HomeAccount
import com.teamofsilicons.beetle.data.HomeView
import com.teamofsilicons.beetle.data.Provider
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** A file card's small preview, and the Home in the sheet. */
class PreviewsTest {
    private fun card(json: String) = BeetleJson.decodeFromString(OpenCard.serializer(), json)

    @Test fun aCardOfRoundSix() {
        val c = card("""{"kind":"briefcase","how":"viewer","icon":"file-pdf","title":"report.pdf","sub":"PDF · 1.5 MB","size":1500000,
            "file":{"kind":"pdf","word":"PDF","name":"report.pdf","mime":"application/pdf"},"download":"/api/open/file?u=x&download=1"}""")
        assertEquals("pdf", c.file?.kind)
        assertEquals(1_500_000L, c.size)
        assertEquals("pdf", Previews.how(c))
    }

    @Test fun whichPreviewACardGets() {
        assertEquals("thumb", Previews.how(card("""{"thumb":"/api/open/thumb?u=x&v=1","file":{"kind":"image"}}""")))
        assertEquals("peek", Previews.how(card("""{"peek":"/api/open/peek?u=x&v=1","file":{"kind":"text"}}""")))
        // A big PDF, one of unknown size, a quick card: the icon alone.
        assertNull(Previews.how(card("""{"size":${Previews.PDF_MOST + 1},"file":{"kind":"pdf"},"download":"/d"}""")))
        assertNull(Previews.how(card("""{"file":{"kind":"pdf"},"download":"/d"}""")))
        assertNull(Previews.how(card("""{"size":10,"file":{"kind":"pdf"}}""")))
        assertNull(Previews.how(card("""{"size":10,"file":{"kind":"docx"},"download":"/d"}""")))
        assertNull(Previews.how(card("""{"kind":"briefcase","icon":"briefcase","title":"x"}""")))
        assertEquals("pdf", Previews.how(card("""{"size":${Previews.PDF_MOST},"file":{"kind":"pdf"},"download":"/d"}""")))
    }

    @Test fun aPreviewIsKeptByTheLinkAndWhatChangesWithTheFile() {
        val a = card("""{"web":"https://briefcase.teamofsilicons.com/f/1","size":10,"file":{"kind":"pdf"},"download":"/d"}""")
        assertEquals(Previews.pdfKey(a), Previews.pdfKey(a.copy(title = "renamed")))
        assertNotEquals(Previews.pdfKey(a), Previews.pdfKey(a.copy(size = 11)))
        assertNotEquals(Previews.pdfKey(a), Previews.pdfKey(a.copy(web = "https://briefcase.teamofsilicons.com/f/2")))
        assertTrue(Previews.pdfKey(a).matches(Regex("[0-9a-f]{32}")))
    }

    @Test fun peeks() {
        val t = BeetleJson.decodeFromString(Peek.serializer(), """{"kind":"table","lines":["a,b"],"rows":[["a","b"],["1","2"]],"cut":true}""")
        assertEquals(listOf(listOf("a", "b"), listOf("1", "2")), t.rows)
        assertTrue(t.cut)
        assertEquals("text", BeetleJson.decodeFromString(Peek.serializer(), """{"lines":["hello"]}""").kind)
    }

    @Test fun theHomePageSaysWhenSomethingChanged() {
        assertEquals(OpenMessage.Changed, OpenLinks.parse("""{"beetleOpen":1,"type":"changed"}"""))
        assertEquals(OpenMessage.Close, OpenLinks.parse("""{"beetleOpen":1,"type":"close"}"""))
        assertNull(OpenLinks.parse("""{"type":"changed"}"""))
        val bar = (OpenLinks.parse("""{"beetleOpen":1,"type":"ready","title":"Home","kind":"home","actions":[]}""") as OpenMessage.Bar).over(OpenBar())
        assertEquals("Home", bar.title)
        assertTrue(bar.ready)
        assertTrue(bar.plan().let { it.buttons.isEmpty() && it.icons.isEmpty() && it.more.isEmpty() })
    }

    @Test fun theHomesAddressTakesNoParameters() {
        assertEquals("http://10.0.2.2:4771/auth/open?t=abc&to=home", OpenLinks.address("http://10.0.2.2:4771", "/auth/open?t=abc&to=home", OpenAsk.Home.hash(true)))
        assertEquals("http://10.0.2.2:4771/auth/open?t=abc#u=x", OpenLinks.address("http://10.0.2.2:4771/", "/auth/open?t=abc", "u=x"))
        assertTrue(OpenLinks.expired("http://10.0.2.2:4771/home.html#expired=1"))
    }

    @Test fun theHomeOpensOnlyOnceItHasAnAccount() {
        assertFalse(OpenLinks.homeOpens(null))
        assertFalse(OpenLinks.homeOpens(HomeView(providers = listOf(Provider(id = "claude")))))
        assertTrue(OpenLinks.homeOpens(HomeView(providers = listOf(Provider(id = "claude"), Provider(id = "codex", accounts = listOf(HomeAccount(id = "a")))))))
    }

    @Test fun writesBarWhileReadingAndWhileEditing() {
        fun bar(actions: String) = (OpenLinks.parse("""{"beetleOpen":1,"type":"ready","title":"Notes","web":"https://write.teamofsilicons.com/d/1","site":"Write","actions":$actions}""") as OpenMessage.Bar).over(OpenBar())
        val reading = bar("""[{"id":"edit","label":"Edit","icon":"pencil-simple"},{"id":"export","label":"Download","icon":"download-simple"},{"id":"access","label":"Who can open it","icon":"users"}]""").plan()
        assertEquals(listOf("do:edit", "share", "external"), reading.icons.map { it.what })
        assertEquals(listOf("do:export", "do:access"), reading.more.map { it.what })
        val editing = bar("""[{"id":"done","label":"Done"},{"id":"save","label":"Save","primary":true},{"id":"export","label":"Download","icon":"download-simple"},{"id":"access","label":"Who can open it","icon":"users"}]""").plan()
        assertEquals(listOf("do:done", "do:save"), editing.buttons.map { it.what })
        assertEquals(listOf("do:export", "do:access", "share", "external"), editing.more.map { it.what })
    }
}
