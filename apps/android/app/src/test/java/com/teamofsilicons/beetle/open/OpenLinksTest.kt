package com.teamofsilicons.beetle.open

import com.teamofsilicons.beetle.data.Attachment
import com.teamofsilicons.beetle.data.BeetleJson
import com.teamofsilicons.beetle.data.RailItem
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Opening things inside Beetle: which links, the viewer's address, the card's tap, and what the page tells the sheet. */
class OpenLinksTest {
    private val base = "http://10.0.2.2:4771"
    private val live = "https://beetle.example.com"

    // ---------- origins ----------

    @Test fun `an origin is scheme host and an unusual port`() {
        assertEquals("https://beetle.example.com", OpenLinks.origin("https://Beetle.Example.com/open/#u=1"))
        assertEquals("https://beetle.example.com", OpenLinks.origin("https://beetle.example.com:443/x"))
        assertEquals("http://10.0.2.2:4771", OpenLinks.origin("http://10.0.2.2:4771/open/"))
        assertNull(OpenLinks.origin("file:///etc/hosts"))
        assertNull(OpenLinks.origin("javascript:alert(1)"))
        assertNull(OpenLinks.origin("intent://x#Intent;end"))
        assertNull(OpenLinks.origin("https://beetle.example.com@evil.example/x"))
        assertNull(OpenLinks.origin("not a link"))
    }

    @Test fun `only this Beetle is the same origin`() {
        assertTrue(OpenLinks.sameOrigin("https://beetle.example.com/open/stage.html", live))
        assertFalse(OpenLinks.sameOrigin("http://beetle.example.com/open/", live))
        assertFalse(OpenLinks.sameOrigin("https://beetle.example.com.evil.example/open/", live))
        assertFalse(OpenLinks.sameOrigin("https://beetle.example.com:8443/open/", live))
        assertFalse(OpenLinks.sameOrigin("about:blank", live))
    }

    // ---------- which links ----------

    @Test fun `the services, files by their ending, calls and chats here open inside Beetle`() {
        for (l in listOf(
            "https://briefcase.teamofsilicons.com/c:dev/Plans/report.pdf", "https://write.teamofsilicons.com/d/d_plan2026", "https://calc.teamofsilicons.com/s/k3j9xq2mpa7d",
            "https://dm.teamofsilicons.com/c/xyz", "https://ring.teamofsilicons.com/call?id=abc123",
            "https://backend.briefcase.teamofsilicons.com/api/v1/public/c:dev/a.png", "https://backend.write.teamofsilicons.com/v1/d/d_plan2026", "https://backend.calc.teamofsilicons.com/v1/s/k3j9xq2mpa7d", "https://backend.dm.teamofsilicons.com/api/v1/c/xyz",
            "https://example.com/files/a.pdf", "http://example.com/a/b/data.csv?x=1", "$base/#/s/pebble", "$base/#/c/c%3Aana%3A%3Ac%3Adev",
        )) assertTrue(l, OpenLinks.opensHere(l, base))
        for (l in listOf(
            "https://example.com/about", "https://example.com/index.html", "https://example.com/a.php?x=1", "https://example.com", "https://briefcase.teamofsilicons.com/",
            "https://ring.teamofsilicons.com/", "$base/", "$base/api/media?u=abc", "mailto:a@example.com", "file:///sdcard/a.pdf", "https://evil.example/?u=https://write.teamofsilicons.com/d/x",
        )) assertFalse(l, OpenLinks.opensHere(l, base))
    }

    @Test fun `a Present link is left to its website, like any other page, and a deck in a file still opens here`() {
        for (l in listOf("https://present.teamofsilicons.com/decks/dk7Hq2mP9xRt", "https://present.teamofsilicons.com/decks/dk7Hq2mP9xRt/present?slide=2", "https://present.teamofsilicons.com/p/live12345678")) {
            assertFalse(l, OpenLinks.opensHere(l, base))
            assertNull(l, Apps.appOf(l))
        }
        assertFalse("present" in Apps.VIEWED)
        assertEquals("briefcase", Apps.appOf("https://backend.briefcase.teamofsilicons.com/api/v1/public/si:scout/notes"))
        assertEquals("dm", Apps.appOf("https://backend.dm.teamofsilicons.com/api/v1/c/xyz"))
        assertTrue(OpenLinks.opensHere("https://briefcase.teamofsilicons.com/c:dev/Talks/deck.pptx", base))
        assertTrue(OpenLinks.opensHere("https://example.com/talks/deck.pptx", base))
    }

