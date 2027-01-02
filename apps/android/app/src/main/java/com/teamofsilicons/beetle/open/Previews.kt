package com.teamofsilicons.beetle.open

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.os.ParcelFileDescriptor
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.accounts.own
import com.teamofsilicons.beetle.data.Attachment
import com.teamofsilicons.beetle.data.BeetleJson
import com.teamofsilicons.beetle.data.decode
import com.teamofsilicons.beetle.net.ApiError
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import java.io.File
import java.security.MessageDigest
import java.util.Collections
import java.util.concurrent.ConcurrentHashMap

/** The start of a file made of text (`GET /api/open/peek`): its first lines, or its first rows when it is a table. */
@Serializable
data class Peek(val kind: String = "text", val lines: List<String> = emptyList(), val rows: List<List<String>> = emptyList(), val cut: Boolean = false)

/**
 * The small preview on a file's card (docs/open-natively.md, "Round 6"): asked for only when the
 * card is drawn (a thread draws what is near the screen), kept by its whole address, and never
 * asked for twice once Beetle has said there is none.
 */
object Previews {
    /** A PDF's first page is drawn only for files up to this size: a card never fetches a large file. */
    const val PDF_MOST = 12L * 1024 * 1024

    private val none: MutableSet<String> by own { Collections.synchronizedSet(HashSet()) }
    private val peeks by own { ConcurrentHashMap<String, Peek>() }
    // One PDF at a time: each is fetched whole and drawn, and a thread may show several.
    private val oneAtATime = Dispatchers.IO.limitedParallelism(1)

    /** How [card]'s preview is made: `thumb`, `peek`, `pdf` (drawn here from the file itself), or null for the icon alone. */
    fun how(card: OpenCard): String? = when {
        !card.thumb.isNullOrBlank() -> "thumb"
        !card.peek.isNullOrBlank() -> "peek"
        card.file?.kind == "pdf" && !card.download.isNullOrBlank() && (card.size ?: card.file.size ?: -1) in 1..PDF_MOST -> "pdf"
        else -> null
    }

    fun attachmentPdf(a: Attachment, base: String): OpenCard? {
        val ref = OpenLinks.mediaRef(a.url, base) ?: return null
        if ((a.size ?: 0) !in 1..PDF_MOST) return null
        return OpenCard(icon = "file-pdf", file = CardFile(kind = "pdf", size = a.size), download = "/api/media?u=$ref")
    }

    /** The name a preview is kept under: the link, and what changes when the file does. */
    fun keyOf(vararg parts: Any?): String =
        MessageDigest.getInstance("SHA-256").digest(parts.joinToString("\n") { it?.toString().orEmpty() }.toByteArray()).take(16).joinToString("") { "%02x".format(it) }

    fun pdfKey(card: OpenCard): String = keyOf("pdf", card.web, card.download, card.size ?: card.file?.size)

    fun gone(address: String): Boolean = address in none
    fun noPreview(address: String) { none.add(address) }

    private fun dir(context: Context) = File(context.cacheDir, "previews").apply { mkdirs() }

    fun peekKnown(path: String): Peek? = peeks[path]

    suspend fun peek(context: Context, path: String): Peek? {
        peeks[path]?.let { return it }
        if (gone(path)) return null
        return withContext(Dispatchers.IO) {
            val kept = File(dir(context), keyOf("peek", path) + ".json")
            runCatching { BeetleJson.decodeFromString(Peek.serializer(), kept.readText()) }.getOrNull()?.let { peeks[path] = it; return@withContext it }
            try {
                val got = Beetle.api.get(path).decode<Peek>()
                peeks[path] = got
                runCatching { kept.writeText(BeetleJson.encodeToString(Peek.serializer(), got)) }
                got
            } catch (e: ApiError) {
                // "No preview" is an answer; Beetle out of reach is not, and is asked again another time.
                if (e.status in 400..499) noPreview(path)
                null
            }
        }
    }

    fun pdfKnown(context: Context, card: OpenCard): File? = File(File(context.cacheDir, "previews"), pdfKey(card) + ".png").takeIf { it.isFile }

    /** A PDF's first page as a small picture, kept on the phone; null (and the icon stays) on any failure. */
    suspend fun pdf(context: Context, card: OpenCard): File? {
        val key = pdfKey(card)
        if (gone(key)) return null
        val from = card.download ?: return null
        return withContext(oneAtATime) {
            val out = File(dir(context), "$key.png")
            if (out.isFile) return@withContext out
            val tmp = File(dir(context), "$key.pdf")
            try {
                Beetle.api.fetch(from, tmp) { got, _ -> if (got > PDF_MOST) throw IllegalStateException("too big") }
                draw(tmp, out)
                out
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                out.delete()
                // Not a PDF after all, locked, broken, refused: the icon stays, and it is not tried again. Beetle away is.
                if ((e as? ApiError)?.status != 0) noPreview(key)
                null
            } finally { tmp.delete() }
        }
    }

    private fun draw(pdf: File, out: File) {
        val fd = ParcelFileDescriptor.open(pdf, ParcelFileDescriptor.MODE_READ_ONLY)
        val renderer = PdfRenderer(fd)
        try {
            val page = renderer.openPage(0)
            try {
                val w = 256
                val h = (w.toLong() * page.height / page.width.coerceAtLeast(1)).toInt().coerceIn(96, 512)
                val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
                bmp.eraseColor(Color.WHITE)
                page.render(bmp, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
                val tmp = File(out.parentFile, out.name + ".tmp")
                tmp.outputStream().use { bmp.compress(Bitmap.CompressFormat.PNG, 100, it) }
                bmp.recycle()
                if (!tmp.renameTo(out)) { out.delete(); tmp.renameTo(out) }
            } finally { page.close() }
        } finally { renderer.close() }      // closes fd too
    }
}
