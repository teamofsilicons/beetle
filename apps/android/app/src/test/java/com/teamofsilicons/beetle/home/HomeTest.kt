package com.teamofsilicons.beetle.home

import com.teamofsilicons.beetle.data.BeetleJson
import com.teamofsilicons.beetle.data.HomeAccount
import com.teamofsilicons.beetle.data.HomeView
import com.teamofsilicons.beetle.data.Provider
import com.teamofsilicons.beetle.data.Stop
import com.teamofsilicons.beetle.data.arr
import com.teamofsilicons.beetle.data.obj
import com.teamofsilicons.beetle.data.str
import com.teamofsilicons.beetle.net.ApiError
import com.teamofsilicons.beetle.ui.landing
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.cancel
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The Home on a phone: what it says of an account, how a sign-in goes, and how a list of models is changed. */
class HomeTest {
    private fun account(name: String, on: Boolean = true, vararg meters: String) =
        """{"id":"${name.lowercase()}","name":"$name","connected":$on,"meters":[${meters.joinToString(",")}]}"""
    private fun meter(label: String, used: Double, secs: Long? = null) = """{"label":"$label","used":$used${secs?.let { ",\"windowSecs\":$it" }.orEmpty()}}"""
    private fun home(vararg accounts: String, more: String = "") =
        BeetleJson.decodeFromString(HomeView.serializer(), """{"ready":true,"providers":[{"id":"claude","name":"Claude","known":true,"ready":true,"accounts":[${accounts.joinToString(",")}]}]$more}""")
    private fun one(json: String) = BeetleJson.decodeFromString(HomeAccount.serializer(), json)

    @Test fun ringsAreTheShortestAndTheLongestWindow() {
        val a = one(account("Claude", true, meter("Session", 0.2, 18000), meter("Weekly", 0.5, 604800), meter("Weekly Opus", 0.9, 604800), meter("Daily", 0.1, 86400)))
        assertEquals(listOf("Session", "Weekly Opus"), a.rings.map { it.label })
        assertEquals(listOf(80, 10), a.rings.map { it.left })
        assertEquals("Claude, Session 80% left, Weekly Opus 10% left", a.usageWords)
        assertTrue(one(account("Claude")).rings.isEmpty())
    }

    @Test fun theFootSaysWhatMattersMost() {
        assertNull(HomeWords.short(null))
        assertEquals("Connect an AI account", HomeWords.short(home()))
        assertEquals("Sign in to your AI account", HomeWords.short(home(account("Work", false), account("Mine"))))
        assertEquals("Sign in to 2 AI accounts", HomeWords.short(home(account("Work", false), account("Mine", false))))
        assertEquals("Mine: 10% left", HomeWords.short(home(account("Mine", true, meter("Weekly", 0.9)), account("Work", true, meter("Weekly", 0.1)))))
        assertEquals("70% left", HomeWords.short(home(account("Mine", true, meter("Weekly", 0.3)))))
        assertEquals("2 accounts, all fine", HomeWords.short(home(account("Mine"), account("Work", true, meter("Weekly", 0.1)))))
    }

    @Test fun removingTheLastAccountSaysWhatItMeans() {
        val h = home(account("Mine"), account("Work", false))
        assertTrue("the only one" in HomeWords.removing(h.accounts[0], h, true))
        assertFalse("the only one" in HomeWords.removing(h.accounts[0], h, false))
        assertFalse("the only one" in HomeWords.removing(h.accounts[1], h, true))
    }

    @Test fun theHomeSaysWhatIsWrongWithIt() {
        assertNull(HomeWords.note(home(account("Mine")), null))
        assertTrue("Omni isn’t installed" in HomeWords.note(home(more = ""","omni":false,"live":false"""), null)!!.first)
        assertTrue("offline" in HomeWords.note(home(more = ""","live":false"""), null)!!.first)
        assertTrue("limits" in HomeWords.note(home(more = ""","limitsAvailable":false"""), null)!!.first)
        assertTrue("read last" in HomeWords.note(home(), "Can’t reach Beetle.")!!.first)
    }

    // ---------- signing in ----------

