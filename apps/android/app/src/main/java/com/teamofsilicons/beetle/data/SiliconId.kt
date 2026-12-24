package com.teamofsilicons.beetle.data

import java.text.Normalizer

/** A new silicon's id, by the rules Silicon Accounts and Beetle's web have for it (web/create.js). */
object SiliconId {
    /** 3 to 30 characters, starting and ending with a letter or number. */
    private val VALID = Regex("^[a-z0-9][a-z0-9_-]{1,28}[a-z0-9]$")

    /** The one thing about an id people can't guess: it is public, and it is for good. */
    const val HINT = "Its address on Silicon. Can’t be changed later."
    const val INVALID = "Use 3 to 30 lowercase letters, numbers, - or _, starting and ending with a letter or number."

    fun valid(id: String): Boolean = VALID.matches(id)

    /** The id a name suggests. Cut to length before the end is tidied, so a long name never leaves a hyphen at the end. */
    fun slug(name: String): String = Normalizer.normalize(name.lowercase(), Normalizer.Form.NFKD)
        .replace(Regex("[^a-z0-9]+"), "-").replace(Regex("^-+"), "").take(30).replace(Regex("-+$"), "")

    /** What is typed into the id's box, as it is kept: lowercase, without "si:", anything else a hyphen. */
    fun clean(typed: String): String = typed.lowercase().replace(Regex("^si:"), "").replace(Regex("[^a-z0-9_-]"), "-").take(30)

    /** The photo a silicon can be given: these types, 2 MB at most (web/create.js). */
    val PHOTO_TYPES = listOf("image/png", "image/jpeg", "image/webp", "image/gif")
    const val PHOTO_MAX = 2_000_000
}
