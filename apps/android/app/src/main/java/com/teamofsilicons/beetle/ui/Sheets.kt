package com.teamofsilicons.beetle.ui

import androidx.activity.compose.LocalActivity
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.PointerEventType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.data.Gif
import com.teamofsilicons.beetle.data.arr
import com.teamofsilicons.beetle.data.decode
import com.teamofsilicons.beetle.net.Api
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.json.jsonObject

/** Touches in here count as touches of the app: a sheet and a dialog are windows of their own, which its activities don't hear of. */
fun Modifier.touches(): Modifier = pointerInput(Unit) {
    awaitPointerEventScope { while (true) if (awaitPointerEvent(PointerEventPass.Initial).type == PointerEventType.Press) Beetle.here.touch() }
}

/**
 * A sheet from the bottom: Beetle's white, squircle top corners, a small grey handle. Where one question follows
 * another, [about] is what this one asks about: the next comes up as a sheet of its own.
 */
@Composable
fun Sheet(onDismiss: () -> Unit, title: String? = null, about: Any? = null, content: @Composable ColumnScope.() -> Unit) = key(about) { OneSheet(onDismiss, title, content) }

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun OneSheet(onDismiss: () -> Unit, title: String?, content: @Composable ColumnScope.() -> Unit) {
    val state = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val here = rememberCoroutineScope()
    val activity = LocalActivity.current
    ModalBottomSheet(
        // Swiped down but kept, as while it is busy: it comes back up. Down, it would still take every touch.
        onDismissRequest = { onDismiss(); here.launch { delay(600); if (activity?.isFinishing != true) state.show() } },
        modifier = Modifier.touches(),
        sheetState = state,
        shape = Shapes.sheet,
        containerColor = Ui.background,
        scrimColor = Ui.scrim,
        dragHandle = { Box(Modifier.padding(top = 8.dp, bottom = 6.dp).size(36.dp, 4.dp).clip(CircleShape).background(Ui.border)) },
    ) {
        Column(Modifier.fillMaxWidth().navigationBarsPadding().padding(bottom = 12.dp)) {
            if (title != null) Text(title, style = Type.title, modifier = Modifier.padding(horizontal = 20.dp, vertical = 8.dp))
            content()
        }
    }
}

@Composable
fun SheetItem(icon: String, title: String, detail: String? = null, danger: Boolean = false, onClick: () -> Unit) {
    Row(Modifier.fillMaxWidth().clickable(onClick = onClick).padding(horizontal = 20.dp, vertical = 13.dp), verticalAlignment = Alignment.CenterVertically) {
        PhIcon(icon, size = 22.dp, tint = if (danger) Ui.danger else Ui.ink)
        Spacer(Modifier.width(16.dp))
        Column(Modifier.weight(1f)) {
            Text(title, style = Type.body.copy(color = if (danger) Ui.danger else Ui.ink))
            if (detail != null) Text(detail, style = Type.small)
        }
    }
}

/** GIFs from GIPHY, by way of Silicon DM: what is trending, or what fits the words. */
@Composable
internal fun ColumnScope.GifPane(start: String = "", onPick: (Gif) -> Unit) {
    var q by remember { mutableStateOf(start) }
    var items by remember { mutableStateOf<List<Gif>>(emptyList()) }
    var problem by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(q) {
        delay(if (q.isEmpty()) 0 else 300)
        try {
            val r = Beetle.api.get("/api/gifs" + if (q.isBlank()) "" else "?q=${Api.enc(q)}").jsonObject
            items = r.arr("items")?.map { it.decode<Gif>() } ?: emptyList()
            problem = null
        } catch (e: com.teamofsilicons.beetle.net.ApiError) {
            problem = e.saying
        }
    }
    Field(q, { q = it }, "Search GIFs", icon = Ph.MagnifyingGlass, modifier = Modifier.padding(horizontal = 14.dp).padding(bottom = 8.dp))
    if (problem != null) Text(problem!!, style = Type.small, modifier = Modifier.padding(20.dp))
    LazyVerticalGrid(GridCells.Fixed(2), Modifier.fillMaxWidth().weight(1f).padding(horizontal = 12.dp), horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        items(items, key = { it.providerId + it.url }) { g ->
            AsyncImage(
                model = g.previewUrl ?: g.url, contentDescription = g.title, contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxWidth().aspectRatio(1.3f).clip(Shapes.container).background(Ui.muted).clickable { onPick(g) },
            )
        }
    }
    Text("Powered by GIPHY", style = Type.tiny, modifier = Modifier.fillMaxWidth().padding(top = 8.dp), textAlign = TextAlign.Center)
}

