package com.teamofsilicons.beetle.ui.chat

import com.teamofsilicons.beetle.data.BeetleJson
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** What an edited message said before, as Beetle answers it: the oldest first, a count of files with each. */
class VersionsTest {
    private fun read(s: String) = BeetleJson.decodeFromString(Versions.serializer(), s).versions

    @Test fun theOldestFirstAndWhatItSaysNowLast() {
        val got = read("""{"versions":[{"text":"See you at five","at":"2026-12-12T08:00:00.000Z","attachments":0},{"text":"See you at six","at":"2026-12-12T08:02:00.000Z","attachments":2}]}""")
        assertEquals(listOf("See you at five", "See you at six"), got.map { it.text })
        assertEquals("2026-12-12T08:02:00.000Z", got.last().at)
        assertNull(got.first().files)
        assertEquals("2 files", got.last().files)
    }

    @Test fun aWordingWithNoTimeOrOneFile() {
        val got = read("""{"versions":[{"text":"","at":null,"attachments":1}]}""").single()
        assertNull(got.at)
        assertEquals("1 file", got.files)
    }

    @Test fun nothingKept() {
        assertEquals(emptyList<Version>(), read("{}"))
    }
}
