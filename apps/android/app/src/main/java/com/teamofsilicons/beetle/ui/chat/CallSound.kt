package com.teamofsilicons.beetle.ui.chat

import android.content.Context
import android.media.MediaPlayer
import android.net.Uri
import android.os.PowerManager
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.ui.Told

/**
 * Plays the recording or the voicemail of an opened call, from anywhere in it, one of them at a time. It comes from
 * Beetle as it is heard, and goes on with the screen off, as a voice note does ([VoiceService]); a call ends it.
 */
class CallSound(private val context: Context) {
    /** Whose sound it is now: its path at Beetle. */
    var what by mutableStateOf<String?>(null)
        private set
    var playing by mutableStateOf(false)
        private set
    /** How far it is. */
    var at by mutableLongStateOf(0L)
        private set
    private var mp: MediaPlayer? = null
    private var ready = false

    fun toggle(path: String) = if (playing && what == path) pause() else play(path, if (what == path) at else 0)

    /** To another place in it, playing or not. */
    fun go(to: Long) {
        at = to
        if (ready) runCatching { mp?.seekTo(to, MediaPlayer.SEEK_CLOSEST) }
    }

    fun play(path: String, from: Long) {
        if (!playing) {
            Player.stop()
            if (!VoiceService.begin(recording = false, stop = ::pause, saying = "Playing a call’s recording")) return
            playing = true
        }
        if (what != path) drop()
        what = path
        go(from)
        if (mp == null) load(path) else if (ready) runCatching { mp?.start() }.onFailure { failed() }
    }

    fun pause() {
        if (!playing) return
        tick()
        playing = false
        if (ready) runCatching { mp?.pause() }
        VoiceService.finish(recording = false)
    }

    /** How far it is now, asked while it plays. */
    fun tick() { if (ready && playing) runCatching { mp?.currentPosition?.toLong() }.getOrNull()?.let { at = it } }

    fun close() { pause(); drop(); what = null }

    private fun load(path: String) {
        val url = Beetle.api.url(path)
        try {
            val p = MediaPlayer()
            mp = p
            p.setWakeMode(context, PowerManager.PARTIAL_WAKE_LOCK)
            p.setDataSource(context, Uri.parse(url), cookieFor(url))
            p.setOnPreparedListener {
                if (mp !== it) return@setOnPreparedListener
                ready = true
                runCatching { if (at > 0) it.seekTo(at, MediaPlayer.SEEK_CLOSEST); if (playing) it.start() }.onFailure { failed() }
            }
            p.setOnCompletionListener { if (mp === it) { pause(); go(0) } }
            p.setOnErrorListener { who, _, _ -> if (mp === who) failed(); true }
            p.prepareAsync()
        } catch (e: Exception) { failed() }
    }

    private fun failed() {
        close()
        Told.say("That can’t be played right now.")
    }

    private fun drop() {
        val was = mp
        mp = null
        ready = false
        at = 0
        runCatching { was?.release() }
    }
}
