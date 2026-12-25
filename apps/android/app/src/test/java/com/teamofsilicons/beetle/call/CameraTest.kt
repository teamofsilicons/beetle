package com.teamofsilicons.beetle.call

import com.teamofsilicons.beetle.data.BeetleJson
import com.teamofsilicons.beetle.data.CallAvailable
import com.teamofsilicons.beetle.data.MediaAgain
import com.teamofsilicons.beetle.data.RingAccount
import com.teamofsilicons.beetle.data.RingCall
import com.teamofsilicons.beetle.data.RingInvitation
import com.teamofsilicons.beetle.data.RingParticipant
import com.teamofsilicons.beetle.data.Who
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

/** The camera on a call: when it is offered, when it runs, and whose picture is whose. */
class CameraTest {
    private fun can(
        state: String? = "active", video: Boolean? = false, began: Boolean = false, joined: Boolean = true, lost: Boolean = false,
        eyes: Boolean = true, alone: Boolean = false, sees: Boolean = false, wanted: Boolean = false, hasCamera: Boolean = true,
    ) = cameraCan(state, video, began, joined, lost, eyes, alone, sees, wanted, hasCamera)

    @Test fun `with a person on the call the button is there`() = assertTrue(can())

    @Test fun `a Ring that says nothing of video has none`() {
        assertFalse(can(video = null))
        assertFalse(can(video = null, began = true, wanted = true))
    }

    @Test fun `with silicons alone it is there while they can see, and not otherwise`() {
        assertTrue(can(alone = true, sees = true))
        assertFalse(can(eyes = false, alone = true, sees = false))
        assertFalse("however the call began", can(eyes = false, alone = true, sees = false, video = true, began = true, wanted = true))
        assertFalse("a message is sound only", can(state = "voicemail", eyes = false, alone = true, sees = true))
    }

    @Test fun `what a silicon sees changes nothing with a person on the call`() = assertEquals(can(sees = true), can(sees = false))

    @Test fun `a video call has it while it still rings, an ordinary one once somebody is on it`() {
        assertTrue(can(state = "ringing", video = true, began = true, eyes = false))
        assertFalse(can(state = "ringing", eyes = false))
    }

    @Test fun `never while a message is left, nor before the voice is out, nor without a camera`() {
        assertFalse(can(state = "voicemail", video = true, began = true, wanted = true))
        assertFalse(can(joined = false, began = true))
        assertFalse(can(lost = true))
        assertFalse(can(hasCamera = false))
    }

    @Test fun `once on, it can always be turned off`() = assertTrue(can(eyes = false, wanted = true))

    @Test fun `it runs only when they want it, may, and can see that it does`() {
        assertTrue(cameraRuns(wanted = true, joined = true, granted = true, held = false, front = true))
        assertFalse("never by itself", cameraRuns(wanted = false, joined = true, granted = true, held = false, front = true))
        assertFalse("the voice first", cameraRuns(wanted = true, joined = false, granted = true, held = false, front = true))
        assertFalse("Android said no", cameraRuns(wanted = true, joined = true, granted = false, held = false, front = true))
        assertFalse("another call has the phone", cameraRuns(wanted = true, joined = true, granted = true, held = true, front = true))
        assertFalse("out of sight", cameraRuns(wanted = true, joined = true, granted = true, held = false, front = false))
    }

    @Test fun `no pictures is said once it can't be slowness any more`() {
        assertNull(stalled(began = 1_000, last = 0, now = 12_000))
        assertEquals(Trouble.Busy, stalled(began = 1_000, last = 0, now = 13_500))
        assertNull(stalled(began = 1_000, last = 20_000, now = 29_000))
        assertEquals(Trouble.Stopped, stalled(began = 1_000, last = 20_000, now = 30_500))
    }

    // ---------- whose is whose ----------

    private fun on(id: String, uuid: String, kind: String = "carbon", state: String = "joined", identity: String? = null) =
        RingParticipant(RingAccount(uuid = uuid, id = id, kind = kind), state, mediaIdentity = identity)

    private val call = RingCall(
        ringid = "r", state = "active",
        participants = listOf(
            on("c:dev", "u-dev", identity = "carbon:u-dev:d1"), on("c:bo", "u-bo", identity = "carbon:u-bo:d2"),
            on("si:scout", "u-scout", kind = "silicon", identity = "silicon:u-scout"), on("c:cy", "u-cy", state = "left", identity = "carbon:u-cy:d3"),
        ),
    )

    @Test fun `the others are those on it now, without themselves on any device`() {
        val others = othersOn(call, "u-dev")
        assertEquals(listOf("u-bo", "u-scout"), others.map { it.key })
        assertTrue(others[1].who.isSilicon)
    }

    @Test fun `a camera is matched by who Ring says it is in the room`() {
        val feed = Feed(null, paused = false)
        val bo = othersOn(call, "u-dev").first()
        assertSame(feed, feedOf(bo, mapOf("carbon:u-bo:d2" to feed)))
        assertNull(feedOf(bo, mapOf("carbon:u-cy:d3" to feed)))
        // They moved to another device a moment ago: Ring's word of it comes after the picture.
        assertSame(feed, feedOf(bo, mapOf("carbon:u-bo:d7" to feed)))
    }

