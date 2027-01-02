package com.teamofsilicons.beetle.widget

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.os.Build
import android.util.Log
import androidx.core.content.res.ResourcesCompat
import androidx.compose.ui.graphics.Color
import androidx.core.graphics.createBitmap
import androidx.glance.unit.ColorProvider
import androidx.glance.appwidget.GlanceAppWidgetManager
import androidx.glance.appwidget.updateAll
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.BuildConfig
import com.teamofsilicons.beetle.R
import kotlinx.coroutines.launch

/** One of the app's colours, as a widget takes it. */
fun c(color: Color): ColorProvider = ColorProvider(color)

/**
 * Beetle on the home screen: the widgets silicons make (SiliconWidgets). Android tells each placed
 * widget apart, so one kind is enough: every copy on the home screen is a spot of its own.
 */
object Widgets {
    /** Redraws them all (after sign-in, or sign-out, which forgets what they showed). */
    suspend fun refresh(context: Context) {
        SiliconWidgets.bump()
        redraw { SiliconHomeWidget().updateAll(context) }
    }

    /**
     * Android 15's widget picker shows a widget as it will look (generated previews). Android limits
     * how often these may be set, so once per version of the app.
     */
    fun publishPreviews(context: Context) {
        val mark = BuildConfig.VERSION_CODE * 100 + PREVIEWS
        if (Build.VERSION.SDK_INT < 35 || Beetle.prefs.widgetPreviews == mark) return
        Beetle.always.launch {
            val m = GlanceAppWidgetManager(context)
            val results = runCatching {
                listOf(m.setWidgetPreviews(SiliconWidgetReceiver::class))
            }.onFailure { Log.i("BeetleWidgets", "Previews not set", it) }.getOrNull() ?: return@launch
            // Android allows only a few a day: a refusal is tried again next time Beetle starts.
            if (results.all { it == GlanceAppWidgetManager.SET_WIDGET_PREVIEWS_RESULT_SUCCESS }) Beetle.prefs.widgetPreviews = mark
            else Log.i("BeetleWidgets", "Previews refused for now: $results")
        }
    }

    /** Bumped when the previews' look changes, so phones get the new ones. */
    private const val PREVIEWS = 6

    private suspend fun redraw(block: suspend () -> Unit) {
        runCatching { block() }.onFailure { Log.w("BeetleWidgets", "Could not redraw", it) }
    }

    // ---------- drawing ----------

    /** A Phosphor icon as a bitmap: a widget can't use the app's fonts, so it gets them drawn. */
    fun glyph(context: Context, icon: String, px: Int, color: Int, fill: Boolean = false): Bitmap {
        val face = ResourcesCompat.getFont(context, if (fill) R.font.phosphor_fill else R.font.phosphor)
        val b = createBitmap(px, px)
        val p = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            typeface = face
            textSize = px.toFloat()
            this.color = color
            textAlign = Paint.Align.CENTER
        }
        val fm = p.fontMetrics
        Canvas(b).drawText(icon, px / 2f, px / 2f - (fm.ascent + fm.descent) / 2f, p)
        return b
    }
}
