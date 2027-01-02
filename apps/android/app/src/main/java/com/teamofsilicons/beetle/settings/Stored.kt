package com.teamofsilicons.beetle.settings

import android.content.Context
import coil3.SingletonImageLoader
import com.teamofsilicons.beetle.Beetle
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File

/**
 * What Beetle keeps on the phone, by what it is to a person. All of it can be read again. What can't (drafts, what
 * waits to be sent, a photo just taken) is not here, so nothing of it is ever cleared.
 */
enum class Stored(val label: String, val about: String) {
    Chats("Chats", "So they open at once, also offline") {
        override fun places(context: Context) = Beetle.kept.chats()
        override suspend fun clear(context: Context) = Beetle.kept.clearChats().join()
    },
    Media("Photos and pictures", "What you looked at, and previews of links and files") {
        override fun places(context: Context) = listOf("previews", "widget-images", "image_cache").map { File(context.cacheDir, it) } +
            listOfNotNull(SingletonImageLoader.get(context).diskCache?.directory?.toFile())
        override suspend fun clear(context: Context) {
            SingletonImageLoader.get(context).run { diskCache?.clear(); memoryCache?.clear() }
            empty(listOf("previews", "widget-images").map { File(context.cacheDir, it) })
        }
    },
    Files("Opened files", "Files you opened, and updates of Beetle") {
        override fun places(context: Context) = listOf("downloads", "shared", "updates").map { File(context.cacheDir, it) }
        override suspend fun clear(context: Context) = empty(places(context))
    };

    protected abstract fun places(context: Context): List<File>
    abstract suspend fun clear(context: Context)

    suspend fun size(context: Context): Long = withContext(Dispatchers.IO) { measure(places(context)) }

    companion object {
        /** The bytes in [places], each counted once however often it is named. */
        fun measure(places: List<File>): Long = places.map { it.absoluteFile.normalize() }.distinct().sumOf { dir -> dir.walkBottomUp().filter { it.isFile }.sumOf { it.length() } }

        /** What is in [places] goes; the folders stay, for what writes in them next. */
        suspend fun empty(places: List<File>) { withContext(Dispatchers.IO) { places.forEach { dir -> dir.listFiles()?.forEach { it.deleteRecursively() } } } }
    }
}