    /** Answers in turn, and keeps what it was asked. */
    private class Said(vararg val answers: Any) : ConnectTalk {
        val asked = ArrayList<JsonObject>()
        private var at = 0
        private fun next(body: JsonObject): JsonObject {
            asked += body
            return when (val a = answers[at++]) { is ApiError -> throw a; else -> BeetleJson.parseToJsonElement(a as String).jsonObject }
        }
        override suspend fun connect(body: JsonObject) = next(body)
        override suspend fun auth(body: JsonObject) = next(body)
    }

    private val scope = CoroutineScope(Job() + Dispatchers.Unconfined)
    @After fun stop() = scope.cancel()
    private val claude = BeetleJson.decodeFromString(Provider.serializer(), """{"id":"claude","plugin":"claude","name":"Claude","by":"Anthropic","known":true,"ready":true}""")
    private var left: ConnectSteps.Left? = null
    private fun steps(p: Provider, talk: ConnectTalk, account: String? = null) = ConnectSteps(p, account, scope, talk) { left = it }

    @Test fun aCodeIsPastedAndTheAccountIsThere() {
        val talk = Said("""{"kind":"oauth","id":"st_1","account":"claude-2","url":"https://claude.ai/x","codeOnly":true}""", ApiError(400, "invalid_code", "That code isn’t right."), """{"kind":"done","status":"authenticated","account":"claude-2"}""")
        val s = steps(claude, talk)
        assertEquals(ConnectSteps.Kind.Starting, s.kind)
        s.begin()
        assertEquals(ConnectSteps.Kind.Paste, s.kind)
        assertTrue(s.codeOnly)
        assertEquals("st_1", left?.step?.str("id"))
        s.submit()                                              // nothing pasted yet: nothing is sent
        assertEquals(1, talk.asked.size)
        s.paste(" abc ")
        s.submit()
        assertEquals("That code isn’t right.", s.refused)
        s.paste("abd")
        assertNull(s.refused)
        s.submit()
        assertEquals(ConnectSteps.Kind.Done, s.kind)
        assertEquals("claude-2", s.connected)
        assertEquals("abd", talk.asked.last().str("code"))
        assertNull(left)
        s.leave()                                               // done: nothing is given up
        assertEquals(3, talk.asked.size)
    }

    @Test fun leavingGivesTheSignInUp() {
        val talk = Said("""{"kind":"oauth","id":"st_1","account":"claude-2","url":"https://claude.ai/x"}""", "{}")
        val s = steps(claude, talk)
        s.begin()
        s.leave()
        assertEquals("cancel", talk.asked.last().str("action"))
        assertEquals("claude-2", talk.asked.last().str("account"))
        assertNull(left)
    }

    @Test fun oneThatRanOutSaysSoAndCanStartAgain() {
        val talk = Said("""{"kind":"oauth","id":"st_1","account":"claude-2","url":"https://claude.ai/x"}""", ApiError(400, "sign_in_over", "That sign-in is over."), """{"kind":"oauth","id":"st_2","account":"claude-2","url":"https://claude.ai/y"}""")
        val s = steps(claude, talk)
        s.begin(); s.paste("x"); s.submit()
        assertEquals(ConnectSteps.Kind.Failed, s.kind)
        assertEquals("That sign-in is over.", s.problem)
        s.again()
        assertEquals(ConnectSteps.Kind.Paste, s.kind)
        assertEquals("claude-2", talk.asked.last().str("account"))
        assertEquals("", s.pasted)
    }

    @Test fun aProviderOfManyStartsWithTheWay() {
        val many = BeetleJson.decodeFromString(Provider.serializer(), """{"id":"pi","plugin":"pi","name":"Pi","ready":true,"ways":[
            {"slot":"openrouter","method":"api_key","name":"OpenRouter API Key"},{"slot":"openai","method":"oauth","name":"ChatGPT (OAuth)"},{"slot":"openai","method":"device_code","name":"ChatGPT"}]}""")
        val talk = Said("""{"kind":"form","id":"st_1","account":"pi-1","fields":[{"name":"key","label":"Key","secret":true,"required":true}]}""", """{"kind":"done","status":"authenticated","account":"pi-1"}""")
        val s = steps(many, talk)
        s.begin()
        assertEquals(ConnectSteps.Kind.Choose, s.kind)
        assertEquals(listOf("OpenRouter key", "ChatGPT subscription"), many.choices.map { it.label })
        s.choose(many.choices[0])
        assertEquals("openrouter", talk.asked[0].str("slot"))
        assertEquals("OpenRouter key", s.label(s.asked[0]))
        assertNull("A key is never kept", left)
        assertFalse(s.ready)
        s.field("key", " sk-1 ")
        s.submit()
        assertEquals("sk-1", talk.asked[1].obj("fields")?.str("key"))
        assertEquals(ConnectSteps.Kind.Done, s.kind)
    }

