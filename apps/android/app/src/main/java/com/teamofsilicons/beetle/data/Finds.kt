package com.teamofsilicons.beetle.data

import kotlinx.serialization.Serializable
import java.net.URI

// What finding things again in a chat answers (web/chat-finds.js): a page of messages, and the
// files and links to draw from them.

/** A page of messages, newest first; [older] asks for the next one, and is null at the end. */
@Serializable
data class Found(val items: List<Entry> = emptyList(), val older: String? = null)

/** One thing shared in a message: a file, or a link its words carry. */
data class Shared(val file: Attachment? = null, val link: String? = null) {
    val key: String get() = link ?: file?.url.orEmpty()
    val picture: Boolean get() = file != null && file.kind in PICTURES
    val title: String get() = when {
        link != null -> runCatching { URI(link).host?.removePrefix("www.") }.getOrNull() ?: link
        file?.voice == true -> "Voice note"
        else -> file?.name?.ifBlank { null } ?: if (file?.kind == "audio") "Audio" else "File"
    }

    private companion object { val PICTURES = setOf("image", "gif", "video") }
}

private val ADDRESS = Regex("\\bhttps?://[^\\s<>\"'`]+", RegexOption.IGNORE_CASE)

/** The links a message carries, once each, without what only ends its sentence. */
fun linksOf(e: Entry): List<String> {
    val said = ADDRESS.findAll(e.text).map { m ->
        var u = m.value.trimEnd('.', ',', ':', ';', '!', '?', '*', '_', '~', '…')
        while (u.isNotEmpty() && ((u.last() == ')' && u.count { it == '(' } < u.count { it == ')' }) || (u.last() == ']' && u.count { it == '[' } < u.count { it == ']' }) || (u.last() == '}' && u.count { it == '{' } < u.count { it == '}' }))) u = u.dropLast(1)
        u
    }.filter { runCatching { URI(it).host != null }.getOrDefault(false) }
    return (said + e.attachments.filter { it.kind == "link" && it.url.isNotBlank() }.map { it.url }).distinct().toList()
}

/**
 * [items] as rows to draw for [kind] (all, files, links, audio): pictures two to a row within their
 * month, everything else one to a row, in the order they came. A sticker is not something shared.
 */
fun sharedIn(items: List<Entry>, kind: String, month: (Entry) -> String = { it.at.orEmpty().take(7) }): List<List<Pair<Entry, Shared>>> {
    val all = items.flatMap { e ->
        val files = e.attachments.filter { a ->
            a.kind != "link" && a.sticker == null && when (kind) { "links" -> false; "audio" -> a.kind == "audio"; else -> true }
        }.map { e to Shared(file = it) }
        files + if (kind == "all" || kind == "links") linksOf(e).map { e to Shared(link = it) } else emptyList()
    }
    return all.groupBy { month(it.first) }.values.flatMap { part ->
        val (pictures, rest) = part.partition { it.second.picture }
        pictures.chunked(2) + rest.map(::listOf)
    }
}

/**
 * What is pinned now: what Beetle listed ([listed]), with the open chat's own messages ([entries])
 * having the last word, so a pin or unpin shows before the list is read again. Newest pin first.
 */
fun pinsNow(listed: List<Entry>, entries: List<Entry>): List<Entry> {
    val here = entries.associateBy { it.id }
    return (listed.mapNotNull { e -> (here[e.id] ?: e).takeIf { it.pinned != null } } + entries.filter { e -> e.pinned != null && listed.none { it.id == e.id } })
        .sortedByDescending { it.pinned?.at.orEmpty() }
}
