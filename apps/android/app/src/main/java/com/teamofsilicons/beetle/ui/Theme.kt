package com.teamofsilicons.beetle.ui

import android.text.InputType
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputConnection
import androidx.compose.foundation.text.selection.LocalTextSelectionColors
import androidx.compose.foundation.text.selection.TextSelectionColors
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.InterceptPlatformTextInput
import androidx.compose.ui.platform.PlatformTextInputInterceptor
import androidx.compose.ui.platform.PlatformTextInputMethodRequest
import androidx.compose.ui.text.ExperimentalTextApi
import androidx.compose.ui.text.PlatformTextStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontVariation
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.LineHeightStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import com.teamofsilicons.beetle.R

/**
 * Silicon UI's tokens (ui.teamofsilicons.com, registry/foundation.css), as Beetle's web pages use
 * them (web/styles.css): a near-white base so what is in it carries the colour, flat colour only
 * (never a gradient), small radii drawn as squircles, Allo as the face and Phosphor for icons.
 */
object Ui {
    val background = Color(0xFFFFFFFF)
    /** The base: the chats, and what stands around a sheet of paper. */
    val canvas = Color(0xFFF8F8F8)
    val muted = Color(0xFFF1F1F1)
    val pressed = Color(0xFFE3E3E3)
    val ink = Color(0xFF1B1B1B)
    val soft = Color(0xFF353535)
    val secondary = Color(0xFF505050)
    val textMuted = Color(0xFF6B6B6B)
    val faint = Color(0xFFA4A4A4)
    val border = Color(0xFFE9E9E9)
    val borderSubtle = Color(0xFFF1F1F1)
    /** Around a sheet of paper, and a card on the base. */
    val edge = Color(0xFFE5E7EB)
    val borderStrong = Color(0xFFCDCDCD)
    val accent = Color(0xFF3460F0)
    val accentStrong = Color(0xFF2449C9)
    val accentSubtle = Color(0xFFEEF2FE)
    val primary = Color(0xFF181818)
    val success = Color(0xFF1F8A55)
    val warning = Color(0xFF9C6300)
    val danger = Color(0xFFC4321F)
    val scrim = Color(0x4D000000)
    val track = Color(0xFFDCDCDC)
    val otherBubble = Color(0xFFF0F0F2)

    /** A tone: its fill, the ink for words on its tint, and the tint (web/styles.css --tone-*). */
    data class Tone(val fill: Color, val ink: Color, val tint: Color)
    val blue = Tone(Color(0xFF0562EF), Color(0xFF074DB7), Color(0xFFE1ECFD))
    val violet = Tone(Color(0xFF7747FF), Color(0xFF5528CE), Color(0xFFEDE7FF))
    val green = Tone(Color(0xFF0DB879), Color(0xFF087C54), Color(0xFFDEF6EE))
    val amber = Tone(Color(0xFFF3AD20), Color(0xFF9C6300), Color(0xFFFDF2DB))
    val orange = Tone(Color(0xFFF48120), Color(0xFFAA4700), Color(0xFFFEEFE2))
    val coral = Tone(Color(0xFFF15F55), Color(0xFFB92C27), Color(0xFFFDE9E7))
    val rose = Tone(Color(0xFFED4E9D), Color(0xFFAE2570), Color(0xFFFDE6F1))
    /** In the order web/ui.js toneOf picks them. */
    val tones = listOf(blue, violet, green, orange, rose, amber, coral)

    // Corners: Silicon UI's small radii.
    val rDetail = 2.dp
    val rControl = 6.dp
    val rContainer = 8.dp
    val rOverlay = 12.dp
    /** What stands on the message box's row: the web's container corner where it draws squircles (web/tab/tab.css). */
    val rBox = 14.dp
    val bubble = 18.dp
    val bubbleTight = 5.dp
}

@OptIn(ExperimentalTextApi::class)
private fun allo(weight: Int) = Font(
    R.font.allo,
    weight = FontWeight(weight),
    variationSettings = FontVariation.Settings(FontVariation.weight(weight)),
)

val Allo = FontFamily(allo(400), allo(500), allo(600), allo(700))
val Phosphor = FontFamily(Font(R.font.phosphor))
val PhosphorFill = FontFamily(Font(R.font.phosphor_fill))