    @Test fun oneLeftByAClosedAppGoesOnForAQuarterOfAnHour() {
        val kept = ConnectSteps.Left("claude", "claude-2", BeetleJson.parseToJsonElement("""{"kind":"device_code","id":"st_1","userCode":"AB-CD"}""").jsonObject, null, 1_000)
        val s = ConnectSteps.of(kept, home(), now = 60_000, scope = scope, talk = Said(), keep = {})
        assertEquals("AB-CD", s?.code)
        assertEquals(ConnectSteps.Kind.Code, s?.kind)
        assertNull(ConnectSteps.of(kept, home(), now = 1_000 + ConnectSteps.LASTS, scope = scope, talk = Said(), keep = {}))
        assertNull(ConnectSteps.of(kept, HomeView(), now = 60_000, scope = scope, talk = Said(), keep = {}))
    }

    @Test fun whyAlwaysSaysWhatToDoNext() {
        assertEquals("That code was used.", HomeWords.why("That code was used.", "failed", "Claude"))
        assertTrue("ran out" in HomeWords.why(null, "expired", "Claude"))
        assertTrue("Claude turned it down" in HomeWords.why("", "access_denied", "Claude"))
        assertEquals("That sign-in didn’t go through. Nothing was changed.", HomeWords.why(null, "odd", "Claude"))
    }

    // ---------- which model does what ----------

    @Test fun aKindOfWorkInOneLine() {
        assertEquals("Picked for you, from every account", HomeWords.tries(emptyList()))
        assertEquals("Opus", HomeWords.tries(listOf("Opus")))
        assertEquals("Opus, then Sonnet", HomeWords.tries(listOf("Opus", "Sonnet")))
        assertEquals("Opus, then Sonnet and 2 more", HomeWords.tries(listOf("Opus", "Sonnet", "Haiku", "GPT-5")))
    }

    @Test fun aModelGoesWhereItIsPut() {
        assertEquals(listOf("b", "a", "c"), HomeLanes.placed(listOf("a", "b", "c"), "a", 1))
        assertEquals(listOf("a", "b", "x"), HomeLanes.placed(listOf("a", "b"), "x", 9))
        assertEquals(1, landing(0, 30f, listOf(50, 50, 50)))
        assertEquals(0, landing(0, 20f, listOf(50, 50, 50)))
        assertEquals(2, landing(0, 500f, listOf(50, 50, 50)))
        assertEquals(0, landing(2, -80f, listOf(50, 50, 50)))
    }

    @Test fun whatCanBeAddedIsWhatItHasNot() {
        val models = listOf(LaneModel("m1", "Opus 5", "claude", "Claude", "claude", "Claude"), LaneModel("m2", "GPT-5", "codex", "ChatGPT", "codex", "Work"))
        val got = HomeLanes.addableTo(listOf("m1"), models, listOf("claude/opus/latest/high", "m1"), "")
        assertEquals(listOf("ChatGPT · Work" to listOf("m2"), "Whichever account has it" to listOf("claude/opus/latest/high")), got)
        assertTrue(HomeLanes.addableTo(emptyList(), models, emptyList(), "sonnet").isEmpty())
        val rule = HomeLanes.wordsOf("claude/opus/latest/high", null)
        assertEquals("Claude Opus", rule.title)
        assertTrue(rule.detail.startsWith("Newest, on any account"))
    }

    @Test fun whoWouldDoItNow() {
        assertEquals("Nothing connected can do this", HomeLanes.now(emptyList()))
        assertEquals("All used up right now", HomeLanes.now(listOf(Stop(label = "Opus", healthy = false))))
        assertEquals("Now: GPT-5 · Work", HomeLanes.now(listOf(Stop(label = "Opus", healthy = false), Stop(label = "GPT-5", accountName = "Work", healthy = true))))
    }
}
