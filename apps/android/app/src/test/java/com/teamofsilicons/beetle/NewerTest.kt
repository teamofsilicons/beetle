package com.teamofsilicons.beetle

import com.teamofsilicons.beetle.update.AppOut
import com.teamofsilicons.beetle.update.AppVersion
import com.teamofsilicons.beetle.update.releaseOf
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.put
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** The same cases as the server's (test/versions.test.js), the Apple apps' and the Windows app's. */
class NewerTest {
    private fun v(name: String?, code: Long?) = AppVersion(name, code)

    @Test fun aDifferentVersionIsNotANewerOne() {
        val cases = listOf(
            Triple(v("1.3.1", 9), v("1.3.0", 6), false), Triple(v("1.3.1", 9), v("1.3.0", 12), false), Triple(v("1.3.0", 6), v("1.3.1", 9), true),
            Triple(v("1.3.0", 6), v("1.3.0", 6), false), Triple(v("1.3.0", 6), v("1.3.0", 7), true), Triple(v("1.3.0", 7), v("1.3.0", 6), false),
            Triple(v("1.9.0", 20), v("1.10.0", 21), true), Triple(v("1.10.0", 21), v("1.9.0", 22), false), Triple(v("1.3", 6), v("1.3.0", 6), false),
            Triple(v("1.9.0", null), v("1.10.0", 16), true), Triple(v("1.10.0", null), v("1.10.0", 16), false),
            Triple(v("dev", 5), v("1.3.0", 6), true), Triple(v("dev", null), v("1.3.0", 6), false), Triple(v("1.3.0", 6), v(null, null), false),
        )
        for ((have, out, newer) in cases) assertEquals("$have and $out", newer, have.olderThan(out))
    }

    /** Android refuses a lower build whatever its version says, and a higher build of an older version is not newer. */
    @Test fun whatIsOfferedCanBePutIn() {
        fun said(name: String, code: Int) = buildJsonObject { put("versionName", name); put("versionCode", code) }
        assertEquals("1.15.0", releaseOf(said("1.15.0", 24), 23, "1.14.0")?.name)
        assertNull(releaseOf(said("1.15.0", 22), 23, "1.14.0"))
        assertNull(releaseOf(said("1.13.0", 24), 23, "1.14.0"))
        assertEquals(24L, releaseOf(said("1.14.0", 24), 23, "1.14.0")?.code)
    }

    @Test fun theAppsAsBeetleSaysThem() {
        val said = Json.parseToJsonElement("""{"apps":[{"id":"macos","name":"Mac","url":"/macos/Beetle.dmg","version":"1.4.0","min_os":"14.0","news":["One",null],"devices":[{"name":"Studio","version":"1.3.1","waits":true}]},{"name":"?"}]}""").jsonObject
        val apps = AppOut.of(said)
        assertEquals(1, apps.size)
        assertEquals("1.4.0 · macOS 14 or later", apps[0].about)
        assertEquals(listOf("One"), apps[0].news)
        assertEquals(listOf(AppOut.Holder("Studio", "1.3.1", true)), apps[0].devices)
        assertEquals(emptyList<AppOut>(), AppOut.of(buildJsonObject { }))
    }
}
