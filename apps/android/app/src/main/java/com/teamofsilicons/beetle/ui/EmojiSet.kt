package com.teamofsilicons.beetle.ui

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull

// Every emoji, as Beetle's web pages have them (web/vendor/emoji/emoji.json): by category, with the
// names and words they are found by. Nothing here draws: it is the part that can be tried without a phone.

data class EmojiItem(val emoji: String, val about: String, val names: List<String>, val category: Int, val tags: List<String>)

data class EmojiSet(val categories: List<String>, val items: List<EmojiItem>) {
    /** Each category that has any, with its emoji, in the file's order. */
    val byCategory: List<Pair<String, List<EmojiItem>>> by lazy {
        categories.mapIndexed { i, name -> name to items.filter { it.category == i } }.filter { it.second.isNotEmpty() }
    }

    /** What each emoji is found by, made once: its names, tags and description in small letters. */
    private val hay: List<String> by lazy { items.map { (it.names + it.tags + it.about).joinToString(" ").lowercase().replace('_', ' ') } }

    /**
     * The emoji [q] finds: every word of it somewhere in an emoji's name, description or tags. Those
     * whose name starts with it come first, then the rest in the file's order.
     */
    fun search(q: String, most: Int = 64): List<EmojiItem> {
        val words = q.lowercase().split(Regex("[^\\p{L}\\p{N}]+")).filter { it.isNotEmpty() }
        if (words.isEmpty()) return emptyList()
        val whole = words.joinToString("_")
        return items.filterIndexed { i, _ -> hay[i].let { h -> words.all { w -> h.contains(w) } } }
            .sortedBy { item -> if (item.names.any { it == whole }) 0 else if (item.names.any { it.startsWith(whole) } || item.about.startsWith(words[0])) 1 else 2 }
            .take(most)
    }

    /** The emoji of a name, as ":smile:" means it. */
    fun named(name: String): String? = byName[name.lowercase()]
    private val byName: Map<String, String> by lazy { buildMap { items.forEach { e -> e.names.forEach { putIfAbsent(it.lowercase(), e.emoji) } } } }

    /** Each emoji's names and tags as [fits] compares them. */
    private val plain: List<Pair<List<String>, List<String>>> by lazy { items.map { e -> e.names.map(::spaced) to e.tags.map(::spaced) } }

    /**
     * What ":smi" offers, the best first, each with the name it was found by: the whole name, a name that
     * starts with it (the shortest first), a tag that is it, a tag that starts with it, then the rest.
     */
    fun fits(q: String, most: Int = 8): List<Pair<EmojiItem, String>> {
        val w = spaced(q).trim()
        if (w.isEmpty()) return emptyList()
        class Fit(val item: EmojiItem, val name: String, val rank: Int, val length: Int)
        return items.mapIndexedNotNull { i, e ->
            if (e.names.isEmpty()) return@mapIndexedNotNull null
            val (names, tags) = plain[i]
            val whole = names.indexOf(w)
            val start = names.indices.filter { names[it].startsWith(w) }.minByOrNull { names[it].length }
            when {
                whole >= 0 -> Fit(e, e.names[whole], 0, 0)
                start != null -> Fit(e, e.names[start], 1, names[start].length)
                w in tags -> Fit(e, e.names[0], 2, 0)
                tags.any { it.startsWith(w) } -> Fit(e, e.names[0], 3, 0)
                names.any { it.contains(w) } || " ${e.about.lowercase()}".contains(" $w") -> Fit(e, e.names[0], 4, 0)
                else -> null
            }
        }.sortedWith(compareBy({ it.rank }, { it.length })).take(most).map { it.item to it.name }
    }

    companion object {
        /** "smiley_cat" and "smiley-cat" as "smiley cat". */
        fun spaced(s: String): String = s.lowercase().replace('_', ' ').replace('-', ' ')

        /** From the file: `{ categories: [name], items: [[emoji, about, [names], category, [tags]?]] }`. Rows it cannot read are left out. */
        fun parse(json: JsonElement): EmojiSet {
            val o = json as? JsonObject ?: return EmojiSet(emptyList(), emptyList())
            val categories = (o["categories"] as? JsonArray).orEmpty().map { (it as? JsonPrimitive)?.contentOrNull.orEmpty() }
            fun words(e: JsonElement?) = (e as? JsonArray).orEmpty().mapNotNull { (it as? JsonPrimitive)?.contentOrNull }
            val items = (o["items"] as? JsonArray).orEmpty().mapNotNull { row ->
                val r = row as? JsonArray ?: return@mapNotNull null
                val emoji = (r.getOrNull(0) as? JsonPrimitive)?.contentOrNull?.takeIf { it.isNotBlank() } ?: return@mapNotNull null
                EmojiItem(emoji, (r.getOrNull(1) as? JsonPrimitive)?.contentOrNull.orEmpty(), words(r.getOrNull(2)), (r.getOrNull(3) as? JsonPrimitive)?.intOrNull ?: 0, words(r.getOrNull(4)))
            }
            return EmojiSet(categories, items)
        }
    }
}
