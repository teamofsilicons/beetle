package com.teamofsilicons.beetle.ui

import android.text.InputType
import org.junit.Assert.assertEquals
import org.junit.Test

/** What a keyboard is told of a box: the words stay as they are typed. */
class AsTypedTest {
    private val correct = InputType.TYPE_TEXT_FLAG_AUTO_CORRECT
    private val lines = InputType.TYPE_TEXT_FLAG_MULTI_LINE or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES

    @Test fun `plain words are not corrected`() =
        assertEquals(InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_WEB_EDIT_TEXT or lines, typedAs(InputType.TYPE_CLASS_TEXT or lines or correct))

    @Test fun `an address or a password stays one`() {
        for (kind in listOf(InputType.TYPE_TEXT_VARIATION_PASSWORD, InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS, InputType.TYPE_TEXT_VARIATION_URI))
            assertEquals(InputType.TYPE_CLASS_TEXT or kind, typedAs(InputType.TYPE_CLASS_TEXT or kind or correct))
    }

    @Test fun `numbers are left alone`() = assertEquals(InputType.TYPE_CLASS_NUMBER, typedAs(InputType.TYPE_CLASS_NUMBER))
}