    @Test fun `a Briefcase link is told from the others`() {
        assertTrue(OpenLinks.briefcase("https://briefcase.teamofsilicons.com/c:dev/Data/orders.xlsx"))
        assertFalse(OpenLinks.briefcase("https://write.teamofsilicons.com/d/d_plan2026"))
        assertFalse(OpenLinks.briefcase("https://example.com/briefcase.teamofsilicons.com/x.pdf"))
    }

    @Test fun `Briefcase API links with no extension still open here`() {
        for (host in listOf("api.briefcase.teamofsilicons.com", "backend.briefcase.teamofsilicons.com")) for (route in listOf("public", "paths")) {
            val url = "https://$host/api/v1/$route/si:scout/notes?view=inline"
            assertTrue(OpenLinks.opensHere(url, base))
            assertTrue(OpenLinks.briefcase(url))
        }
        assertFalse(OpenLinks.briefcase("https://api.briefcase.teamofsilicons.com.evil.example/api/v1/public/si:scout/notes"))
        assertFalse(OpenLinks.briefcase("https://api.briefcase.teamofsilicons.com/api/v1/me"))
    }

    @Test fun `a private Briefcase attachment uses the same signed-in route for preview and download`() {
        val link = "https://briefcase.teamofsilicons.com/si:scout/plan%20%231.md?version=2&x=y"
        val a = Attachment(url = "/api/media?u=dm.ref", link = link, name = "plan #1.md")
        val path = "/api/open/file?u=https%3A%2F%2Fbriefcase.teamofsilicons.com%2Fsi%3Ascout%2Fplan%2520%25231.md%3Fversion%3D2%26x%3Dy"
        assertEquals(link, OpenLinks.briefcaseLink(a))
        assertEquals(path, OpenLinks.attachmentPath(a, base))
        assertEquals("$path&download=1", OpenLinks.attachmentPath(a, base, download = true))
        assertEquals(path, OpenLinks.attachmentPath(Attachment(url = link), base))
        val sent = a.copy(link = null)
        assertEquals(sent.url, OpenLinks.attachmentPath(sent, base))
        assertEquals("/api/media?u=dm.ref&download=1", OpenLinks.attachmentPath(sent, base, download = true))
        val external = "https://elsewhere.example/api/media?u=abc"
        assertEquals(external, OpenLinks.attachmentPath(Attachment(url = external), base, download = true))
    }

    @Test fun `a sent PDF can preview only a bounded file from Beetle`() {
        val a = Attachment(url = "/api/media?u=sent.ref", name = "report.pdf", size = 1000)
        val card = requireNotNull(Previews.attachmentPdf(a, base))
        assertEquals("pdf", Previews.how(card))
        assertEquals(a.url, card.download)
        assertNull(Previews.attachmentPdf(a.copy(size = null), base))
        assertNull(Previews.attachmentPdf(a.copy(size = Previews.PDF_MOST + 1), base))
        assertNull(Previews.attachmentPdf(a.copy(url = "https://other.example/a.pdf"), base))
    }

    // ---------- the address ----------

    @Test fun `a link's address carries it whole, bare, in the device's theme`() {
        assertEquals("u=https%3A%2F%2Fbriefcase.teamofsilicons.com%2Fc%3Adev%2FPlans%2Fq3%20plan.md%3Fa%3D1%26b%3D2%23top&bare=1&theme=light", OpenLinks.forLink("https://briefcase.teamofsilicons.com/c:dev/Plans/q3 plan.md?a=1&b=2#top", false))
        assertTrue(OpenLinks.forLink("https://write.teamofsilicons.com/d/x1234", true).endsWith("&bare=1&theme=dark"))
    }