/** The usual ones: what the emoji picker offers when Beetle's full list can't be had (ui/EmojiPicker.kt). */
internal val USUAL_EMOJI = listOf(
    "😀", "😂", "🥹", "😊", "😍", "🥰", "😘", "😎", "🤩", "🥳", "🙂", "😉", "😌", "🤔", "🤨", "😐", "😏", "🙄", "😬", "😮‍💨",
    "😴", "🤤", "😪", "😷", "🤒", "🤯", "😱", "😳", "🥺", "😢", "😭", "😤", "😡", "🤬", "😈", "💀", "🤡", "👻", "👽", "🤖",
    "👍", "👎", "👌", "✌️", "🤞", "🤟", "🤙", "👋", "👏", "🙌", "🙏", "💪", "🫶", "🤝", "✍️", "👀", "🧠", "🫡", "🤷", "🤦",
    "❤️", "🧡", "💛", "💚", "💙", "💜", "🖤", "🤍", "💔", "❤️‍🔥", "💯", "✨", "🔥", "⭐", "🌟", "⚡", "💥", "🎉", "🎊", "🎈",
    "☀️", "🌙", "🌈", "☁️", "🌧️", "❄️", "🌊", "🌸", "🌻", "🍀", "🐞", "🪲", "🐝", "🦋", "🐶", "🐱", "🦊", "🐼", "🐸", "🐢",
    "☕", "🍵", "🍕", "🍔", "🍟", "🌮", "🍣", "🍜", "🍩", "🍪", "🎂", "🍎", "🥑", "🍫", "🍿", "🥂", "🍻", "🧋", "🥤", "🍷",
    "✅", "❌", "⚠️", "❓", "❗", "💡", "📌", "📎", "📝", "📅", "⏰", "📍", "🏠", "🏢", "🚗", "✈️", "🚀", "💻", "📱", "🎧",
)

/** The one question before the system's own: whether to be told when someone writes. */
@Composable
fun NotifyAskSheet(onYes: () -> Unit, onNo: () -> Unit) =
    AskSheet(PhFill.BellRinging, "Get notified?", "When silicons or carbons message or call you, even with Beetle closed.", "Notify me", onYes, onNo, fill = true)

/** Beetle's own question before Android's: what it is for, then yes or not now. */
@Composable
fun AskSheet(icon: String, title: String, text: String, yes: String, onYes: () -> Unit, onNo: () -> Unit, fill: Boolean = false) {
    Sheet(onNo) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 24.dp, vertical = 8.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Box(Modifier.size(56.dp).clip(Shapes.overlay).background(Ui.accentSubtle), contentAlignment = Alignment.Center) {
                PhIcon(icon, size = 28.dp, tint = Ui.accent, fill = fill)
            }
            Spacer(Modifier.height(14.dp))
            Text(title, style = Type.heading, textAlign = TextAlign.Center)
            Spacer(Modifier.height(6.dp))
            Text(text, style = Type.body.copy(color = Ui.secondary), textAlign = TextAlign.Center)
            Spacer(Modifier.height(20.dp))
            Button(yes, onYes, Modifier.fillMaxWidth(), look = Look.Accent, big = true)
            Spacer(Modifier.height(6.dp))
            Button("Not now", onNo, Modifier.fillMaxWidth(), look = Look.Ghost)
        }
    }
}
