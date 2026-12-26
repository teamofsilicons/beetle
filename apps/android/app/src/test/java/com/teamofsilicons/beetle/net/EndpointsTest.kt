package com.teamofsilicons.beetle.net

import com.teamofsilicons.beetle.data.SignIn
import com.teamofsilicons.beetle.data.keptNow
import com.teamofsilicons.beetle.data.ofNow
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** The one place addresses are in: the usual ones, others for a phone that is told them, and what was kept before. */
class EndpointsTest {
    @After fun usual() = Endpoints.say(emptyMap(), emptyMap())

    @Test fun `the usual Beetle`() {
        Endpoints.say(emptyMap(), emptyMap())
        assertEquals("https://backend.beetle.teamofsilicons.com", Endpoints.backend)
        assertEquals("https://beetle.teamofsilicons.com", Endpoints.page)
        assertEquals("", Endpoints.realm)
    }

    @Test fun `the environment wins over the saved setting, and both over the usual one`() {
        val kept = mapOf("beetle-backend-url" to "https://backend.beetle.example.com/", "beetle-url" to "https://beetle.example.com")
        Endpoints.say(kept, emptyMap())
        assertEquals("https://backend.beetle.example.com", Endpoints.backend)
        assertEquals("https://beetle.example.com", Endpoints.page)
        assertEquals("-https---backend-beetle-example-com", Endpoints.realm)
        Endpoints.say(kept, mapOf("SILICON_BEETLE_BACKEND_URL" to "http://10.0.2.2:4760", "SILICON_BEETLE_URL" to "http://10.0.2.2:4999"))
        assertEquals("http://10.0.2.2:4760", Endpoints.backend)
        assertEquals("http://10.0.2.2:4999", Endpoints.page)
    }

    @Test fun `the pages are where the server's name says`() {
        Endpoints.say(emptyMap(), mapOf("SILICON_BEETLE_BACKEND_URL" to "http://10.0.2.2:4760"))
        assertEquals("http://10.0.2.2:4761", Endpoints.page)
        Endpoints.say(emptyMap(), mapOf("SILICON_BEETLE_BACKEND_URL" to "https://backend.beetle.example.com"))
        assertEquals("https://beetle.example.com", Endpoints.page)
    }

    @Test fun `only an address, and only https away from this computer`() {
        for (bad in listOf("http://beetle.example.com", "ftp://beetle.example.com", "https://me:pw@beetle.example.com", "https://beetle.example.com/x", "https://beetle.example.com?x=1", "beetle", ""))
            assertNull(bad, Endpoints.checked(bad))
        Endpoints.say(mapOf("beetle-backend-url" to "http://beetle.example.com"), emptyMap())
        assertEquals(Endpoints.LIVE, Endpoints.backend)
    }

    @Test fun `the other apps' hosts`() {
        assertEquals("write", Endpoints.service("Write.teamofsilicons.com"))
        assertEquals("briefcase", Endpoints.service("backend.briefcase.teamofsilicons.com"))
        assertEquals("briefcase", Endpoints.service("api.briefcase.teamofsilicons.com"))
        for (other in listOf("write.teamofsilicons.com.evil.example", "beetle.teamofsilicons.com", "example.com")) assertNull(other, Endpoints.service(other))
        Endpoints.say(mapOf("write-url" to "https://write.example.com"), emptyMap())
        assertEquals("write", Endpoints.service("write.example.com"))
        assertNull(Endpoints.service("write.teamofsilicons.com"))
        assertNull(Endpoints.ours("teamofsilicons.com"))
        assertEquals(listOf("backend", "dm"), Endpoints.ours("backend.dm.teamofsilicons.com"))
    }

    @Test fun `what was kept under Beetle's address before is still theirs`() {
        assertEquals(Endpoints.LIVE, SignIn("https://beetle.teamofsilicons.com", "s", "c1").ofNow().base)
        assertEquals("s", SignIn("https://beetle.teamofsilicons.com", "s", "c1").ofNow().sid)
        assertEquals("http://10.0.2.2:4760", SignIn("http://10.0.2.2:4760", "s").ofNow().base)
        assertEquals("https://backend.beetle.teamofsilicons.com|c1|d:s:scout", keptNow("https://beetle.teamofsilicons.com|c1|d:s:scout"))
        assertNull(keptNow("https://backend.beetle.teamofsilicons.com|c1|d:s:scout"))
        assertNull(keptNow("signed-out|d:s:scout"))
    }
}
