package com.teamofsilicons.beetle.accounts

import android.app.Application
import android.content.Context
import android.content.Intent
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.accounts.Seat.Companion.forSeat
import com.teamofsilicons.beetle.data.Account
import com.teamofsilicons.beetle.data.BeetleJson
import com.teamofsilicons.beetle.data.Draft
import com.teamofsilicons.beetle.data.DraftState
import com.teamofsilicons.beetle.data.Kept
import com.teamofsilicons.beetle.data.Me
import com.teamofsilicons.beetle.data.Outgoing
import com.teamofsilicons.beetle.data.SignIn
import com.teamofsilicons.beetle.data.encode
import com.teamofsilicons.beetle.org.Org
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotSame
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import java.io.File

/** Several accounts on one phone: what is found again after the update, what each keeps for itself, and what goes with it. */
@RunWith(RobolectricTestRunner::class)
@Config(application = Application::class, sdk = [35])
class AccountsTest {
    private val app: Application get() = RuntimeEnvironment.getApplication()
    private fun prefs(name: String) = app.getSharedPreferences(name, Context.MODE_PRIVATE)

    /** The phone as 1.15.0 left it, with one person signed in: written by hand, as that version wrote it. */
    private fun before() {
        prefs("beetle-session").edit()
            .putString("iv", "iv").putString("session", """{"base":"${Fresh.BASE}","sid":"sid-1","accountId":"c:dev"}""")
            .putString("words_for", "c:dev").putString("words_iv", "iv").putString("words", "the words' key").commit()
        prefs("beetle").edit().putString("device_id", "device-1").putBoolean("notify_asked", true).putString("ask_key", "s:pebble").putString("recent_chats", "s:pebble\ns:quill").putString("phone_state", "{\"a\":1}").commit()
        prefs("beetle-phone").edit().putString("rules", "theirs").commit()
        val box = "${Fresh.BASE}|c:dev|"
        prefs("beetle-drafts").edit()
            .putString(box + "d:s:pebble", DraftState().edited(Draft("half a thought")).encode().toString())
            .putString(box + "o:s:quill", """{"items":[{"nonce":"an-1","text":"on its way","at":"2027-01-01T10:00:00Z"}]}""").commit()
        File(app.filesDir, "kept").apply { mkdirs() }.resolve(Kept.fileName("me")).writeText("""{"account":{"id":"c:dev","display_name":"Dev Carbon","uuid":"u-1"}}""")
    }

    @Test fun `who updates finds everything where it was`() {
        before()
        val all = Fresh.start()
        val seat = all.now.value
        assertEquals(1, all.all.value.size)
        assertEquals(SignIn(Fresh.BASE, "sid-1", "c:dev"), seat.store.current)
        assertEquals("the words' key", seat.store.wordsKey())
        assertEquals("device-1", seat.prefs.deviceId)
        assertEquals("s:pebble", seat.prefs.askKey)
        assertEquals(listOf("s:pebble", "s:quill"), seat.prefs.recentChats.value)
        assertEquals("{\"a\":1}", seat.prefs.phoneState)
        assertEquals("theirs", seat.shared("beetle-phone").getString("rules", null))
        assertEquals("half a thought", seat.drafts.draft("s:pebble")?.text)
        assertEquals("on its way", seat.drafts.outbox("s:quill").single().text)
        assertEquals("Dev Carbon", seat.who.name)
        // Nothing says "Individual" to somebody with one account.
        assertNull(seat.label)
        assertEquals("Dev Carbon", all.rows().single().title)
    }

