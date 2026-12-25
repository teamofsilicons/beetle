package com.teamofsilicons.beetle.call

import com.teamofsilicons.beetle.data.RingAccount
import com.teamofsilicons.beetle.data.RingCall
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
        people: Boolean = true, wanted: Boolean = false, hasCamera: Boolean = true,
    ) = cameraCan(state, video, began, joined, lost, people, wanted, hasCamera)

    @Test fun `with a person on the call the button is there`() = assertTrue(can())

    @Test fun `a Ring that says nothing of video has none`() {
        assertFalse(can(video = null))
        assertFalse(can(video = null, began = true, wanted = true))
    }

    @Test fun `with silicons alone there is nobody to see it`() = assertFalse(can(people = false))

    @Test fun `a video call has it while it still rings, an ordinary one once somebody is on it`() {
        assertTrue(can(state = "ringing", video = true, began = true, people = false))
        assertFalse(can(state = "ringing", people = false))
    }

    @Test fun `never while a message is left, nor before the voice is out, nor without a camera`() {
        assertFalse(can(state = "voicemail", video = true, began = true, wanted = true))
        assertFalse(can(joined = false, began = true))
        assertFalse(can(lost = true))
        assertFalse(can(hasCamera = false))
    }

    @Test fun `once on, it can always be turned off`() = assertTrue(can(people = false, wanted = true))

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

    @Test fun `a silicon that can't see is said once there is a picture`() {
        val people = listOf(Seen("u-scout", Who(id = "si:scout", name = "Scout", kind = "silicon")), Seen("u-bo", Who(id = "c:bo", name = "Bo", kind = "carbon"), Feed(null, false)))
        assertEquals("Scout can’t see video", Sight(people = people).blind)
        assertNull(Sight(people = people.take(1)).blind)
        assertEquals("Scout can’t see video", Sight(people = people.take(1), wanted = true).blind)
        assertNull(Sight(people = people.drop(1)).blind)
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