    // ---------- silicons ----------

    private fun invited(id: String, uuid: String, state: String, kind: String = "carbon") = RingInvitation("i-$uuid", to = RingAccount(uuid = uuid, id = id, kind = kind), state = state)

    @Test fun `a call is with those on it and those it still rings`() {
        val placed = call.copy(
            participants = listOf(on("c:dev", "u-dev"), on("si:scout", "u-scout", kind = "silicon")),
            invitations = listOf(invited("si:scout", "u-scout", "accepted", "silicon"), invited("c:bo", "u-bo", "ringing"), invited("c:cy", "u-cy", "declined")),
        )
        assertEquals(listOf("si:scout", "c:bo"), companyOn(placed, "u-dev").map { it.id })
        // Bo was on it and left: only the silicon is with them now.
        val left = placed.copy(participants = placed.participants + on("c:bo", "u-bo", state = "left"), invitations = listOf(invited("c:bo", "u-bo", "accepted")))
        assertEquals(listOf("si:scout"), companyOn(left, "u-dev").map { it.id })
        // Picked up, and not in the room yet.
        val soon = placed.copy(participants = placed.participants.take(1), invitations = listOf(invited("si:scout", "u-scout", "accepted", "silicon")))
        assertEquals(listOf("si:scout"), companyOn(soon, "u-dev").map { it.id })
        // Called by somebody: the carbon's own ring is not company.
        assertEquals(listOf("c:bo"), companyOn(RingCall(participants = listOf(on("c:bo", "u-bo")), invitations = listOf(invited("c:dev", "u-dev", "ringing"))), "u-dev").map { it.id })
    }

    @Test fun `whether silicons see is said while a camera is on, whoever's`() {
        val bo = Seen("u-bo", Who(id = "c:bo", name = "Bo", kind = "carbon"), Feed(null, false))
        assertEquals("Scout can see your video", Sight(wanted = true, silicons = listOf("Scout"), sees = true).watched)
        assertEquals("Scout can’t see your video", Sight(wanted = true, silicons = listOf("Scout")).watched)
        assertEquals("Scout can’t see your video", Sight(people = listOf(bo), silicons = listOf("Scout")).watched)
        assertEquals("Scout and Ana can see your video", Sight(wanted = true, silicons = listOf("Scout", "Ana"), sees = true).watched)
        assertNull("no camera is on", Sight(silicons = listOf("Scout"), sees = true).watched)
        assertNull("no silicon is on it", Sight(people = listOf(bo), wanted = true, sees = true).watched)
    }

    @Test fun `the line follows the newest grant`() {
        fun line(grant: String) = Sight(wanted = true, silicons = listOf("Scout"), sees = BeetleJson.decodeFromString(MediaAgain.serializer(), grant).media!!.siliconVideo).watched
        assertEquals("Scout can see your video", line("""{"media":{"url":"ws://x","token":"t","silicon_video":true}}"""))
        assertEquals("Scout can’t see your video", line("""{"media":{"url":"ws://x","token":"t","silicon_video":false}}"""))
        assertEquals("an older Ring", "Scout can’t see your video", line("""{"media":{"url":"ws://x","token":"t"}}"""))
        assertEquals("Scout can’t see your video", line("""{"media":{"url":"ws://x","token":"t","silicon_video":null}}"""))
    }

    @Test fun `the video button for a silicon comes and goes with the server's word`() {
        fun films(said: String) = BeetleJson.decodeFromString(CallAvailable.serializer(), said).films
        assertTrue(films("""{"id":"si:scout","available":true,"video":true}"""))
        assertFalse(films("""{"id":"si:scout","available":true}"""))
        assertFalse(films("""{"id":"si:scout","available":false,"video":true}"""))
    }

    // ---------- where they go ----------

    @Test fun `tiles are even, with the most room for a face`() {
        assertEquals(Grid(1, 1), gridOf(1, 400f, 800f, 6f))
        assertEquals("one above the other on a phone held upright", Grid(1, 2), gridOf(2, 400f, 800f, 6f))
        assertEquals("side by side on its side", Grid(2, 1), gridOf(2, 800f, 400f, 6f))
        assertEquals(Grid(2, 2), gridOf(4, 400f, 800f, 6f))
        val six = gridOf(6, 400f, 800f, 6f)
        assertTrue(six.cols * six.rows >= 6)
        assertEquals(Grid(2, 3), six)
    }

    @Test fun `made small it shows who was heard last, of those with a camera`() {
        val bo = Seen("bo", Who(id = "c:bo"), Feed(null, false))
        val cy = Seen("cy", Who(id = "c:cy"), Feed(null, false))
        val ana = Seen("ana", Who(id = "c:ana"))
        assertEquals(cy, smallOne(listOf(ana, bo, cy), "cy"))
        assertEquals("she has no camera on", bo, smallOne(listOf(ana, bo, cy), "ana"))
        assertNull(smallOne(listOf(ana), "ana"))
    }
}
