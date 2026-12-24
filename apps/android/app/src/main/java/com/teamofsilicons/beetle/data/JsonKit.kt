package com.teamofsilicons.beetle.data

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.longOrNull

// Reading the loose JSON of events without a class for each of them.

fun JsonObject.str(key: String): String? = (this[key] as? JsonPrimitive)?.takeIf { it !is JsonNull }?.contentOrNull
fun JsonObject.long(key: String): Long? = (this[key] as? JsonPrimitive)?.longOrNull
fun JsonObject.bool(key: String): Boolean = (this[key] as? JsonPrimitive)?.booleanOrNull ?: false
fun JsonObject.obj(key: String): JsonObject? = this[key] as? JsonObject
fun JsonObject.arr(key: String): JsonArray? = this[key] as? JsonArray
val JsonObject.type: String get() = str("type").orEmpty()

/**
 * A silicon's stream also carries, to its custodian, the turns of its other sessions (its own pulses,
 * its chats with other people). Those name no carbon and are never part of this chat (web/tabhost.js
 * onEvent); this chat's own turns name the carbon they are for.
 */
val JsonObject.turnElsewhere: Boolean get() = type.startsWith("turn.") && str("carbon").isNullOrEmpty()

inline fun <reified T> JsonElement.decode(): T = BeetleJson.decodeFromJsonElement(kotlinx.serialization.serializer<T>(), this)
inline fun <reified T> T.encode(): JsonElement = BeetleJson.encodeToJsonElement(kotlinx.serialization.serializer<T>(), this)

/** A JSON object from pairs, leaving out the ones that are null. */
fun json(vararg pairs: Pair<String, Any?>): JsonObject = JsonObject(pairs.mapNotNull { (k, v) -> v?.let { k to toJson(it) } }.toMap())

fun toJson(v: Any?): JsonElement = when (v) {
    null -> JsonNull
    is JsonElement -> v
    is String -> JsonPrimitive(v)
    is Number -> JsonPrimitive(v)
    is Boolean -> JsonPrimitive(v)
    is Map<*, *> -> JsonObject(v.entries.associate { (k, x) -> k.toString() to toJson(x) })
    is Iterable<*> -> JsonArray(v.map { toJson(it) })
    else -> JsonPrimitive(v.toString())
}
