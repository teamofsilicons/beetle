package com.teamofsilicons.beetle

import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import org.junit.Assert.assertEquals
import com.teamofsilicons.beetle.update.releaseOf
import org.junit.Assert.assertNull
import org.junit.Test

class UpdateTest {
    @Test fun onlyAdvertiseANewerNamedBuild() {
        val release = buildJsonObject { put("versionCode", 16); put("versionName", "1.10.0") }
        assertEquals("1.10.0", releaseOf(release, 15)?.name)
        assertNull(releaseOf(release, 16))
        assertNull(releaseOf(release, 17))
        assertNull(releaseOf(buildJsonObject { put("versionCode", 18) }, 16))
        assertNull(releaseOf(buildJsonObject { put("versionName", "2.0") }, 16))
    }

    /** The file comes from this Beetle and nowhere else, whatever its description says. */
    @Test fun onlyBeetlesOwnFileIsFetched() {
        fun at(url: String?, sha: String? = null) = releaseOf(buildJsonObject { put("versionCode", 20); put("versionName", "2.0"); url?.let { put("url", it) }; sha?.let { put("sha256", it) } }, 18)!!
        assertEquals("/android/Beetle.apk", at(null).path)
        assertEquals("/android/Beetle-2.0.apk?v=20", at("/android/Beetle-2.0.apk?v=20").path)
        for (bad in listOf("https://example.com/Beetle.apk", "//example.com/a.apk", "/android/../x.apk", "/files/x.apk", "/android/x.zip")) assertEquals(bad, "/android/Beetle.apk", at(bad).path)
        assertEquals("ab".repeat(32), at(null, "AB".repeat(32)).sha256)
        assertNull(at(null, "not a sum").sha256)
    }
}
