package com.teamofsilicons.beetle.ui

import androidx.compose.animation.AnimatedVisibilityScope
import androidx.compose.animation.ExperimentalSharedTransitionApi
import androidx.compose.animation.SharedTransitionScope
import androidx.compose.runtime.Composable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier

/**
 * Moving between pages: a face tapped in the list flies to the chat's top bar (and back, following
 * the thumb when going back by gesture). Outside the app's pages (a bubble, the Ask sheet) faces
 * just sit where they are.
 */
@OptIn(ExperimentalSharedTransitionApi::class)
val LocalShared = staticCompositionLocalOf<SharedTransitionScope?> { null }
val LocalPage = staticCompositionLocalOf<AnimatedVisibilityScope?> { null }

@OptIn(ExperimentalSharedTransitionApi::class)
@Composable
fun Modifier.sharedFace(key: String): Modifier {
    val shared = LocalShared.current ?: return this
    val page = LocalPage.current ?: return this
    return with(shared) { this@sharedFace.sharedElement(rememberSharedContentState("face:$key"), page) }
}
