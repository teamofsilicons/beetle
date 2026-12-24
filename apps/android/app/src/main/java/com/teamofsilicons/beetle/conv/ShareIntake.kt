package com.teamofsilicons.beetle.conv

// Reading what another app shares with Beetle, with nothing of Android in it, so every case can be
// tried without a phone (test/…/conv/ShareIntakeTest.kt). conv/Sharing.kt turns an Intent into a
// [ShareAsk], and what is read here into files in Beetle's own storage.

/** What a share carries, in plain values: the action, its extras, the addresses on its clipboard, how it got here. */
data class ShareAsk(
    val action: String?,
    val type: String? = null,
    /** EXTRA_TEXT: words, a link, a message's text. */
    val text: String? = null,
    /** EXTRA_SUBJECT (a page's title, a mail's subject) and EXTRA_TITLE. */
    val subject: String? = null,
    val title: String? = null,
    /** EXTRA_STREAM: one address, or the list of a SEND_MULTIPLE. */
    val streams: List<String> = emptyList(),
    /** The clip data's addresses and words: some apps put what they share only there. */
    val clip: List<String> = emptyList(),
    val clipText: List<String> = emptyList(),
    /** The share sheet's own row of chats names one: the shortcut's id. */
    val shortcut: String? = null,
    /** The window was brought back from recents with the intent that first opened it: that share was dealt with then. */
    val fromHistory: Boolean = false,
)

/** What a share comes to: words for the composer, files to bring in, and the chat it names (if it names one). */
data class ShareRead(val text: String?, val files: List<String>, val key: String?)

object ShareIntake {
    const val SEND = "android.intent.action.SEND"
    const val SEND_MULTIPLE = "android.intent.action.SEND_MULTIPLE"

    fun isShare(action: String?): Boolean = action == SEND || action == SEND_MULTIPLE

    /**
     * Null when there is nothing to take: not a share, one already dealt with, or an empty one.
     * Every file comes along, however many and of whatever kind; the same file named twice (as a
     * stream and on the clipboard) comes once. Words and files together both come.
     */
    fun read(ask: ShareAsk): ShareRead? {
        if (!isShare(ask.action) || ask.fromHistory) return null
        // A share of words (a link, a note) may carry a small picture on its clipboard only for the share
        // sheet to draw beside them (Chrome: the page's icon). That picture is not being sent.
        val wordsOnly = ask.streams.isEmpty() && !ask.text.isNullOrBlank() && ask.type?.startsWith("text/", ignoreCase = true) == true
        val files = (ask.streams + if (wordsOnly) emptyList() else ask.clip).map { it.trim() }.filter { readable(it) }.distinct()
        val words = (ask.text?.takeIf { it.isNotBlank() } ?: ask.clipText.filter { it.isNotBlank() }.distinct().joinToString("\n")).trim()
            // An address of a file, shared as words beside the file itself, says nothing.
            .takeIf { it.isNotEmpty() && it !in files }
        // A title on its own line above the words it names (a page's above its link, a note's above the note): only where no file comes, since with one it names the file.
        val head = listOfNotNull(ask.subject, ask.title).map { it.trim() }.firstOrNull { it.isNotEmpty() }
            ?.takeIf { files.isEmpty() && (words == null || !words.contains(it, ignoreCase = true)) }
        val text = listOfNotNull(head, words).joinToString("\n").take(MAX_TEXT).ifEmpty { null }
        if (text == null && files.isEmpty()) return null
        return ShareRead(text, files, Shortcuts.keyOf(ask.shortcut))
    }

    /** A sender can grant a content URI or share a resource. Never open a raw path as Beetle. */
    private fun readable(uri: String): Boolean = uri.startsWith("content://") || uri.startsWith("android.resource://")

    /** A message takes 40,000 characters; what is shared is cut to fit, with room for a word of the carbon's own. */
    const val MAX_TEXT = 39_000

    /** How many files one message carries (server/media.js); more are sent as several messages. */
    const val PER_MESSAGE = 100

    /** What was shared, in a few words: "Photo", "3 photos", "2 files", "Photo and 2 files". */
    fun summary(kinds: List<String>): String {
        if (kinds.isEmpty()) return ""
        // Alone: "Photo". With others: "a photo", as in "2 photos and a video".
        fun say(n: Int, one: String, many: String) = if (n == 1) "a $one" else "$n $many"
        val photos = kinds.count { it == "image" || it == "gif" }
        val videos = kinds.count { it == "video" }
        val rest = kinds.size - photos - videos
        val parts = listOfNotNull(
            photos.takeIf { it > 0 }?.let { say(it, "photo", "photos") },
            videos.takeIf { it > 0 }?.let { say(it, "video", "videos") },
            rest.takeIf { it > 0 }?.let { say(it, "file", "files") },
        )
        val all = when (parts.size) {
            1 -> parts[0].removePrefix("a ")
            2 -> parts[0] + " and " + parts[1]
            else -> parts[0] + ", " + parts[1] + " and " + parts[2]
        }
        return all.replaceFirstChar { it.uppercase() }
    }
}
