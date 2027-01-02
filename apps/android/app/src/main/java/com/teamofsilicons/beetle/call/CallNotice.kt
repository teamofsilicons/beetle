package com.teamofsilicons.beetle.call

import com.teamofsilicons.beetle.data.Agreements
import com.teamofsilicons.beetle.data.json
import kotlinx.serialization.json.JsonObject

/**
 * What everybody agrees to before a first call, the same words in every Beetle. A silicon's voice is
 * OpenAI's, so somebody's camera may reach it only once they said yes to these words, in this app: the yes is
 * kept with its number, for the account that gave it. What they say gets a new number when it changes, and everybody is asked again; better words for the same don't.
 */
class CallNotice(private val kept: Agreements, private val account: () -> String?) {
    /** Whoever is signed in now agreed to today's notice. Read at each request, never remembered. */
    val agreed: Boolean get() = account()?.ifBlank { null }?.let { kept.callNotice(it) == NOW } == true

    /** A yes to an older notice, on this phone: it said nothing of a shared screen, or not even of video. */
    val before: Boolean get() = kept.recordingConsent || account()?.ifBlank { null }?.let { kept.callNotice(it) in 1 until NOW } == true

    fun agree() { account()?.ifBlank { null }?.let { kept.agreed(it, NOW) } }

    companion object {
        const val NOW = 3
        const val CHANGED = "New since you agreed: silicons can now see your camera and your screen while you share them."
        const val RECORDED = "Every call is recorded and written down, so you can look up later what was said. Everyone who was on it can do that too. Video isn’t recorded."
        const val HEARD = "Silicon Ring keeps the recording, and Deepgram writes down what’s said. When a silicon is on the call, OpenAI hears it, and sees your camera or your screen while you share them."
    }
}

/**
 * What goes with each request that hands back a grant. [client] is which Beetle this is: Ring sees all of them as one.
 * "silicon_video" is this app's word that the carbon agreed to today's notice, so it is there with that yes and never without.
 */
class CallAsks(private val client: String, private val name: String, private val notice: CallNotice) {
    fun place(key: String, video: Boolean) = ask("key" to key, "video" to true.takeIf { video })
    fun answer(invitation: String?) = ask("invitation" to invitation)
    /** Its sound, again after a drop, or to [take] the call from the device that has it. */
    fun media(take: Boolean = false) = ask("take" to true.takeIf { take })

    private fun ask(vararg more: Pair<String, Any?>): JsonObject = json("client" to client, "name" to name, *more, "silicon_video" to true.takeIf { notice.agreed })
}
