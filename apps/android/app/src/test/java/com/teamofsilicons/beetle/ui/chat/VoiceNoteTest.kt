package com.teamofsilicons.beetle.ui.chat

import android.app.NotificationManager
import android.media.AudioManager
import com.teamofsilicons.beetle.data.DraftSync
import com.teamofsilicons.beetle.feel.voiceCue
import org.junit.Assert.*
import org.junit.Test
import java.io.File

class VoiceNoteTest {
    @Test fun startAndFinishCanBeToldApartByEitherSoundOrTouch() {
        val mode = AudioManager.RINGER_MODE_NORMAL
        val all = NotificationManager.INTERRUPTION_FILTER_ALL
        val start = voiceCue(true, mode, all)!!
        val end = voiceCue(false, mode, all)!!
        assertNotNull(start.tone)
        assertNotNull(end.tone)
        assertNotEquals(start.tone, end.tone)
        assertEquals(1, start.pulses.size / 2)
        assertEquals(2, end.pulses.size / 2)
    }

    @Test fun voiceCuesRespectVibrateSilentAndDoNotDisturb() {
        val all = NotificationManager.INTERRUPTION_FILTER_ALL
        for (start in listOf(false, true)) {
            val vibration = voiceCue(start, AudioManager.RINGER_MODE_VIBRATE, all)!!
            assertNull(vibration.tone)
            assertTrue(vibration.pulses.any { it > 0 })
            assertNull(voiceCue(start, AudioManager.RINGER_MODE_SILENT, all))
            assertNull(voiceCue(start, AudioManager.RINGER_MODE_NORMAL, NotificationManager.INTERRUPTION_FILTER_PRIORITY))
            assertNull(voiceCue(start, AudioManager.RINGER_MODE_NORMAL, NotificationManager.INTERRUPTION_FILTER_NONE))
        }
    }

    @Test fun longNotesRetainDurationEvenWhenRecoveredFromAnInterruptedRecording() {
        val file = File.createTempFile("voice", ".aac")
        try {
            val hour = 3_600_000L
            java.io.RandomAccessFile(file, "rw").use { it.setLength(hour * 8) } // AAC at 64 kbps.
            val recovered = DraftSync.voice(file, 0)
            assertTrue(recovered.voice)
            assertEquals(file.path, recovered.local)
            assertEquals(hour, recovered.duration)
            assertEquals(48 * hour, DraftSync.voice(file, 48 * hour).duration)
        } finally {
            file.delete()
        }
    }
}
