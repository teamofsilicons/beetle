package com.teamofsilicons.beetle.update

import com.teamofsilicons.beetle.data.arr
import com.teamofsilicons.beetle.data.bool
import com.teamofsilicons.beetle.data.str
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull

/**
 * A version of Beetle: as people read it ("1.3.1") and its build number. A different one is not a newer one: whoever has
 * 1.3.1 is not asked to take 1.3.0. Beetle's server (server/newer.js) and its other apps decide the same way
 * (apps/apple/Shared/Core/Newer.swift, Beetle.Core/Newer.cs), with the same cases in their tests.
 */
data class AppVersion(val name: String?, val code: Long?) {
    /** The version decides, and between two of one version the build. Without a version on either side only the build can say it. What can't be told is not newer. */
    fun olderThan(out: AppVersion): Boolean {
        val a = numbers(name)
        val b = numbers(out.name)
        if (a != null && b != null) for (i in 0..3) if (a[i] != b[i]) return a[i] < b[i]
        val x = code ?: 0
        val y = out.code ?: 0
        return x > 0 && y > 0 && x < y
    }

    companion object {
        /** "1.3.1" as four numbers, or null for what is not a version ("dev"). */
        fun numbers(v: String?): List<Int>? {
            if (v == null || !Regex("^[0-9]{1,9}(\\.[0-9]{1,9}){0,3}$").matches(v)) return null
            val n = v.split('.').map { it.toInt() }
            return n + List(4 - n.size) { 0 }
        }
    }
}

/** One of Beetle's apps, as `GET /api/apps` says it. A Beetle from before has no such answer. */
data class AppOut(val id: String, val name: String, val url: String?, val version: String?, val minOs: String?, val news: List<String>, val devices: List<Holder>) {
    data class Holder(val name: String, val version: String?, val waits: Boolean)

    /** "1.4.0 · macOS 14 or later" */
    val about: String
        get() {
            val least = AppVersion.numbers(minOs)?.let { if (it[1] == 0) "${it[0]}" else "${it[0]}.${it[1]}" }
            val system = when (id) {
                "macos" -> least?.let { "macOS $it or later" }
                "ios" -> least?.let { "iOS $it or later" }
                "windows" -> "Windows 10 or later"
                else -> null
            }
            return listOfNotNull(version, system).joinToString(" · ")
        }

    companion object {
        fun of(said: JsonObject): List<AppOut> = said.arr("apps").orEmpty().mapNotNull { a ->
            val o = a as? JsonObject ?: return@mapNotNull null
            val name = o.str("name") ?: return@mapNotNull null
            AppOut(
                o.str("id") ?: return@mapNotNull null, name, o.str("url"), o.str("version"), o.str("min_os"),
                o.arr("news").orEmpty().mapNotNull { (it as? JsonPrimitive)?.takeIf { p -> p !is JsonNull }?.contentOrNull },
                o.arr("devices").orEmpty().mapNotNull { d -> (d as? JsonObject)?.let { Holder(it.str("name") ?: name, it.str("version"), it.bool("waits")) } },
            )
        }
    }
}
