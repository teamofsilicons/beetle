package com.teamofsilicons.beetle.ui

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull

// Every emoji, as Beetle's web pages have them (web/vendor/emoji/emoji.json): by category, with the names
// they go by, and what finds them (EmojiFinder). Nothing here draws: it is the part that can be tried without a phone.

/** [place]: where it stands in the file, which is how [EmojiFinder] calls it. */
data class EmojiItem(val emoji: String, val about: String, val names: List<String>, val category: Int, val tags: List<String>, val place: Int = -1) {
    /** The name shown with it for ":q": the one that was typed, or begun (the shortest); else its first. */
    fun nameFor(q: String): String {
        val k = EmojiFinder.key(q)
        return names.firstOrNull { EmojiFinder.key(it) == k } ?: names.filter { EmojiFinder.key(it).startsWith(k) }.minByOrNull { it.length } ?: names.firstOrNull() ?: emoji
    }
}

data class EmojiSet(val categories: List<String>, val items: List<EmojiItem>, val finder: EmojiFinder? = null) {
    /** Each category that has any, with its emoji, in the file's order. */
    val byCategory: List<Pair<String, List<EmojiItem>>> by lazy {
        categories.mapIndexed { i, name -> name to items.filter { it.category == i } }.filter { it.second.isNotEmpty() }
    }

    private val byPlace: Map<Int, EmojiItem> by lazy { items.associateBy { it.place } }

    /** The emoji [q] finds, by name and by what it means, the best first. Those this phone cannot draw are not in [items]. */
    fun search(q: String, most: Int = 64): List<EmojiItem> = finder?.find(q, Int.MAX_VALUE).orEmpty().asSequence().mapNotNull { byPlace[it] }.take(most).toList()

    /** The emoji of a name, as ":smile:" means it. */
    fun named(name: String): String? = byName[name.lowercase()]
    private val byName: Map<String, String> by lazy { buildMap { items.forEach { e -> e.names.forEach { putIfAbsent(it.lowercase(), e.emoji) } } } }

    /**
     * What ":smi" offers, the best first, each with the name it goes by there. Words after a space belong to it only
     * while they may be a name or a phrase (":ship it"); past that it is a sentence, and nothing is offered.
     */
    fun fits(q: String, most: Int = 40): List<Pair<EmojiItem, String>> =
        if (' ' in q && finder?.begins(q) != true) emptyList() else search(q, most).map { it to it.nameFor(q) }

    companion object {
        /** "smiley_cat" and "smiley-cat" as "smiley cat". */
        fun spaced(s: String): String = s.lowercase().replace('_', ' ').replace('-', ' ')

        /** From the file: `{ categories: [name], items: [[emoji, about, [names], category, [tags]?]] }`. Rows it cannot read are left out. */
        fun parse(json: JsonElement, finder: EmojiFinder? = null): EmojiSet {
            val o = json as? JsonObject ?: return EmojiSet(emptyList(), emptyList())
            val categories = (o["categories"] as? JsonArray).orEmpty().map { (it as? JsonPrimitive)?.contentOrNull.orEmpty() }
            fun words(e: JsonElement?) = (e as? JsonArray).orEmpty().mapNotNull { (it as? JsonPrimitive)?.contentOrNull }
            val items = (o["items"] as? JsonArray).orEmpty().mapIndexedNotNull { place, row ->
                val r = row as? JsonArray ?: return@mapIndexedNotNull null
                val emoji = (r.getOrNull(0) as? JsonPrimitive)?.contentOrNull?.takeIf { it.isNotBlank() } ?: return@mapIndexedNotNull null
                EmojiItem(emoji, (r.getOrNull(1) as? JsonPrimitive)?.contentOrNull.orEmpty(), words(r.getOrNull(2)), (r.getOrNull(3) as? JsonPrimitive)?.intOrNull ?: 0, words(r.getOrNull(4)), place)
            }
            return EmojiSet(categories, items, finder)
        }
    }
}