    @Test fun `a file sent in a chat is its reference as it is, its name, type and size`() {
        assertEquals("abc.DEF-1_2%3D", OpenLinks.mediaRef("/api/media?u=abc.DEF-1_2%3D", base))
        assertEquals("abc", OpenLinks.mediaRef("$base/api/media?u=abc", base))
        assertNull(OpenLinks.mediaRef("https://elsewhere.example/api/media?u=abc", base))
        assertNull(OpenLinks.mediaRef("/api/media?u=abc&download=1", base))
        assertNull(OpenLinks.mediaRef("/api/media?u=a b", base))
        assertNull(OpenLinks.mediaRef("content://media/1", base))
        assertEquals("m=abc%3D&n=Q3%20plan%20%26%20notes.pdf&t=application%2Fpdf&s=6295&bare=1&theme=light", OpenLinks.forFile("abc%3D", "Q3 plan & notes.pdf", "application/pdf", 6295, false))
        assertEquals("m=abc&n=File&t=&s=&bare=1&theme=dark", OpenLinks.forFile("abc", "", null, null, true))
    }

    @Test fun `Briefcase from the top, to look or to choose`() {
        assertEquals("browse=1&bare=1&theme=light", OpenLinks.forBrowse(false, false))
        assertEquals("browse=1&pick=1&bare=1&theme=dark", OpenLinks.forBrowse(true, true))
    }

    @Test fun `the ticket's path goes between Beetle and the viewer's parameters`() {
        assertEquals("$base/auth/open?t=abc#u=x&bare=1", OpenLinks.address("$base/", "/auth/open?t=abc", "u=x&bare=1"))
        assertNull(OpenLinks.address(base, "//evil.example/auth/open?t=abc", "u=x"))
        assertNull(OpenLinks.address(base, "https://evil.example/auth/open?t=abc", "u=x"))
        assertNull(OpenLinks.address(base, "/auth/open?t=abc#expired=1", "u=x"))
    }

    @Test fun `a ticket that was too old says so in the address`() {
        assertTrue(OpenLinks.expired("$base/open/#expired=1"))
        assertTrue(OpenLinks.expired("$base/open/#u=x&expired=1"))
        assertFalse(OpenLinks.expired("$base/open/#u=https%3A%2F%2Fa.example%2F%3Fexpired%3D1&bare=1"))
        assertFalse(OpenLinks.expired("$base/open/?expired=1"))
        assertFalse(OpenLinks.expired("$base/open/"))
    }

    // ---------- cards ----------

    private fun card(json: String) = BeetleJson.decodeFromString(OpenCard.serializer(), json)

    @Test fun `a card reads what Beetle says and ignores what it does not know`() {
        val c = card("""{"kind":"briefcase","what":"","how":"viewer","web":"https://briefcase.teamofsilicons.com/c:dev/Plans/report.pdf","site":"Briefcase","icon":"briefcase","title":"report.pdf","sub":"PDF · 6 KB · c:dev","file":{"name":"report.pdf","mime":"application/pdf","size":6295,"src":"/api/open/file?u=x"},"entry":{"id":"0810","can":{"read":true}},"owner":"c:dev"}""")
        assertEquals("report.pdf", c.title)
        assertEquals("PDF · 6 KB · c:dev", c.sub)
        assertTrue(c.inSheet)
        assertTrue(c.drawn)
        assertNull(c.thumb)
        val sheet = card("""{"kind":"calc","what":"doc","how":"window","web":"https://calc.teamofsilicons.com/s/k3j9xq2mpa7d","site":"Calc","icon":"table","title":"Budget","sub":"Calc · Dev","missing":true}""")
        assertTrue(sheet.inSheet)
        val page = card("""{"kind":"page","how":"web","web":"https://example.com/about","icon":"link","title":"example.com","sub":"example.com"}""")
        assertFalse(page.inSheet)
        assertFalse(page.drawn)
        assertFalse(card("{}").drawn)
    }

    private val rail = listOf(
        RailItem(key = "s:pebble", kind = "silicon", handle = "pebble", id = "si:pebble"),
        RailItem(key = "c:c:ana::c:dev", kind = "carbon", cid = "c:ana::c:dev", id = "c:ana"),
        RailItem(key = "c:g_team", kind = "group", cid = "g_team", id = "g_team"),
    )

