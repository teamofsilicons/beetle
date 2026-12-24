package com.teamofsilicons.beetle.data

import android.content.Context
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.provider.OpenableColumns
import android.webkit.MimeTypeMap
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext
import java.io.File
import java.util.UUID
import kotlin.coroutines.coroutineContext

/** A file could not be brought into Beetle; [message] is what to tell the carbon. */
class LocalError(message: String) : Exception(message)

/**
 * The files the carbon is sending, in Beetle's own storage from the moment they are picked, shared
 * or recorded until Beetle's server has them. A message never depends on the app the file came from:
 * that app's leave to read it ends when it likes (with its window, or after a restart), and a file
 * read late from it fails. Each file has a folder of its own, so two of the same name never meet.
 */
object Locals {
    private const val DIR = "sending"

    fun dir(context: Context): File = File(context.filesDir, DIR).apply { mkdirs() }

    /** A new place for a file named [name]. */
    fun place(context: Context, name: String): File =
        File(File(dir(context), UUID.randomUUID().toString().take(12)).apply { mkdirs() }, safeName(name))

    /** Whether [path] is one of these files (and not, say, another app's address kept by an older version). */
    fun owns(context: Context, path: String?): Boolean = path != null && path.startsWith(dir(context).path + File.separator)

    /** What a file is called, what kind it is and how big, as far as the app it comes from says. */
    data class About(val name: String, val mime: String, val size: Long)

    /** Asks the file's own app about it. Never throws: an app that says nothing leaves a plain name and an unknown size. */
    fun about(context: Context, uri: Uri, hint: String? = null): About {
        val cr = context.contentResolver
        var name: String? = null
        var size = -1L
        runCatching {
            cr.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { c ->
                if (c.moveToFirst()) {
                    c.getColumnIndex(OpenableColumns.DISPLAY_NAME).takeIf { it >= 0 && !c.isNull(it) }?.let { name = c.getString(it) }
                    c.getColumnIndex(OpenableColumns.SIZE).takeIf { it >= 0 && !c.isNull(it) }?.let { size = c.getLong(it) }
                }
            }
        }
        if (uri.scheme == "file") uri.path?.let { p -> File(p).let { f -> name = name ?: f.name; if (size < 0 && f.isFile) size = f.length() } }
        val said = runCatching { cr.getType(uri) }.getOrNull()
        val named = name?.takeIf { it.isNotBlank() } ?: uri.lastPathSegment?.substringAfterLast('/')?.takeIf { '.' in it }
        val mime = mimeOf(said ?: hint, named)
        return About(nameFor(named, mime), mime, size)
    }

    /**
     * Copies [uri] into Beetle's storage, now, and answers the copy. [onCopied] hears the bytes as
     * they come. A file bigger than [max] is refused as soon as that is known.
     */
    suspend fun copyIn(context: Context, uri: Uri, about: About, max: Long, onCopied: ((Long) -> Unit)? = null): File = withContext(Dispatchers.IO) {
        if (about.size > max) throw LocalError(tooBig(about.name, max))
        val to = place(context, about.name)
        try {
            val input = try { context.contentResolver.openInputStream(uri) } catch (e: Exception) { null }
                ?: throw LocalError("${about.name} couldn’t be read. Share it again.")
            input.use { src ->
                to.outputStream().use { out ->
                    val buf = ByteArray(64 * 1024)
                    var all = 0L
                    while (true) {
                        coroutineContext.ensureActive()
                        val n = src.read(buf)
                        if (n < 0) break
                        out.write(buf, 0, n)
                        all += n
                        if (all > max) throw LocalError(tooBig(about.name, max))
                        onCopied?.invoke(all)
                    }
                    out.fd.sync()
                }
            }
            to
        } catch (e: Throwable) {
            forget(to)
            // Another app's file can fail in many ways (its leave withdrawn, the file gone, its own fault): all read the same to the carbon.
            throw if (e is LocalError || e is kotlinx.coroutines.CancellationException) e else LocalError("${about.name} couldn’t be read. Share it again.")
        }
    }

    /** A file Beetle made itself (a voice note, a photo it took), moved in beside the others. */
    fun moveIn(context: Context, file: File, name: String): File {
        val to = place(context, name)
        if (!file.renameTo(to)) { file.copyTo(to, overwrite = true); file.delete() }
        return to
    }

    /** The attachment a local file is, before Beetle has it: enough to draw its bubble. */
    fun attachment(file: File, about: About): Attachment {
        val kind = kindOf(about.mime)
        val (w, h, ms) = if (kind == "image" || kind == "gif") imageSize(file) else if (kind == "video") videoSize(file) else Triple(null, null, 0L)
        return Attachment(kind = kind, name = about.name, mime = about.mime, size = file.length(), local = file.path, width = w, height = h, duration = ms)
    }

    private fun imageSize(file: File): Triple<Int?, Int?, Long> = runCatching {
        val o = android.graphics.BitmapFactory.Options().apply { inJustDecodeBounds = true }
        android.graphics.BitmapFactory.decodeFile(file.path, o)
        if (o.outWidth <= 0 || o.outHeight <= 0) return@runCatching Triple(null, null, 0L)
        // A photo taken on its side says so in its own notes: what is drawn is turned.
        val turned = runCatching { android.media.ExifInterface(file.path).getAttributeInt(android.media.ExifInterface.TAG_ORIENTATION, 1) in 5..8 }.getOrDefault(false)
        if (turned) Triple(o.outHeight, o.outWidth, 0L) else Triple(o.outWidth, o.outHeight, 0L)
    }.getOrDefault(Triple(null, null, 0L))

