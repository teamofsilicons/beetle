package com.teamofsilicons.beetle.update

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.content.FileProvider
import androidx.core.content.pm.PackageInfoCompat
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.data.long
import com.teamofsilicons.beetle.data.str
import com.teamofsilicons.beetle.net.ApiError
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonObject
import java.io.File
import java.security.MessageDigest

/** A newer Beetle for this phone: what `/android/version.json` says of it. */
data class Release(val name: String, val code: Long, val path: String = "/android/Beetle.apk", val sha256: String? = null)

/**
 * The newer build Beetle offers, or null: this one is as new ([AppVersion]). Android itself refuses a lower build, whatever its
 * version says, so that is never offered either. Only a file of this Beetle's own is ever fetched.
 */
internal fun releaseOf(said: JsonObject, installed: Int, version: String? = null): Release? {
    val code = said.long("versionCode") ?: 0
    if (code <= installed) return null
    val name = said.str("versionName")?.takeIf { it.isNotBlank() && it.length <= 32 } ?: return null
    if (!AppVersion(version, installed.toLong()).olderThan(AppVersion(name, code))) return null
    val path = said.str("url")?.takeIf { Regex("^/android/[\\w.-]+\\.apk(\\?[\\w=.&-]*)?$").matches(it) } ?: "/android/Beetle.apk"
    return Release(name, code, path, said.str("sha256")?.lowercase()?.takeIf { Regex("^[0-9a-f]{64}$").matches(it) })
}

/**
 * From the banner's one button to Android's own "Update this app?": the file comes with its progress
 * on the button, is checked to be a newer Beetle, and is handed to Android's installer. The first
 * time Android also asks whether Beetle may install apps; it does that itself, and goes on after.
 */
object Updater {
    sealed interface Now {
        data object Idle : Now
        /** How much has come, 0 to 1; null while that is not known. */
        data class Getting(val part: Float?) : Now
        data class Failed(val why: String) : Now
    }

    var now by mutableStateOf<Now>(Now.Idle)
        private set

    /** What the button says. */
    fun word(now: Now): String = when (now) {
        is Now.Getting -> now.part?.let { "${(it * 100).toInt()}%" } ?: "Getting it"
        is Now.Failed -> "Try again"
        Now.Idle -> "Update"
    }
    private var job: Job? = null

    private fun folder(context: Context) = File(context.cacheDir, "updates")
    private fun file(context: Context, r: Release) = File(folder(context), "Beetle-${r.code}.apk")

    /** Nothing newer is waiting: a file that was installed (or never was) goes. */
    fun tidy(context: Context) { if (job?.isActive != true) runCatching { folder(context).deleteRecursively() } }

    fun start(activity: Context, r: Release) {
        if (job?.isActive == true) return
        val app = activity.applicationContext
        val to = file(app, r)
        now = Now.Getting(null)
        job = Beetle.scope.launch {
            now = try {
                // Got before, and Android's question was closed: it asks again at once.
                if (!withContext(Dispatchers.IO) { good(app, to, r) }) {
                    withContext(Dispatchers.IO) { folder(app).deleteRecursively() }
                    val part = File(to.path + ".part")
                    Beetle.api.fetch(r.path, part) { got, of -> if (of != null && of > 0) now = Now.Getting((got.toFloat() / of).coerceIn(0f, 1f)) }
                    withContext(Dispatchers.IO) {
                        if (!good(app, part, r) || !part.renameTo(to)) { part.delete(); throw ApiError(0, "bad_update", "That file isn’t a newer Beetle.", "Try again in a moment.") }
                    }
                }
                install(activity, to)
                Now.Idle
            } catch (e: ApiError) {
                Now.Failed(e.saying)
            }
        }
    }

    /** Whether [f] is this very app, newer than it is here, and the file Beetle said it is. Android checks who signed it. */
    private fun good(app: Context, f: File, r: Release): Boolean {
        if (!f.isFile) return false
        if (r.sha256 != null) {
            val sum = MessageDigest.getInstance("SHA-256")
            f.inputStream().use { i -> val b = ByteArray(64 * 1024); while (true) { val n = i.read(b); if (n < 0) break; sum.update(b, 0, n) } }
            if (sum.digest().joinToString("") { "%02x".format(it) } != r.sha256) return false
        }
        val info = app.packageManager.getPackageArchiveInfo(f.path, 0) ?: return false
        val here = try { app.packageManager.getPackageInfo(app.packageName, 0) } catch (_: PackageManager.NameNotFoundException) { return false }
        return info.packageName == app.packageName && PackageInfoCompat.getLongVersionCode(info) > PackageInfoCompat.getLongVersionCode(here)
    }

    private fun install(activity: Context, f: File) {
        val uri = FileProvider.getUriForFile(activity, "${activity.packageName}.files", f)
        val ask = Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        if (runCatching { activity.startActivity(ask) }.isFailure) throw ApiError(0, "no_installer", "This phone doesn’t let Beetle install the update.", "Get it from ${Beetle.api.base.substringAfter("://")}/get.")
    }
}
