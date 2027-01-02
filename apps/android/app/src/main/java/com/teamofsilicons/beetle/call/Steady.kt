package com.teamofsilicons.beetle.call

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import livekit.org.webrtc.VideoFrame
import livekit.org.webrtc.VideoProcessor
import livekit.org.webrtc.VideoSink

/**
 * Stands between this phone's screen and the room. Android hands over a picture only when something on the screen moves, and
 * whoever joins while nothing does would see nothing until it does. So the last one is sent again each second. It is kept
 * as plain pixels: a texture that is held back holds up the next.
 */
class Steady(private val scope: CoroutineScope, private val every: Long = 1_000) : VideoProcessor {
    private var sink: VideoSink? = null
    private var last: VideoFrame.I420Buffer? = null
    private var turned = 0
    private var at = 0L
    private var again: Job? = null

    @Synchronized override fun setSink(sink: VideoSink?) { this.sink = sink; if (sink == null) drop() }

    @Synchronized override fun onCapturerStarted(success: Boolean) {
        again?.cancel()
        if (success) again = scope.launch(Dispatchers.Default) { while (true) { delay(every / 4); repeat() } }
    }

    @Synchronized override fun onCapturerStopped() { again?.cancel(); drop() }

    @Synchronized override fun onFrameCaptured(frame: VideoFrame) {
        val plain = frame.buffer.toI420() ?: return
        last?.release()
        last = plain
        turned = frame.rotation
        send()
    }

    @Synchronized private fun repeat() { if (System.nanoTime() - at >= every * 1_000_000) send() }

    private fun send() {
        val (pixels, to) = (last ?: return) to (sink ?: return)
        at = System.nanoTime()
        pixels.retain()
        VideoFrame(pixels, turned, at).let { to.onFrame(it); it.release() }
    }

    private fun drop() { last?.release(); last = null }
}
