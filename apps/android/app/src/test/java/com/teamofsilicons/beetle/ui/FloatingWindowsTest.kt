package com.teamofsilicons.beetle.ui

import android.app.Application
import android.content.ComponentName
import android.graphics.Bitmap
import android.graphics.Canvas
import android.view.View
import android.view.WindowManager
import android.view.inspector.WindowInspector
import androidx.activity.ComponentActivity
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.BiasAlignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.unit.dp
import com.teamofsilicons.beetle.accounts.AccountActs
import com.teamofsilicons.beetle.accounts.Fresh
import com.teamofsilicons.beetle.data.AccountHere
import com.teamofsilicons.beetle.data.HomeAccount
import com.teamofsilicons.beetle.data.HomeView
import com.teamofsilicons.beetle.data.Meter
import com.teamofsilicons.beetle.data.Provider
import com.teamofsilicons.beetle.data.Who
import com.teamofsilicons.beetle.org.orgWho
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.ExternalResource
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/** Half a small phone, a phone on its side, a phone upright with the largest words, a phone as most are. */
private const val TINY = "w220dp-h220dp-mdpi"
private const val SIDE = "w640dp-h320dp-land-mdpi"
private const val PHONE = "w411dp-h850dp-mdpi"

/**
 * The real sheets and menus in real windows of any size, on the JVM (Robolectric): all of what comes up is in its window, and what
 * doesn't fit can be scrolled to. With BEETLE_PICTURES=<folder> each leaves a picture there.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(application = Application::class, sdk = [35], qualifiers = PHONE)
class FloatingWindowsTest {
    /** The empty page the rest is drawn in: the app's own manifest has none, and needs none. */
    @get:Rule(order = 0) val page = object : ExternalResource() {
        override fun before() {
            val app = RuntimeEnvironment.getApplication()
            shadowOf(app.packageManager).addActivityIfNotPresent(ComponentName(app.packageName, ComponentActivity::class.java.name))
            // Where pictures would come from (a company's mark, a face), and who hears of a touch: nothing answers.
            Fresh.start(app)
        }
    }
    @get:Rule(order = 1) val compose = createAndroidComposeRule<ComponentActivity>()

    private fun show(content: @Composable () -> Unit) { compose.setContent { BeetleTheme { Box(Modifier.fillMaxSize().background(Ui.canvas)) { content() } } }; compose.waitForIdle() }

    private val page0: View get() = compose.activity.window.decorView

    /** All of it shows: none of it is past an edge of its window, or under another part. */
    private fun SemanticsNodeInteraction.whole(what: String) {
        val n = fetchSemanticsNode()
        val root = n.root!!.semanticsOwner.rootSemanticsNode.size
        val seen = n.boundsInRoot
        assertTrue("$what: $seen in $root", seen.left >= 0 && seen.top >= 0 && seen.right <= root.width && seen.bottom <= root.height)
        assertEquals("$what is cut", n.size.height.toFloat(), seen.height, 1f)
        assertEquals("$what is cut", n.size.width.toFloat(), seen.width, 1f)
    }

    private val View.over: Boolean get() = (layoutParams as? WindowManager.LayoutParams)?.type in WindowManager.LayoutParams.FIRST_SUB_WINDOW..WindowManager.LayoutParams.LAST_SUB_WINDOW

    /** The windows over the page (menus), where they stand. */
    private fun popups() = WindowInspector.getGlobalWindowViews().filter { it !== page0 && it.over }

    private fun picture(name: String) {
        val into = System.getenv("BEETLE_PICTURES") ?: return
        val all = Bitmap.createBitmap(page0.width, page0.height, Bitmap.Config.ARGB_8888)
        val c = Canvas(all)
        for (v in WindowInspector.getGlobalWindowViews()) {
            val at = v.layoutParams as? WindowManager.LayoutParams
            c.save()
            if (v !== page0 && at != null) { if (v.over) c.translate(at.x.toFloat(), at.y.toFloat()) else c.drawColor(0x66000000) }
            v.draw(c)
            c.restore()
        }
        File(into).mkdirs()
        File(into, "$name-${page0.width}x${page0.height}.png").outputStream().use { all.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    // ---------- sheets ----------

    private fun choices() {
        show { Sheet({}, title = "Trip to the coast") { repeat(14) { SheetItem(Ph.PushPin, "Choice $it", "What it does") {} } } }
        compose.onNodeWithText("Trip to the coast").whole("the title")
        picture("choices")
        compose.onNodeWithText("Choice 13").performScrollTo().whole("the last choice")
        compose.onNodeWithText("Choice 0").performScrollTo().whole("the first choice")
    }
    @Test @Config(qualifiers = TINY) fun `a long list of choices in half a small phone`() = choices()
    @Test @Config(qualifiers = SIDE) fun `a long list of choices on a phone on its side`() = choices()
    @Test fun `a long list of choices on a phone`() = choices()

    private fun question() {
        show { AskSheet(Ph.SignOut, "Sign out of Beetle?", "Signing out deletes unsynced drafts and unsent messages from this phone. Synced drafts stay in your account.", "Sign out", {}, {}) }
        picture("question")
        compose.onNodeWithText("Sign out").performScrollTo().whole("yes")
        compose.onNodeWithText("Not now").performScrollTo().whole("no")
    }
    @Test @Config(qualifiers = TINY) fun `a question in half a small phone`() = question()
    @Test @Config(qualifiers = SIDE) fun `a question on a phone on its side`() = question()
    @Test @Config(qualifiers = PHONE, fontScale = 2f) fun `a question with the largest words`() = question()

    /** A list of its own, and a button under it that stays. */
    private fun listed() {
        show {
            Sheet({}, title = "Forward", own = true) {
                LazyColumn(Modifier.fillMaxWidth().weight(1f, fill = false)) { items(40) { SheetItem(Ph.ChatCircle, "Chat $it") {} } }
                Button("Send", {}, Modifier.fillMaxWidth(), big = true)
            }
        }
        picture("listed")
        // (In the tiny one all of the sheet scrolls; elsewhere the button is simply there.)
        if (page0.height < 300) compose.onNodeWithText("Send").performScrollTo()
        compose.onNodeWithText("Send").whole("the button under the list")
        compose.onNodeWithText("Forward").let { if (page0.height < 300) it.performScrollTo(); it.whole("the title") }
    }
    @Test @Config(qualifiers = TINY) fun `a list over a button in half a small phone`() = listed()
    @Test @Config(qualifiers = SIDE) fun `a list over a button on a phone on its side`() = listed()
    @Test fun `a list over a button on a phone`() = listed()

    // ---------- menus ----------

    /** A menu from a button at each corner and in the middle: the whole menu is in the window. */
    private fun menus(lines: Int) {
        var at by mutableStateOf(BiasAlignment(-1f, -1f))
        var open by mutableStateOf(false)
        show {
            Box(Modifier.fillMaxSize(), contentAlignment = at) {
                Box { Spacer(Modifier.size(40.dp).background(Ui.accent)); Menu(open, { open = false }) { repeat(lines) { DropdownMenuItem({ Text("Line $it") }, {}) } } }
            }
        }
        for (x in listOf(-1f, 0f, 1f)) for (y in listOf(-1f, 0f, 1f)) {
            at = BiasAlignment(x, y); open = true
            compose.waitForIdle()
            val v = popups().single()
            val p = v.layoutParams as WindowManager.LayoutParams
            val said = "$lines lines from $x, $y: ${v.width}×${v.height} at ${p.x}, ${p.y} in ${page0.width}×${page0.height}"
            assertTrue(said, p.x >= 0 && p.y >= 0 && p.x + v.width <= page0.width && p.y + v.height <= page0.height)
            picture("menu$lines-${x.toInt()}-${y.toInt()}")
            compose.onNodeWithText("Line ${lines - 1}").performScrollTo().whole("the last line, $said")
            open = false
            compose.waitForIdle()
        }
    }
    @Test @Config(qualifiers = TINY) fun `a short menu in half a small phone`() = menus(3)
    @Test @Config(qualifiers = TINY) fun `a long menu in half a small phone`() = menus(20)
    @Test @Config(qualifiers = SIDE) fun `a long menu on a phone on its side`() = menus(20)
    @Test fun `a long menu on a phone`() = menus(20)

    // ---------- over and under the chats ----------

    private val dev = Who("c:dev", "Dev Carbon", kind = "carbon", uuid = "1")
    private val me = AccountHere(dev, "Dev Carbon", "c:dev")
    private val home = HomeView(providers = listOf(
        Provider("claude", name = "Claude", accounts = listOf(HomeAccount("1", name = "Claude Max", connected = true, meters = listOf(Meter(label = "5 hour limit", used = 0.22, windowSecs = 18000.0), Meter(label = "Weekly limit", used = 0.41, windowSecs = 604800.0))))),
        Provider("codex", name = "ChatGPT", accounts = listOf(HomeAccount("2", name = "ChatGPT Plus", connected = true, meters = listOf(Meter(label = "5 hour limit", used = 0.8, windowSecs = 18000.0))))),
    ))

    private fun chats(accounts: List<AccountHere> = listOf(me)) {
        val pressed = mutableListOf<String>()
        show {
            Column(Modifier.fillMaxSize().background(Ui.background)) {
                ChatsTop(accounts, null, AccountActs(open = { pressed += it.title }, about = {}, add = { pressed += "add" }, settings = { pressed += "menu" }, signOut = { pressed += "out" }), hidden = {}, search = {}, settings = { pressed += "settings" }, new = { pressed += "new" })
                Box(Modifier.weight(1f))
                UsageFoot(home) { pressed += "home" }
            }
        }
        picture("chats")
        for (n in listOf("Dev Carbon. Accounts, settings, sign out", "Hidden chats", "Search", "Settings", "New")) compose.onNodeWithContentDescription(n).whole(n)
        if (page0.width >= 300) compose.onNodeWithText("Chats").whole("the title")
        // Settings is right before what makes something new.
        val gear = compose.onNodeWithContentDescription("Settings").fetchSemanticsNode().boundsInRoot
        val plus = compose.onNodeWithContentDescription("New").fetchSemanticsNode().boundsInRoot
        assertEquals(gear.right, plus.left, 1f)
        compose.onNodeWithContentDescription("Settings").performClick()
        compose.onNodeWithContentDescription("New").performClick()
        compose.onNodeWithContentDescription("Home. ChatGPT Plus: 20% left. Claude Max, 5 hour limit 78% left, Weekly limit 59% left. ChatGPT Plus, 5 hour limit 20% left").let { it.whole("the usage"); it.performClick() }
        // The account's menu: this one ticked, then Settings, then the way out.
        compose.onNodeWithContentDescription("Dev Carbon. Accounts, settings, sign out").performClick()
        compose.waitForIdle()
        picture("account")
        compose.onNodeWithText("Dev Carbon").performScrollTo().assertIsSelected()
        compose.onNodeWithText("Sign out").performScrollTo().let { it.whole("sign out"); it.performClick() }
        compose.waitForIdle()
        assertTrue(popups().isEmpty())
        assertEquals(listOf("settings", "new", "home", "out"), pressed)
    }
    @Test @Config(qualifiers = TINY) fun `the chats' bars in half a small phone`() = chats()
    @Test @Config(qualifiers = SIDE) fun `the chats' bars on a phone on its side`() = chats()
    @Test fun `the chats' bars on a phone`() = chats()
    @Test @Config(qualifiers = PHONE, fontScale = 2f) fun `the chats' bars with the largest words`() = chats()

    /** As many accounts as fit on a phone: the last thing in the menu is still reached. */
    private fun several() {
        val pressed = mutableListOf<String>()
        val acme = orgWho("acme", "Acme", null)
        val all = listOf(AccountHere(dev.copy(id = "c:dev.acme"), "Dev Carbon", "c:dev.acme\nAcme · Owner", org = acme), AccountHere(dev, "Individual", "c:dev", unread = 3)) +
            (1..6).map { AccountHere(dev.copy(id = "c:dev.$it", uuid = "$it"), "Organization $it", "c:dev.$it", org = orgWho("o$it", "Organization $it", null), muted = it == 1) } +
            AccountHere(dev.copy(id = "c:dev.old", uuid = "9"), "Initech", "Sign in again", state = "ended")
        show {
            Column(Modifier.fillMaxSize().background(Ui.background)) {
                ChatsTop(all, "Acme", AccountActs(open = { pressed += it.title }, about = {}, add = { pressed += "add" }, settings = {}, signOut = {}, signOutAll = { pressed += "all" }, mute = {}), hidden = null, search = {}, settings = {}, new = {})
            }
        }
        compose.onNodeWithContentDescription("Dev Carbon. Acme. 3 unread in your other accounts. Accounts, settings, sign out").performClick()
        compose.waitForIdle()
        picture("accounts")
        compose.onNodeWithText("Dev Carbon").performScrollTo().assertIsSelected()
        compose.onNodeWithText("Sign out of all").performScrollTo().whole("sign out of all")
        compose.onNodeWithContentDescription("Individual, c:dev, 3 unread").performScrollTo().performClick()
        compose.waitForIdle()
        assertTrue(popups().isEmpty())
        assertEquals(listOf("Individual"), pressed)
    }
    @Test @Config(qualifiers = TINY) fun `several accounts in half a small phone`() = several()
    @Test fun `several accounts on a phone`() = several()
}