    @Test fun `a chat's card is the chat in the list, or nothing`() {
        assertEquals("s:pebble", OpenLinks.chatKey(card("""{"kind":"beetle","how":"chat","hash":"#/s/pebble"}"""), rail))
        assertEquals("c:c:ana::c:dev", OpenLinks.chatKey(card("""{"kind":"beetle","how":"chat","hash":"#/c/c%3Aana%3A%3Ac%3Adev"}"""), rail))
        assertNull(OpenLinks.chatKey(card("""{"kind":"beetle","how":"chat","hash":"#/s/stranger"}"""), rail))
        assertNull(OpenLinks.chatKey(card("""{"kind":"beetle","how":"chat","hash":"#/settings"}"""), rail))
        assertEquals("c:g_team", OpenLinks.chatKey(card("""{"kind":"dm","what":"chat","how":"chat","id":"g_team"}"""), rail))
        assertEquals("c:c:ana::c:dev", OpenLinks.chatKey(card("""{"kind":"dm","what":"person","how":"chat","id":"c:ana"}"""), rail))
        assertNull(OpenLinks.chatKey(card("""{"kind":"dm","what":"person","how":"chat","id":"si:pebble"}"""), rail))
        assertNull(OpenLinks.chatKey(card("""{"kind":"dm","what":"chat","how":"chat","id":"elsewhere"}"""), rail))
        assertNull(OpenLinks.chatKey(card("""{"kind":"dm","what":"chat","how":"chat","id":""}"""), rail))
        assertNull(OpenLinks.chatKey(card("""{"kind":"ring","what":"call","how":"call","id":"g_team"}"""), rail))
    }

    // ---------- the bridge ----------

    private fun bar(json: String, from: OpenBar = OpenBar()) = (OpenLinks.parse(json) as OpenMessage.Bar).over(from)

    @Test fun `ready draws the bar, with what the page offers`() {
        val b = bar("""{"beetleOpen":1,"type":"ready","id":"","title":"Launch plan","sub":"Write · Dev","icon":"pencil-simple-line","kind":"write","web":"https://write.teamofsilicons.com/d/d_plan2026","site":"Write","download":"http://10.0.2.2:4771/api/open/doc/asset?u=x&a=export:md","depth":1,
            "actions":[{"id":"edit","label":"Edit","icon":"pencil-simple"},{"id":"export-pdf","label":"Download as PDF","icon":"download-simple"},{"id":"access","label":"Who can open this","icon":"users"}]}""")
        assertTrue(b.ready)
        assertEquals("Launch plan", b.title)
        assertEquals("Write", b.site)
        assertEquals(1, b.depth)
        assertEquals(listOf("edit", "export-pdf", "access"), b.actions.map { it.id })
        assertFalse(b.actions[0].primary)
        val plan = b.plan()
        assertEquals(listOf("do:edit", "download", "share"), plan.icons.map { it.what })
        assertEquals(listOf("do:export-pdf", "do:access", "external"), plan.more.map { it.what })
        assertEquals("Open in Write", plan.more.last().label)
        assertTrue(plan.buttons.isEmpty())
    }

    @Test fun `while editing, the actions up to the main one are buttons`() {
        val b = bar("""{"beetleOpen":1,"type":"ready","title":"Launch plan","web":"https://write.teamofsilicons.com/d/x","site":"Write","download":"","depth":1,
            "actions":[{"id":"cancel","label":"Cancel","icon":"x"},{"id":"save","label":"Save","icon":"check","primary":true,"disabled":true},{"id":"access","label":"Who can open this","icon":"users"}]}""")
        val plan = b.plan()
        assertEquals(listOf("do:cancel", "do:save"), plan.buttons.map { it.what })
        assertTrue(plan.buttons[1].primary)
        assertTrue(plan.buttons[1].disabled)
        assertTrue(plan.icons.isEmpty())
        assertEquals(listOf("do:access", "share", "external"), plan.more.map { it.what })
    }

