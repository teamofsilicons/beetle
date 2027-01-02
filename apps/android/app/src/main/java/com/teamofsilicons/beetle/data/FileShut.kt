package com.teamofsilicons.beetle.data

import androidx.compose.runtime.mutableStateMapOf
import com.teamofsilicons.beetle.Beetle
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.Interceptor
import okhttp3.Request

/**
 * The files Beetle would not give, and why, by the address they were asked for at: a bubble then says so in place of
 * a picture that never comes. Pressed, or seen again a while later, it is asked for once more.
 */
object FileShut {
    private const val REST = 30_000L
    private class Said(val why: FileRefusal, val at: Long)
    private val said = mutableStateMapOf<String, Said>()
    /** How often it was asked for again: what shows the file begins anew with each. */
    private val again = mutableStateMapOf<String, Int>()

    /** The same file, whether it is shown or saved. */
    private fun key(url: String) = url.removeSuffix("&download=1")

    fun why(url: String): FileRefusal? = said[key(url)]?.why
    fun tries(url: String): Int = again[key(url)] ?: 0

    private fun heard(url: String, why: FileRefusal?) {
        val k = key(url)
        if (why == null && !known(k)) return
        Beetle.always.launch(Dispatchers.Main) { if (why != null) said[k] = Said(why, System.currentTimeMillis()) else said.remove(k) }
    }
    private fun known(k: String) = said.containsKey(k)

    /** Every picture and file Beetle is asked for passes here (net/Api.kt), and what it answers is heard. */
    val ear = Interceptor { chain ->
        chain.proceed(chain.request()).also { r ->
            val url = r.request.url
            if (url.encodedPath == "/api/media") {
                if (r.isSuccessful) heard(url.toString(), null)
                else runCatching { FileRefusal.of(r.peekBody(20_000).string()) }.getOrNull()?.let { heard(url.toString(), it) }
            }
        }
    }

    /** Asks why, for what Android played itself and only said it could not. False when Beetle has nothing against it. */
    suspend fun ask(url: String): Boolean {
        val why = withContext(Dispatchers.IO) {
            runCatching {
                Beetle.api.http.newCall(Request.Builder().url(url).header("Range", "bytes=0-0").build()).execute().use { if (it.isSuccessful) null else FileRefusal.of(it.peekBody(20_000).string()) }
            }.getOrNull()
        } ?: return false
        said[key(url)] = Said(why, System.currentTimeMillis())
        return true
    }

    /** Asked for once more. False for a file nothing was wrong with. */
    fun again(url: String): Boolean {
        val k = key(url)
        val s = said[k] ?: return false
        if (!s.why.over) { said.remove(k); again[k] = (again[k] ?: 0) + 1 }
        return true
    }

    /** It is on screen again: what was refused a while ago may open now. */
    fun seen(url: String) {
        val s = said[key(url)] ?: return
        if (!s.why.over && System.currentTimeMillis() - s.at > REST) again(url)
    }
}