object Type {
    private val base = TextStyle(fontFamily = Allo, color = Ui.ink, letterSpacing = (-0.01).em)
    val body = base.copy(fontSize = 15.sp, lineHeight = 21.sp)
    val bubble = base.copy(fontSize = 16.sp, lineHeight = 22.sp)
    /** What is written in the message box: a line is as tall with an emoji or another script as with plain letters. */
    val field = bubble.copy(
        lineHeightStyle = LineHeightStyle(LineHeightStyle.Alignment.Center, LineHeightStyle.Trim.None),
        platformStyle = PlatformTextStyle(includeFontPadding = false),
    )
    val small = base.copy(fontSize = 13.sp, lineHeight = 18.sp, color = Ui.textMuted)
    val tiny = base.copy(fontSize = 11.sp, lineHeight = 14.sp, color = Ui.textMuted)
    val label = base.copy(fontSize = 15.sp, lineHeight = 20.sp, fontWeight = FontWeight(500))
    val title = base.copy(fontSize = 17.sp, lineHeight = 22.sp, fontWeight = FontWeight(600))
    val heading = base.copy(fontSize = 22.sp, lineHeight = 28.sp, fontWeight = FontWeight(600), letterSpacing = (-0.02).em)
    val display = base.copy(fontSize = 30.sp, lineHeight = 36.sp, fontWeight = FontWeight(700), letterSpacing = (-0.03).em)
    val mono = TextStyle(fontFamily = FontFamily.Monospace, fontSize = 13.sp, lineHeight = 18.sp, color = Ui.ink)
}

@Composable
fun BeetleTheme(content: @Composable () -> Unit) {
    val scheme = lightColorScheme(
        primary = Ui.accent,
        onPrimary = Color.White,
        primaryContainer = Ui.accentSubtle,
        onPrimaryContainer = Ui.accentStrong,
        secondary = Ui.primary,
        onSecondary = Color.White,
        background = Ui.background,
        onBackground = Ui.ink,
        surface = Ui.background,
        onSurface = Ui.ink,
        surfaceVariant = Ui.muted,
        onSurfaceVariant = Ui.secondary,
        surfaceContainerLowest = Ui.background,
        surfaceContainerLow = Ui.background,
        surfaceContainer = Ui.background,
        surfaceContainerHigh = Ui.background,
        surfaceContainerHighest = Ui.muted,
        outline = Ui.borderStrong,
        outlineVariant = Ui.border,
        error = Ui.danger,
        scrim = Ui.scrim,
    )
    val type = Typography(
        bodyLarge = Type.body, bodyMedium = Type.body, bodySmall = Type.small,
        titleLarge = Type.heading, titleMedium = Type.title, titleSmall = Type.label,
        labelLarge = Type.label, labelMedium = Type.small, labelSmall = Type.tiny,
        headlineSmall = Type.heading, headlineMedium = Type.display, headlineLarge = Type.display,
    )
    MaterialTheme(colorScheme = scheme, typography = type) {
        CompositionLocalProvider(
            LocalTextSelectionColors provides TextSelectionColors(handleColor = Ui.accent, backgroundColor = Ui.accent.copy(alpha = 0.25f)),
        ) { AsTyped(content) }
    }
}

/** Words stay as they were typed, in every box: the keyboard offers words, and changes none by itself. */
@OptIn(ExperimentalComposeUiApi::class)
@Composable
private fun AsTyped(content: @Composable () -> Unit) {
    val asTyped = remember {
        PlatformTextInputInterceptor { request, next ->
            next.startInputMethod(object : PlatformTextInputMethodRequest {
                override fun createInputConnection(outAttributes: EditorInfo): InputConnection =
                    request.createInputConnection(outAttributes).also { outAttributes.inputType = typedAs(outAttributes.inputType) }
            })
        }
    }
    InterceptPlatformTextInput(asTyped, content)
}

/** A box of plain words as a keyboard is told of it: as on a page that asks for no correcting. Without that,
 *  Android's own keyboards correct a box of several lines whatever it says. */
internal fun typedAs(type: Int): Int {
    if (type and InputType.TYPE_MASK_CLASS != InputType.TYPE_CLASS_TEXT) return type
    val t = type and InputType.TYPE_TEXT_FLAG_AUTO_CORRECT.inv()
    return if (t and InputType.TYPE_MASK_VARIATION == InputType.TYPE_TEXT_VARIATION_NORMAL) t or InputType.TYPE_TEXT_VARIATION_WEB_EDIT_TEXT else t
}