    @Test fun `a file has its usual three, and a file from a chat only Download`() {
        val pdf = bar("""{"beetleOpen":1,"type":"ready","title":"a.pdf","web":"https://example.com/a.pdf","site":"","download":"http://10.0.2.2:4771/api/open/file?u=x&download=1","depth":1,"actions":[]}""").plan()
        assertEquals(listOf("download", "share", "external"), pdf.icons.map { it.what })
        assertEquals("Open in browser", pdf.icons.last().label)
        assertTrue(pdf.more.isEmpty())
        val sent = bar("""{"beetleOpen":1,"type":"ready","title":"notes.txt","web":"","site":"","download":"http://10.0.2.2:4771/api/media?u=abc&download=1","depth":1,"actions":[]}""").plan()
        assertEquals(listOf("download"), sent.icons.map { it.what })
        // An action whose icon the app has no glyph for waits behind "…".
        val odd = bar("""{"beetleOpen":1,"type":"ready","title":"x","web":"","download":"","actions":[{"id":"spin","label":"Spin","icon":"fan"}]}""").plan(drawable = { it != "fan" })
        assertTrue(odd.icons.isEmpty())
        assertEquals(listOf("do:spin"), odd.more.map { it.what })
    }

    @Test fun `title changes only what it says, and a page that says no actions keeps the bar's`() {
        val first = bar("""{"beetleOpen":1,"type":"ready","title":"bundle.zip","sub":"Archive · 26 KB","icon":"file-zip","web":"https://briefcase.teamofsilicons.com/c:dev/Media/bundle.zip","site":"Briefcase","download":"http://10.0.2.2:4771/d","depth":1,"actions":[{"id":"access","label":"Who can open this","icon":"users"}]}""")
        val inner = bar("""{"beetleOpen":1,"type":"title","title":"people.csv","sub":"Table · 24 B","icon":"file-csv","web":"","site":"","download":"blob:http://10.0.2.2:4771/1f0c","depth":2,"actions":[]}""", first)
        assertEquals("people.csv", inner.title)
        assertEquals(2, inner.depth)
        assertEquals("", inner.web)
        assertTrue(inner.actions.isEmpty())
        assertTrue(inner.ready)
        // An older page, which says nothing of actions: nothing extra, and nothing lost.
        val old = bar("""{"beetleOpen":1,"type":"title","title":"renamed.zip","sub":"Archive"}""", first)
        assertEquals("renamed.zip", old.title)
        assertEquals(first.web, old.web)
        assertEquals(first.actions, old.actions)
        assertFalse(bar("""{"beetleOpen":1,"type":"title","title":"x"}""").ready)
    }

    @Test fun `what is not well formed in a bar is left out`() {
        val b = bar("""{"beetleOpen":1,"type":"ready","title":"x","icon":"<img>","web":"javascript:alert(1)","depth":"many",
            "actions":[{"id":"ok","label":"Fine","icon":"check"},{"id":"bad id!","label":"No"},{"id":"nolabel","label":"  "},"junk",{"label":"No id"},{"id":"plain","label":"No icon","icon":"NOT VALID"}]}""")
        assertEquals("file", b.icon)
        assertEquals("", b.web)
        assertEquals(1, b.depth)
        assertEquals(listOf("ok", "plain"), b.actions.map { it.id })
        assertEquals("", b.actions[1].icon)
    }

    @Test fun `every other message of the table is read`() {
        assertEquals(OpenMessage.Save("http://10.0.2.2:4771/api/open/file?u=x&download=1", "report.pdf"), OpenLinks.parse("""{"beetleOpen":1,"type":"save","url":"http://10.0.2.2:4771/api/open/file?u=x&download=1","name":"report.pdf"}"""))
        assertEquals(OpenMessage.External("https://write.teamofsilicons.com/d/x"), OpenLinks.parse("""{"beetleOpen":1,"type":"external","url":"https://write.teamofsilicons.com/d/x"}"""))
        assertEquals(OpenMessage.Share("https://write.teamofsilicons.com/d/x", "Launch plan"), OpenLinks.parse("""{"beetleOpen":1,"type":"share","link":"https://write.teamofsilicons.com/d/x","title":"Launch plan"}"""))
        assertEquals(OpenMessage.Picked("https://briefcase.teamofsilicons.com/c:dev/Plans/notes.txt", "notes.txt"), OpenLinks.parse("""{"beetleOpen":1,"type":"picked","link":"https://briefcase.teamofsilicons.com/c:dev/Plans/notes.txt","name":"notes.txt"}"""))
        assertEquals(OpenMessage.Copy("some words"), OpenLinks.parse("""{"beetleOpen":1,"type":"copy","text":"some words"}"""))
        assertEquals(OpenMessage.Link("mailto:ana@example.com"), OpenLinks.parse("""{"beetleOpen":1,"type":"link","href":"mailto:ana@example.com"}"""))
        assertEquals(OpenMessage.Close, OpenLinks.parse("""{"beetleOpen":1,"type":"close","id":""}"""))
        assertEquals(OpenMessage.Piece("k1", "aGk=", done = true, failed = false), OpenLinks.parse("""{"beetleOpen":1,"type":"piece","key":"k1","data":"aGk=","done":true}"""))
    }

