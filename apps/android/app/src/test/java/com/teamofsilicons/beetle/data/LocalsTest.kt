package com.teamofsilicons.beetle.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** The names and kinds of files brought into Beetle's storage. */
class LocalsTest {
    @Test fun aNameIsKeptFlatAndVisible() {
        assertEquals("report.pdf", Locals.safeName("report.pdf"))
        val odd = Locals.safeName("../../etc/.passwd")
        assertFalse('/' in odd)
        assertFalse(odd.startsWith("."))
        assertEquals("file", Locals.safeName("   "))
        assertEquals("ab.txt", Locals.safeName("a\u0000b\n.txt"))
    }

    @Test fun aLongNameKeepsItsEnding() {
        val n = Locals.safeName("x".repeat(300) + ".pdf")
        assertEquals(120, n.length)
        assertTrue(n.endsWith(".pdf"))
    }

    @Test fun whatTheAppSaysWinsUnlessItSaysNothing() {
        assertEquals("application/pdf", Locals.mimeOf("application/pdf", "a.bin"))
        assertEquals("image/jpeg", Locals.mimeOf("image/*", "a.jpg"))
        assertEquals("image/jpeg", Locals.mimeOf("*/*", "IMG_1.JPEG"))
        assertEquals("application/pdf", Locals.mimeOf("application/octet-stream", "a.pdf"))
        assertEquals("text/x-vcard", Locals.mimeOf(null, "ana.vcf"))
        assertEquals("text/plain", Locals.mimeOf("Text/Plain; charset=utf-8", null))
        assertEquals("application/octet-stream", Locals.mimeOf(null, null))
    }

    @Test fun aNamelessFileGetsAName() {
        assertEquals("photo.jpg", Locals.nameFor(null, "image/jpeg"))
        assertEquals("video.mp4", Locals.nameFor("", "video/mp4"))
        assertEquals("IMG_2.jpg", Locals.nameFor("IMG_2", "image/jpeg"))
        assertEquals("notes.txt", Locals.nameFor("notes.txt", "text/plain"))
        assertEquals("file", Locals.nameFor(null, "application/x-unheard-of"))
    }

    @Test fun kinds() {
        assertEquals("gif", Locals.kindOf("image/gif"))
        assertEquals("image", Locals.kindOf("image/heic"))
        assertEquals("video", Locals.kindOf("video/mp4"))
        assertEquals("audio", Locals.kindOf("audio/mp4"))
        assertEquals("file", Locals.kindOf("message/rfc822"))
    }

    @Test fun tooBigSaysTheLimit() {
        assertEquals("clip.mp4 is too big to send (25 MB at most).", Locals.tooBig("clip.mp4", 25_000_000))
    }

    @Test fun keptFilesHaveTheirOwnNames() {
        assertTrue(Kept.fileName("chat:s:pebble") != Kept.fileName("chat:s_pebble"))
        assertTrue(Kept.fileName("chat:c:a::b").matches(Regex("[A-Za-z0-9_-]+\\.json")))
    }
}
