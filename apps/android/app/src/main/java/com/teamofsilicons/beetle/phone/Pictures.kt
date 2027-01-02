package com.teamofsilicons.beetle.phone

import android.app.Application
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.ImageDecoder
import android.net.Uri
import android.os.Build
import android.provider.DocumentsContract
import android.util.Base64
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.data.BeetleJson
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import java.io.ByteArrayOutputStream
import java.time.Instant

/**
 * The photos silicons may see: only those the carbon picked for them, or one album (a folder) they
 * chose. Both go through Android's own pickers, which hand Beetle just those: it never asks for the
 * library.
 */
class Pictures(private val app: Application, private val kept: android.content.SharedPreferences) {
    class Picture(val id: String, val uri: Uri, val at: Instant?)

    @Serializable
    data class Chosen(val uri: String = "", val at: Long = 0)

    var picked: List<Chosen>
        get() = kept.getString("photos", null)?.let { runCatching { BeetleJson.decodeFromString(ListSerializer(Chosen.serializer()), it) }.getOrNull() }.orEmpty()
        private set(v) = kept.edit().putString("photos", BeetleJson.encodeToString(ListSerializer(Chosen.serializer()), v)).apply()

    var album: String?
        get() = kept.getString("album", null)
        private set(v) = kept.edit().putString("album", v).apply()

    val chosen: Boolean get() = album != null || picked.isNotEmpty()

    /** "Trip to Goa", "24 photos", or null when nothing is chosen yet. */
    fun words(): String? = album?.let { a -> runCatching { DocumentsContract.getTreeDocumentId(Uri.parse(a)).substringAfterLast(':').substringAfterLast('/').ifBlank { "All folders" } }.getOrNull() ?: "One album" }
        ?: picked.size.takeIf { it > 0 }?.let { if (it == 1) "1 photo" else "$it photos" }

    private fun keepLeave(uri: Uri) = runCatching { app.contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION) }.isSuccess
    /** Android gives its leave to the whole app: where another account here was given the same one, it stays. */
    private fun giveBack(uri: Uri) {
        val theirs = Beetle.accounts.all.value.map { it.shared("beetle-phone") }.filter { it !== kept }
        if (theirs.any { uri.toString() in it.getString("photos", null).orEmpty() || it.getString("album", null) == uri.toString() }) return
        runCatching { app.contentResolver.releasePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION) }
    }

    /** These photos, in place of what was chosen before. */
    fun choose(uris: List<Uri>) {
        val ok = uris.filter(::keepLeave)
        if (ok.isEmpty()) return
        forget(but = ok.map { it.toString() }.toSet())
        picked = ok.map { Chosen(it.toString(), taken(it) ?: System.currentTimeMillis()) }
        album = null
    }

    /** This folder, and what comes into it later. */
    fun chooseAlbum(tree: Uri) {
        if (!keepLeave(tree)) return
        forget(but = setOf(tree.toString()))
        album = tree.toString()
        picked = emptyList()
    }

    /** Nothing at all: the leave Android gave goes back too. */
    fun forget(but: Set<String> = emptySet()) {
        (picked.map { it.uri } + listOfNotNull(album)).filter { it !in but }.forEach { giveBack(Uri.parse(it)) }
        kept.edit().remove("photos").remove("album").apply()
    }

    private fun taken(uri: Uri): Long? = runCatching {
        app.contentResolver.query(uri, arrayOf(android.provider.MediaStore.MediaColumns.DATE_TAKEN), null, null, null)?.use { c -> if (c.moveToFirst() && !c.isNull(0)) c.getLong(0).takeIf { it > 0 } else null }
    }.getOrNull()

    /** What may be seen, newest first. */
    suspend fun seen(): List<Picture> = withContext(Dispatchers.IO) {
        val a = album
        val all = when {
            a != null -> inside(Uri.parse(a))
            picked.isNotEmpty() -> picked.map { Picture(idOf(it.uri), Uri.parse(it.uri), Instant.ofEpochMilli(it.at)) }
            else -> throw PartProblem("They have not chosen any photos or an album for you yet. It is in Beetle under Devices, this phone, Photos. You can ask for one with pick.", "refused")
        }
        all.sortedByDescending { it.at ?: Instant.EPOCH }
    }

    private fun inside(tree: Uri): List<Picture> {
        val folder = DocumentsContract.buildChildDocumentsUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree))
        val columns = arrayOf(DocumentsContract.Document.COLUMN_DOCUMENT_ID, DocumentsContract.Document.COLUMN_MIME_TYPE, DocumentsContract.Document.COLUMN_LAST_MODIFIED)
        return runCatching {
            app.contentResolver.query(folder, columns, null, null, null)?.use { c ->
                buildList {
                    while (c.moveToNext()) if (c.getString(1).orEmpty().startsWith("image/")) {
                        val uri = DocumentsContract.buildDocumentUriUsingTree(tree, c.getString(0))
                        add(Picture(idOf(uri.toString()), uri, if (c.isNull(2)) null else Instant.ofEpochMilli(c.getLong(2))))
                    }
                }
            }
        }.getOrNull() ?: throw PartProblem("The album they chose is not there any more.", "refused")
    }

    /** As JPEG, [side] across at most, the way a silicon is given a picture. */
    suspend fun small(uri: Uri, side: Int): String? = withContext(Dispatchers.IO) {
        val bitmap = runCatching {
            if (Build.VERSION.SDK_INT >= 28) ImageDecoder.decodeBitmap(ImageDecoder.createSource(app.contentResolver, uri)) { d, info, _ ->
                d.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
                val (w, h) = fit(info.size.width, info.size.height, side)
                d.setTargetSize(w, h)
            } else app.contentResolver.openInputStream(uri)?.use { android.graphics.BitmapFactory.decodeStream(it) }?.let { b ->
                val (w, h) = fit(b.width, b.height, side)
                Bitmap.createScaledBitmap(b, w, h, true)
            }
        }.getOrNull() ?: return@withContext null
        val out = ByteArrayOutputStream()
        bitmap.compress(Bitmap.CompressFormat.JPEG, 82, out)
        "data:image/jpeg;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
    }

    companion object {
        /** A short name for a photo that says nothing of where it is kept. */
        fun idOf(uri: String): String = java.security.MessageDigest.getInstance("SHA-256").digest(uri.toByteArray()).take(8).joinToString("") { "%02x".format(it) }

        /** As large as [side] allows, never larger than it is. */
        fun fit(w: Int, h: Int, side: Int): Pair<Int, Int> {
            val k = minOf(1.0, side.toDouble() / maxOf(w, h, 1))
            return maxOf(1, Math.round(w * k).toInt()) to maxOf(1, Math.round(h * k).toInt())
        }
    }
}
