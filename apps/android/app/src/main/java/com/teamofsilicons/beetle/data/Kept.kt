package com.teamofsilicons.beetle.data

import android.content.Context
import android.util.Log
import com.teamofsilicons.beetle.Beetle
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.serialization.KSerializer
import java.io.File
import java.security.MessageDigest

/**
 * What Beetle last said, kept on the phone so every screen opens at once with it and then quietly
 * reads the news: who is signed in, the list of chats, the Home, the silicons, and the newest page
 * of each chat that was opened. One small file each, in the app's own storage (never backed up, see
 * the manifest); all of it goes when the carbon signs out. Reading is quick enough for the moment a
 * screen opens; writing happens off the main thread, the newest write of a name winning.
 */
class Kept(context: Context, private val scope: CoroutineScope, folder: String = "kept") {
    private val dir = File(context.filesDir, folder)

    private fun file(name: String): File = File(dir, fileName(name))

    fun <T> read(name: String, how: KSerializer<T>): T? = try {
        file(name).takeIf { it.isFile }?.readText()?.let { BeetleJson.decodeFromString(how, it) }
    } catch (e: Exception) {
        Log.w("BeetleKept", "Could not read what was kept as $name", e)
        null
    }

    fun <T> write(name: String, how: KSerializer<T>, value: T?) {
        scope.launch(writing) {
            try {
                val f = file(name)
                if (value == null) { f.delete(); return@launch }
                dir.mkdirs()
                val tmp = File(dir, f.name + ".tmp")
                tmp.writeText(BeetleJson.encodeToString(how, value))
                if (!tmp.renameTo(f)) { f.delete(); tmp.renameTo(f) }
            } catch (e: Exception) {
                Log.w("BeetleKept", "Could not keep $name", e)
            }
        }
    }

    /** Signed out: nothing of that carbon stays on the phone. */
    fun clear() {
        // Not in the account's own work: that stops as it is signed out.
        Beetle.always.launch(writing) { runCatching { dir.listFiles()?.forEach { it.delete() } } }
    }

    /** What is kept of the chats alone: their list and their messages. Who is signed in and their Home are not in it. */
    fun chats(): List<File> = dir.listFiles()?.filter { f -> CHATS.any { f.name.startsWith(it) } }.orEmpty()
    fun clearChats() = scope.launch(writing) { runCatching { chats().forEach { it.delete() } } }

    companion object {
        /** One for all accounts: whoever signs in where another was signed out starts after all of theirs is gone. */
        private val writing = Dispatchers.IO.limitedParallelism(1)

        /** A file name for [name]: its readable start, and a hash so two names never share a file. */
        fun fileName(name: String): String {
            val plain = name.filter { it.isLetterOrDigit() || it == '-' || it == '_' }.take(40)
            val hash = MessageDigest.getInstance("SHA-256").digest(name.toByteArray()).take(8).joinToString("") { "%02x".format(it) }
            return "$plain-$hash.json"
        }

        private val CHATS = listOf("rail-", "chat", "custom")

        /** The newest page of a chat as kept: at most [MAX_ENTRIES] messages, none still on its way. */
        const val MAX_ENTRIES = 60
    }
}