    private fun videoSize(file: File): Triple<Int?, Int?, Long> {
        val m = MediaMetadataRetriever()
        return try {
            m.setDataSource(file.path)
            fun n(key: Int) = m.extractMetadata(key)?.toLongOrNull()
            val w = n(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)?.toInt()
            val h = n(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)?.toInt()
            val turned = (n(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION) ?: 0) % 180 != 0L
            Triple(if (turned) h else w, if (turned) w else h, n(MediaMetadataRetriever.METADATA_KEY_DURATION) ?: 0L)
        } catch (_: Exception) { Triple(null, null, 0L) } finally { runCatching { m.release() } }
    }

    /** The file and its folder, gone. Only ever one of Beetle's own. */
    fun forget(file: File) {
        runCatching { file.delete() }
        runCatching { file.parentFile?.takeIf { it.parentFile?.name == DIR }?.delete() }
    }

    fun forget(context: Context, path: String?) { if (owns(context, path)) forget(File(path!!)) }

    /** Clears out what nothing refers to any more ([kept]: the paths still in a draft or on their way) and is older than [olderThanMs]. */
    fun sweep(context: Context, kept: Set<String>, olderThanMs: Long = 6 * 3600_000L, now: Long = System.currentTimeMillis()) {
        dir(context).listFiles()?.forEach { folder ->
            val files = folder.listFiles().orEmpty()
            if (files.any { it.path in kept }) return@forEach
            if (now - folder.lastModified() < olderThanMs) return@forEach
            files.forEach { it.delete() }
            folder.delete()
        }
    }

    // ---------- the parts that need no phone ----------

    fun tooBig(name: String, max: Long): String = "$name is too big to send (${max / 1_000_000} MB at most)."

    /** A name safe to keep a file under: no folders, no control characters, not hidden, not endless. */
    fun safeName(name: String): String {
        val flat = name.substringAfterLast('/').substringAfterLast('\\').filter { it >= ' ' && it != '\u007f' && it !in "<>:\"|?*" }.trim().trimStart('.')
        if (flat.isEmpty()) return "file"
        if (flat.length <= 120) return flat
        val ext = flat.substringAfterLast('.', "").takeIf { it.length in 1..10 }
        return if (ext != null) flat.take(119 - ext.length) + "." + ext else flat.take(120)
    }

    /** The kind a file really is: what its app says, unless that says nothing ("any type", "some bytes"), then what its name says. */
    fun mimeOf(said: String?, name: String?): String {
        val clean = said?.trim()?.lowercase()?.substringBefore(';')?.takeIf { it.isNotEmpty() && '/' in it && '*' !in it && it != "application/octet-stream" }
        if (clean != null) return clean
        val ext = name?.substringAfterLast('.', "")?.lowercase().orEmpty()
        return byEnding[ext] ?: runCatching { MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext) }.getOrNull() ?: "application/octet-stream"
    }

    /** A name with an ending, when the app gave none (a photo shared as "image", a clip with no name). */
    fun nameFor(name: String?, mime: String): String {
        val n = name?.trim()?.takeIf { it.isNotEmpty() }
        if (n != null && '.' in n.trimStart('.')) return n
        val ext = endings[mime] ?: runCatching { MimeTypeMap.getSingleton().getExtensionFromMimeType(mime) }.getOrNull()
        val base = n ?: when (kindOf(mime)) { "image", "gif" -> "photo"; "video" -> "video"; "audio" -> "audio"; else -> "file" }
        return if (ext != null) "$base.$ext" else base
    }

    fun kindOf(mime: String): String = when {
        mime == "image/gif" -> "gif"
        mime.startsWith("image/") -> "image"
        mime.startsWith("video/") -> "video"
        mime.startsWith("audio/") -> "audio"
        else -> "file"
    }

    private val endings = mapOf(
        "image/jpeg" to "jpg", "image/png" to "png", "image/gif" to "gif", "image/webp" to "webp", "image/heic" to "heic", "image/heif" to "heif",
        "video/mp4" to "mp4", "video/quicktime" to "mov", "video/webm" to "webm", "video/3gpp" to "3gp",
        "audio/mpeg" to "mp3", "audio/mp4" to "m4a", "audio/ogg" to "ogg", "audio/wav" to "wav", "audio/x-wav" to "wav",
        "application/pdf" to "pdf", "application/zip" to "zip", "text/plain" to "txt", "text/x-vcard" to "vcf", "text/vcard" to "vcf", "text/csv" to "csv",
        "text/comma-separated-values" to "csv", "text/html" to "html", "text/calendar" to "ics", "application/json" to "json", "message/rfc822" to "eml",
    )
    private val byEnding = endings.entries.associate { (m, e) -> e to m } + mapOf("jpeg" to "image/jpeg", "md" to "text/markdown", "csv" to "text/csv", "vcf" to "text/x-vcard", "wav" to "audio/wav")
}
