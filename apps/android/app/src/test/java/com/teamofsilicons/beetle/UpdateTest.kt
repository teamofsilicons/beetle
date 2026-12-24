package com.teamofsilicons.beetle

import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class UpdateTest {
    @Test fun onlyAdvertiseANewerNamedBuild() {
        val release = buildJsonObject { put("versionCode", 16); put("versionName", "1.10.0") }
        assertEquals("1.10.0", availableUpdate(release, 15))
        assertNull(availableUpdate(release, 16))
        assertNull(availableUpdate(release, 17))
        assertNull(availableUpdate(buildJsonObject { put("versionCode", 18) }, 16))
        assertNull(availableUpdate(buildJsonObject { put("versionName", "2.0") }, 16))
    }
}
