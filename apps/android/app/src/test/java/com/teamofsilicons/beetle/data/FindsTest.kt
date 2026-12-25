package com.teamofsilicons.beetle.data

import org.junit.Assert.assertEquals
import org.junit.Test

class FindsTest {
    private fun e(id: String, at: String, text: String = "", vararg a: Attachment) = Entry(id = id, text = text, at = at, attachments = a.toList())
    private fun pic(n: String) = Attachment(kind = "image", url = "/api/media?u=$n", name = "$n.jpg")

    @Test fun `links lose what only ends their sentence`() {
        assertEquals(
            listOf("https://a.b/c", "https://en.wikipedia.org/wiki/Moss_(plant)", "http://x.y"),
            linksOf(e("1", "", "See https://a.b/c, or (https://en.wikipedia.org/wiki/Moss_(plant)). Also http://x.y! And https://a.b/c again.")),
        )
        assertEquals(emptyList<String>(), linksOf(e("1", "", "https:// and mailto:a@b.c")))
        assertEquals(listOf("https://card.x/1"), linksOf(e("1", "", "", Attachment(kind = "link", url = "https://card.x/1"))))
    }

    @Test fun `pictures go two to a row, and never across a month`() {
        val rows = sharedIn(listOf(e("3", "2026-12-20", "", pic("a"), pic("b"), pic("c")), e("2", "2026-12-02", "", Attachment(kind = "file", url = "/f", name = "plan.pdf")), e("1", "2026-11-30", "", pic("d"))), "all")
        assertEquals(listOf(listOf("a.jpg", "b.jpg"), listOf("c.jpg"), listOf("plan.pdf"), listOf("d.jpg")), rows.map { r -> r.map { it.second.title } })
    }

    @Test fun `a pin shows at once, and so does taking one off`() {
        fun p(id: String, at: String?) = Entry(id = id, text = id, pinned = at?.let { Pinned(at = it) })
        val listed = listOf(p("b", "2026-12-02"), p("a", "2026-12-01"))
        assertEquals(listOf("b", "a"), pinsNow(listed, emptyList()).map { it.id })
        assertEquals(listOf("c", "a"), pinsNow(listed, listOf(p("b", null), p("c", "2026-12-03"), p("d", null))).map { it.id })
    }

    @Test fun `each kind shows its own, and a sticker is not something shared`() {
        val items = listOf(e("1", "2026-12-20", "https://a.b", pic("a"), Attachment(kind = "audio", url = "/v", voice = true), Attachment(kind = "gif", url = "/s", sticker = Sticker("s"))))
        fun titles(kind: String) = sharedIn(items, kind).flatten().map { it.second.title }
        assertEquals(listOf("a.jpg", "Voice note", "a.b"), titles("all"))
        assertEquals(listOf("a.jpg", "Voice note"), titles("files"))
        assertEquals(listOf("a.b"), titles("links"))
        assertEquals(listOf("Voice note"), titles("audio"))
    }
}