    @Test fun `what is not the page's message is nothing`() {
        assertNull(OpenLinks.parse("""{"type":"close"}"""))
        assertNull(OpenLinks.parse("""{"beetleOpen":2,"type":"close"}"""))
        assertNull(OpenLinks.parse("""{"beetleOpen":1,"type":"escape"}"""))
        assertNull(OpenLinks.parse("""{"beetleOpen":1}"""))
        assertNull(OpenLinks.parse("""["beetleOpen",1]"""))
        assertNull(OpenLinks.parse("not json"))
        // An address that is not one: no browser, no share, no link in the composer.
        assertNull(OpenLinks.parse("""{"beetleOpen":1,"type":"external","url":"intent://x#Intent;end"}"""))
        assertNull(OpenLinks.parse("""{"beetleOpen":1,"type":"share","link":"javascript:alert(1)","title":"x"}"""))
        assertNull(OpenLinks.parse("""{"beetleOpen":1,"type":"picked","link":"file:///sdcard/x","name":"x"}"""))
        assertNull(OpenLinks.parse("""{"beetleOpen":1,"type":"save","url":"","name":"x"}"""))
    }

    @Test fun `a save is this Beetle's address or a blob of its page`() {
        assertEquals("http", OpenLinks.saveKind("$base/api/open/file?u=x&download=1", base))
        assertEquals("blob", OpenLinks.saveKind("blob:$base/3f2a1b0c-aaaa-bbbb-cccc-1234567890ab", base))
        assertNull(OpenLinks.saveKind("https://evil.example/a.apk", base))
        assertNull(OpenLinks.saveKind("blob:https://evil.example/3f2a", base))
        assertNull(OpenLinks.saveKind("file:///data/data/x", base))
        assertNull(OpenLinks.saveKind("content://x/y", base))
    }

    @Test fun `only plain words are ever run in the page`() {
        assertEquals("window.beetleOpen&&window.beetleOpen.act('do:export-pdf')", OpenLinks.act("do:export-pdf"))
        assertEquals("window.beetleOpen&&window.beetleOpen.act('theme:dark')", OpenLinks.act("theme:dark"))
        assertNull(OpenLinks.act("back');alert(1);('"))
        assertNull(OpenLinks.act(""))
        assertNotNull(OpenLinks.readBlob("blob:$base/3f2a1b0c-aaaa-bbbb-cccc-1234567890ab", "k-1"))
        assertNull(OpenLinks.readBlob("blob:$base/x');alert(1);('", "k"))
        assertNull(OpenLinks.readBlob("$base/api/open/file?u=x", "k"))
        assertNull(OpenLinks.readBlob("blob:$base/3f2a", "k')"))
    }

    @Test fun `a file is kept under a name that is only a name`() {
        assertEquals("report.pdf", OpenLinks.fileName("report.pdf", ""))
        OpenLinks.fileName("../../etc/passwd", "").let { assertFalse(it, it.contains('/') || it.startsWith(".")) }
        assertEquals("a_b.txt", OpenLinks.fileName("a/b.txt", ""))
        assertEquals("hidden", OpenLinks.fileName(".hidden", ""))
        assertEquals("q3.md", OpenLinks.fileName("", "$base/files/q3.md?x=1"))
        assertEquals("file", OpenLinks.fileName("", ""))
        assertEquals("Q3 plan.pdf", OpenLinks.nameIn("attachment; filename*=UTF-8''Q3%20plan.pdf"))
        assertEquals("deck.pptx", OpenLinks.nameIn("attachment; filename=\"deck.pptx\""))
        assertNull(OpenLinks.nameIn("inline"))
        assertNull(OpenLinks.nameIn(null))
    }
}
