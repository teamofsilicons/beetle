package com.teamofsilicons.beetle

import android.app.Application
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.view.View
import android.view.WindowManager
import android.view.inspector.WindowInspector
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onLast
import androidx.test.core.app.ActivityScenario
import coil3.SingletonImageLoader
import com.teamofsilicons.beetle.accounts.Fresh
import com.teamofsilicons.beetle.data.Accounts
import com.teamofsilicons.beetle.data.SignIn
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Rule
import org.robolectric.RuntimeEnvironment
import java.io.File

/**
 * The app's real window against a Beetle that runs beside the test (`BEETLE_PORT=4940 npm run dev:orgs`), on the JVM. Only with
 * BEETLE_STAND_IN=http://127.0.0.1:4940; with BEETLE_PICTURES=<folder> each step leaves a picture there.
 */
abstract class RealApp {
    @get:Rule val compose = createEmptyComposeRule()
    private val at: String? = System.getenv("BEETLE_STAND_IN")
    private val http = OkHttpClient()
    protected lateinit var window: ActivityScenario<MainActivity>

    @Before fun there() = assumeTrue("no stand-in", at != null)

    protected fun ask(method: String, path: String, body: String? = null, sid: String? = null): JsonObject {
        val r = Request.Builder().url(at + path).method(method, body?.toRequestBody("application/json".toMediaType()))
        if (sid != null) r.header("Cookie", "beetle_sid=$sid")
        return http.newCall(r.build()).execute().use { Json.parseToJsonElement(it.body!!.string().ifBlank { "{}" }).jsonObject }
    }

    /** A sign-in for each of [ids], as Silicon Accounts would give it. */
    protected fun signIns(vararg ids: String): List<SignIn> =
        ask("POST", "/api/dev/accounts", """{"accounts":[${ids.joinToString(",") { "\"$it\"" }}]}""")["accounts"]!!.jsonArray
            .map { it.jsonObject }.map { SignIn(at!!, it["sid"]!!.jsonPrimitive.content, it["id"]!!.jsonPrimitive.content) }

    /** Beetle opens on this phone, with these people signed in, the first one on screen. */
    protected fun open(vararg ids: String): Accounts {
        val app = RuntimeEnvironment.getApplication()
        val accounts = Fresh.start(app)
        SingletonImageLoader.setUnsafe((BeetleApp().newImageLoader(app)))
        if (ids.isNotEmpty()) signIns(*ids).map { accounts.add(it) }.first().let { accounts.use(it) }
        Beetle.setForeground(true)
        accounts.each { it.notifier.channels() }
        accounts.read()
        window = ActivityScenario.launch(Intent(app, MainActivity::class.java))
        return accounts
    }

    /** Waits until [what] is on screen, and gives it. */
    protected fun see(what: SemanticsMatcher, secs: Long = 15, last: Boolean = false): SemanticsNodeInteraction {
        try { compose.waitUntil(secs * 1000) { compose.onAllNodes(what).fetchSemanticsNodes().isNotEmpty() } } catch (e: Throwable) { picture("missing"); throw AssertionError("never came: ${what.description}", e) }
        return compose.onAllNodes(what).let { if (last) it.onLast() else it.onFirst() }
    }
    protected fun see(words: String, last: Boolean = false) = see(hasText(words, substring = true).or(hasContentDescription(words, substring = true)), last = last)
    protected fun gone(words: String) = until { compose.onAllNodes(hasText(words, substring = true)).fetchSemanticsNodes().isEmpty() }
    /** Waits for [so], with everything that came meanwhile done. */
    protected fun until(secs: Long = 15, so: () -> Boolean) = compose.waitUntil(secs * 1000) { compose.waitForIdle(); so() }
    /** Lets pictures come and moving things stand. */
    protected fun rest(ms: Long = 900) { val until = System.currentTimeMillis() + ms; until(ms / 1000 + 5) { System.currentTimeMillis() > until }; compose.waitForIdle() }

    /** All of the screen, with the sheets and menus over it. */
    protected fun picture(name: String) {
        val into = System.getenv("BEETLE_PICTURES") ?: return
        window.onActivity { a ->
            val page = a.window.decorView
            val all = Bitmap.createBitmap(page.width, page.height, Bitmap.Config.ARGB_8888)
            val c = Canvas(all)
            for (v in WindowInspector.getGlobalWindowViews()) {
                val p = v.layoutParams as? WindowManager.LayoutParams
                c.save()
                if (v !== page && p != null) { if (v.over(p)) c.translate(p.x.toFloat(), p.y.toFloat()) else c.drawColor(0x66000000) }
                v.draw(c)
                c.restore()
            }
            File(into).mkdirs()
            File(into, "$name.png").outputStream().use { all.compress(Bitmap.CompressFormat.PNG, 100, it) }
        }
    }
    private fun View.over(p: WindowManager.LayoutParams) = p.type in WindowManager.LayoutParams.FIRST_SUB_WINDOW..WindowManager.LayoutParams.LAST_SUB_WINDOW
}