    @Test fun `and after the next start, and with another account beside it`() {
        before()
        val first = Fresh.start()
        val work = first.add(Fresh.signIn("c:dev.acme"))
        first.use(work)
        assertEquals("the words' key", first.of("c:dev")!!.store.wordsKey())
        val again = Fresh.start()
        assertEquals(listOf("c:dev", "c:dev.acme"), again.all.value.map { it.id })
        assertEquals("the one they used last is shown", "c:dev.acme", again.now.value.id)
        val own = again.of("c:dev")!!
        assertEquals("sid-1", own.store.current?.sid)
        assertEquals("the words' key", own.store.wordsKey())
        assertEquals("half a thought", own.drafts.draft("s:pebble")?.text)
        assertEquals("on its way", own.drafts.outbox("s:quill").single().text)
        assertNull("the one sign-in from before is not there twice", prefs("beetle-session").getString("session", null))
    }

    @Test fun `nobody signed in stays nobody`() {
        val all = Fresh.start()
        assertTrue(all.all.value.isEmpty())
        assertFalse(all.now.value.signedIn)
    }

    private fun two(): Pair<Seat, Seat> {
        val all = Fresh.start()
        val own = all.add(Fresh.signIn("c:dev")); all.use(own)
        val work = all.add(Fresh.signIn("c:dev.acme"))
        return own to work
    }

    @Test fun `each keeps its own`() {
        val (own, work) = two()
        assertNotEquals(own.slot, work.slot)
        // One phone, one device id; the rest apart, also where two silicons have the same name.
        assertEquals(own.prefs.deviceId, work.prefs.deviceId)
        own.prefs.askKey = "s:pebble"; work.prefs.phoneState = "allowed here"
        assertNull(work.prefs.askKey); assertNull(own.prefs.phoneState)
        own.drafts.save("s:pebble", DraftState().edited(Draft("mine")))
        work.drafts.save("s:pebble", DraftState().edited(Draft("for work")))
        assertEquals("mine", own.drafts.draft("s:pebble")?.text)
        assertEquals("for work", work.drafts.draft("s:pebble")?.text)
        assertNotEquals(own.store.wordsKey(), work.store.wordsKey())
        assertNotEquals(own.store.current!!.chatKey("s:pebble"), work.store.current!!.chatKey("s:pebble"))
        assertEquals(listOf("sid-c:dev.acme"), own.store.beside)
    }

    @Test fun `what is begun in one account ends in it`() {
        val (own, work) = two()
        val all = Beetle.accounts
        assertSame(own, Beetle.seat)
        work.inside {
            assertSame(work.repo, Beetle.repo)
            all.use(work); all.use(own)
            assertSame("whatever is on screen meanwhile", work, Beetle.seat)
        }
        assertSame(own, Beetle.seat)
    }

    private val box by own { mutableListOf<String>() }
    @Test fun `lists beside the accounts are each account's too`() {
        val (own, work) = two()
        own.inside { box += "mine" }
        work.inside { assertTrue(box.isEmpty()); box += "work" }
        assertEquals(listOf("mine"), own.inside { box })
    }

    @Test fun `signing out of one leaves the other as it was`() {
        val (own, work) = two()
        val all = Beetle.accounts
        listOf(own, work).forEach { s -> s.drafts.save("s:pebble", DraftState().edited(Draft("in ${s.id}"))); s.drafts.saveOutbox("s:quill", listOf(Outgoing(nonce = "an-${s.id}", text = "hi", at = "2027-01-01T10:00:00Z"))) }
        assertEquals(1 to 1, all.waiting(own))
        all.ended(own, "removed")
        assertEquals(listOf("c:dev.acme"), all.all.value.map { it.id })
        assertSame("the other one is on screen", work, all.now.value)
        assertEquals("in c:dev.acme", work.drafts.draft("s:pebble")?.text)
        assertEquals(1 to 1, all.waiting(work))
        assertEquals(1, Beetle.accounts.sessions.now.list.size)
        assertTrue("nothing of the one that went is left", prefs("beetle-drafts").all.keys.none { "|c:dev|" in it })
        assertEquals("removed", all.gone.value?.why)
        // The place it had is free and empty for the next one.
        val next = all.add(Fresh.signIn("c:new"))
        assertEquals(own.slot, next.slot)
        assertNull(next.prefs.askKey)
        assertNotSame(own, next)
    }

