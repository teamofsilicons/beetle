package com.teamofsilicons.beetle.conv

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Every shape another app's share comes in, and what Beetle makes of it. */
class ShareIntakeTest {
    private val send = ShareIntake.SEND
    private val many = ShareIntake.SEND_MULTIPLE
    private fun photo(n: Int) = "content://media/external/images/media/$n"

    @Test fun plainWords() {
        val r = ShareIntake.read(ShareAsk(send, "text/plain", text = "  See you at ten  "))!!
        assertEquals("See you at ten", r.text)
        assertTrue(r.files.isEmpty())
        assertNull(r.key)
    }

    @Test fun aLinkWithItsPageTitle() {
        val r = ShareIntake.read(ShareAsk(send, "text/plain", text = "https://example.com/a", subject = "A page"))!!
        assertEquals("A page\nhttps://example.com/a", r.text)
    }

    @Test fun aTitleAlreadyInTheWordsIsNotSaidTwice() {
        val r = ShareIntake.read(ShareAsk(send, "text/plain", text = "A page https://example.com/a", subject = "a page"))!!
        assertEquals("A page https://example.com/a", r.text)
    }

    @Test fun aMessageFromAnotherChatApp() {
        val r = ShareIntake.read(ShareAsk(send, "text/plain", text = "Running late, start without me"))!!
        assertEquals("Running late, start without me", r.text)
    }

    @Test fun onePhoto() {
        val r = ShareIntake.read(ShareAsk(send, "image/jpeg", streams = listOf(photo(1))))!!
        assertNull(r.text)
        assertEquals(listOf(photo(1)), r.files)
    }

    @Test fun manyPhotosAllCome() {
        val all = (1..37).map(::photo)
        val r = ShareIntake.read(ShareAsk(many, "image/*", streams = all))!!
        assertEquals(all, r.files)
    }

    @Test fun aMixOfKinds() {
        val files = listOf(photo(1), "content://com.android.providers.downloads.documents/document/7", "content://media/external/video/media/3")
        val r = ShareIntake.read(ShareAsk(many, "*/*", streams = files))!!
        assertEquals(files, r.files)
    }

    @Test fun wordsAndAFileTogetherBothCome() {
        val r = ShareIntake.read(ShareAsk(send, "image/png", text = "Look at this", streams = listOf(photo(2))))!!
        assertEquals("Look at this", r.text)
        assertEquals(listOf(photo(2)), r.files)
    }

    @Test fun aFilesTitleIsNotWords() {
        val r = ShareIntake.read(ShareAsk(send, "application/pdf", subject = "report.pdf", streams = listOf("content://files/report.pdf")))!!
        assertNull(r.text)
    }

    @Test fun theSameFileAsStreamAndOnTheClipboardComesOnce() {
        val r = ShareIntake.read(ShareAsk(many, "image/*", streams = listOf(photo(1), photo(2)), clip = listOf(photo(1), photo(2), photo(3))))!!
        assertEquals(listOf(photo(1), photo(2), photo(3)), r.files)
    }

    @Test fun onlyOnTheClipboard() {
        val r = ShareIntake.read(ShareAsk(send, "image/*", clip = listOf(photo(9)), clipText = listOf("caption")))!!
        assertEquals(listOf(photo(9)), r.files)
        assertEquals("caption", r.text)
    }

    @Test fun aLinksPreviewPictureIsNotSent() {
        // Chrome shares a page as words, with the page's icon on the clipboard for the share sheet to draw.
        val r = ShareIntake.read(ShareAsk(send, "text/plain", text = "https://example.com/", subject = "Example Domain", clip = listOf("content://com.android.chrome.FileProvider/images/favicon.png"), clipText = listOf("https://example.com/")))!!
        assertTrue(r.files.isEmpty())
        assertEquals("Example Domain\nhttps://example.com/", r.text)
    }

    @Test fun aTextFileOnTheClipboardAloneStillComes() {
        val r = ShareIntake.read(ShareAsk(send, "text/plain", clip = listOf("content://files/notes.txt")))!!
        assertEquals(listOf("content://files/notes.txt"), r.files)
    }

    @Test fun aFilesOwnAddressAsWordsSaysNothing() {
        val r = ShareIntake.read(ShareAsk(send, "image/*", text = photo(4), streams = listOf(photo(4))))!!
        assertNull(r.text)
    }

    @Test fun aWebAddressAsAStreamIsNotAFile() {
        assertNull(ShareIntake.read(ShareAsk(send, "image/*", streams = listOf("https://example.com/a.png"))))
    }

    @Test fun aSingleSendWithAListStillComes() {
        // Sharing.describe falls back to the list when a SEND carries one; here it is simply all of them.
        val r = ShareIntake.read(ShareAsk(send, "application/pdf", streams = listOf("content://a/1", "content://a/2")))!!
        assertEquals(2, r.files.size)
    }

    @Test fun theShareSheetsChatRowNamesTheChat() {
        val r = ShareIntake.read(ShareAsk(send, "text/plain", text = "hi", shortcut = "chat:s:pebble"))!!
        assertEquals("s:pebble", r.key)
        assertNull(ShareIntake.read(ShareAsk(send, "text/plain", text = "hi", shortcut = "ask"))!!.key)
    }

    @Test fun broughtBackFromRecentsIsNotSharedAgain() {
        assertNull(ShareIntake.read(ShareAsk(send, "image/jpeg", streams = listOf(photo(1)), fromHistory = true)))
    }

    @Test fun notAShareOrAnEmptyOne() {
        assertNull(ShareIntake.read(ShareAsk("android.intent.action.MAIN", text = "x")))
        assertNull(ShareIntake.read(ShareAsk(null)))
        assertNull(ShareIntake.read(ShareAsk(send, "text/plain", text = "   ")))
        assertNull(ShareIntake.read(ShareAsk(many, "*/*")))
    }

    @Test fun veryLongWordsAreCutToFitAMessage() {
        val r = ShareIntake.read(ShareAsk(send, "text/plain", text = "x".repeat(60_000)))!!
        assertEquals(ShareIntake.MAX_TEXT, r.text!!.length)
    }

    @Test fun blankExtraFallsBackToClipCaptionsForACarbon() {
        val r = ShareIntake.read(ShareAsk(many, "image/*", text = " ", clip = listOf(photo(1), photo(2)),
            clipText = listOf("One", "One", "", "Two"), shortcut = "chat:c:friends"))!!
        assertEquals("One\nTwo", r.text)
        assertEquals("c:friends", r.key)
        assertEquals(2, r.files.size)
    }

    @Test fun anAppCannotMakeBeetleReadAnArbitraryPath() {
        val path = "file:///data/data/com.teamofsilicons.beetle/shared_prefs/private.xml"
        assertNull(ShareIntake.read(ShareAsk(send, "*/*", streams = listOf(path))))
        assertEquals(listOf(photo(1)), ShareIntake.read(ShareAsk(many, "*/*", clip = listOf(path, photo(1))))!!.files)
    }

    @Test fun summaries() {
        assertEquals("Photo", ShareIntake.summary(listOf("image")))
        assertEquals("3 photos", ShareIntake.summary(listOf("image", "gif", "image")))
        assertEquals("A photo and 2 files", ShareIntake.summary(listOf("image", "file", "audio")))
        assertEquals("2 photos, a video and a file", ShareIntake.summary(listOf("image", "image", "video", "file")))
        assertEquals("", ShareIntake.summary(emptyList()))
    }
}
