package com.teamofsilicons.beetle.ui.chat

import com.teamofsilicons.beetle.data.Entry

// A chat is read a page at a time: the newest page when it opens, and the page before the oldest
// one held each time the reader nears the thread's top (GET …/chat?before=<older>). Nothing here
// draws or asks Beetle: it is the putting together, so it can be tried without a phone.

/** The newest reply can itself be many screens tall. Looking at row zero needn't mean at its end. */
internal fun atNewest(index: Int, offset: Int): Boolean = index == 0 && offset == 0

/** Keep a pending bubble's list key when its acknowledgement arrives. A repeated nonce must
 * never give two messages the same key. */
internal fun rowKey(e: Entry, used: MutableSet<String>): String {
    val nonce = e.nonce
    return if (e.mine && !nonce.isNullOrBlank() && used.add(nonce)) "o-$nonce" else e.id
}

/**
 * What stays above the newest page when it is read again: the earlier messages already held, so a
 * refresh does not throw away the pages the reader scrolled back through. They are the ones held
 * before the first message the new page also has, and no newer than the page's own first (one that
 * is, and is not in the page, was deleted). None when the page shares nothing with what is held:
 * too much has arrived since, and the thread starts again from this page.
 */
fun keptAbove(held: List<Entry>, page: List<Entry>): List<Entry> {
    if (held.isEmpty() || page.isEmpty()) return emptyList()
    val ids = page.mapTo(HashSet()) { it.id }
    val meet = held.indexOfFirst { it.id in ids }
    if (meet <= 0) return emptyList()
    val from = page.first().at.orEmpty()
    return held.subList(0, meet).filter { from.isEmpty() || it.at.orEmpty() <= from }
}

/** An earlier page's messages that are not held yet, oldest first: what goes in above the thread. */
fun olderOnly(held: List<Entry>, page: List<Entry>): List<Entry> {
    val ids = held.mapTo(HashSet()) { it.id }
    return page.filter { ids.add(it.id) }
}

/**
 * Where to ask for the page before, after one was read with [asked]: the page's own [next], or
 * nowhere (null: the chat's start) when Beetle says so, or hands the same place back with nothing new.
 */
fun nextOlder(asked: String, next: String?, added: Int): String? = next?.takeIf { it.isNotEmpty() && !(it == asked && added == 0) }

/** How long to wait before asking for an earlier page again after [tries] failures in a row. */
fun olderWait(tries: Int): Long = if (tries <= 0) 0 else minOf(20_000L, 1_500L shl minOf(tries - 1, 4))