    @Test fun `one that ended somewhere else waits to be signed in to again, with its drafts`() {
        val (own, work) = two()
        val all = Beetle.accounts
        work.drafts.save("s:pebble", DraftState().edited(Draft("later")))
        all.ended(work, "ended")
        val row = all.rows().single { it.state == "ended" }
        assertEquals("c:dev.acme", row.who.id)
        val back = all.add(Fresh.signIn("c:dev.acme", "sid-new"))
        assertEquals("later", back.drafts.draft("s:pebble")?.text)
        assertTrue(all.rows().none { it.state == "ended" })
        assertSame(own, all.now.value)
    }

    @Test fun `signed in once more is still the same one`() {
        val (own, _) = two()
        val all = Beetle.accounts
        own.drafts.save("s:pebble", DraftState().edited(Draft("mine")))
        assertSame(own, all.add(Fresh.signIn("c:dev", "sid-new")))
        assertEquals("sid-new", own.store.current?.sid)
        assertEquals(2, all.all.value.size)
        assertEquals("mine", own.drafts.draft("s:pebble")?.text)
    }

    @Test fun `another handle in an organization is the same account`() {
        val (_, work) = two()
        work.drafts.save("s:pebble", DraftState().edited(Draft("for work")))
        val key = work.store.current!!.chatKey("s:pebble")
        Beetle.accounts.known(work, "c:devon.acme")
        assertEquals("c:devon.acme", work.id)
        assertEquals("for work", work.drafts.draft("s:pebble")?.text)
        assertEquals("its open chat goes on", key, work.store.current!!.chatKey("s:pebble"))
        assertSame("what was sent to the old id still finds it", work, Beetle.accounts.of("c:dev.acme"))
    }

    @Test fun `an intent says which account it is for`() {
        val (own, work) = two()
        assertSame(work, Seat.of(Intent("a").forSeat(work)))
        assertSame(own, Seat.of(Intent("a").forSeat(own)))
        assertSame("one from before there were several", own, Seat.of(Intent("a")))
        assertFalse("Android tells the two apart", Intent("a").forSeat(work).filterEquals(Intent("a").forSeat(own)))
        val old = Intent("a").forSeat(work)
        Beetle.accounts.ended(work, "left")
        assertNull("of an account that is gone: nobody's", Seat.of(old))
    }

    @Test fun `a list of several tells them apart by place`() {
        val first = Fresh.start()
        fun kept(seat: Seat, me: Me) { File(app.filesDir, seat.named("kept")).apply { mkdirs() }.resolve(Kept.fileName("me")).writeText(BeetleJson.encodeToString(Me.serializer(), me)) }
        first.add(Fresh.signIn("c:dev")).let { kept(it, Me(Account(id = "c:dev", displayName = "Dev Carbon", uuid = "u-1"))) }
        first.add(Fresh.signIn("c:dev.acme")).let { kept(it, Me(Account(id = "c:dev.acme", displayName = "Dev Carbon", uuid = "u-2"), org = Org(orgId = "acme", name = "Acme", role = "owner"))) }
        val all = Fresh.start()
        val (own, work) = all.all.value
        all.use(work)
        val (one, other) = all.rows()
        assertEquals("Dev Carbon", one.title)
        assertEquals("c:dev.acme\nAcme · Owner", one.detail)
        assertEquals("acme", one.org?.id?.removePrefix("org:"))
        assertEquals("Individual", other.title)
        assertEquals("c:dev", other.detail)
        assertEquals("Acme", work.label)
        assertEquals("Individual", own.label)
    }

    @Test fun `what signing out loses is said, and only then`() {
        assertFalse("lost" in signOutWords(0, 0))
        assertTrue(signOutWords(2, 0).startsWith("2 messages haven’t gone out yet, and would be lost."))
        assertTrue("1 draft isn’t" in signOutWords(0, 1))
    }
}
