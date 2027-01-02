package com.teamofsilicons.beetle.notify

import com.teamofsilicons.beetle.data.BeetleJson
import com.teamofsilicons.beetle.data.Entry
import com.teamofsilicons.beetle.data.RailItem
import kotlinx.serialization.Serializable
import java.security.SecureRandom
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec
import com.teamofsilicons.beetle.org.OrgNews
import kotlinx.serialization.DeserializationStrategy

/**
 * The words of a message as a push carries them, locked with a key only this phone and Beetle have
 * (server/sealed.js): Google, whom the push goes through, can't read them. So the notification says
 * who wrote and what, also when Android gives Beetle no network in that moment.
 */
@Serializable
data class Sealed(
    /** The chat's name and face. */
    val chat: RailItem? = null,
    val entries: List<Entry> = emptyList(),
    /** All that came from the push's moment on is here. */
    val whole: Boolean = false,
) {
    companion object {
        /** A new key: 32 bytes, said to Beetle as this phone registers. */
        fun key(): String = ByteArray(32).also(SecureRandom()::nextBytes).let { Base64.getUrlEncoder().withoutPadding().encodeToString(it) }

        /** What [words] say, or null: none came, or they were sealed with another key or for another push. */
        fun open(words: String?, key: String?, owner: String, chat: String, at: String?): Sealed? = read(serializer(), words, key, owner, chat, at)

        /** The same for what is told of an organization: [what] happened stands where a message has its chat. */
        fun news(words: String?, key: String?, owner: String, what: String, at: String?): OrgNews? = read(OrgNews.serializer(), words, key, owner, "org:$what", at)

        private fun <T> read(of: DeserializationStrategy<T>, words: String?, key: String?, owner: String, chat: String, at: String?): T? {
            if (words.isNullOrBlank() || key.isNullOrBlank()) return null
            return runCatching {
                val all = Base64.getDecoder().decode(words)
                val cipher = Cipher.getInstance("AES/GCM/NoPadding")
                cipher.init(Cipher.DECRYPT_MODE, SecretKeySpec(Base64.getUrlDecoder().decode(key), "AES"), GCMParameterSpec(128, all, 0, IV))
                cipher.updateAAD("$owner\n$chat\n${at.orEmpty()}".toByteArray())
                BeetleJson.decodeFromString(of, String(cipher.doFinal(all, IV, all.size - IV)))
            }.getOrNull()
        }

        private const val IV = 12
    }
}
