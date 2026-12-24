package com.teamofsilicons.beetle.ask

import android.app.StatusBarManager
import android.app.role.RoleManager
import android.content.ComponentName
import android.content.Context
import android.graphics.drawable.Icon
import android.os.Build
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.R
import com.teamofsilicons.beetle.data.RailItem

/**
 * "Ask": a silicon summoned from anywhere on the phone (the assistant gesture, text selected in any
 * app, the Quick Settings tile, the launcher's shortcut) into a sheet over whatever is open.
 */
object Ask {
    /** The silicons the carbon can ask: theirs and those shared with them, newest chat first (not one that was never deployed). */
    fun silicons(): List<RailItem> = Beetle.repo.rail.value.items.filter { it.isSilicon && !it.unfinished }

    /** Who answers: the one the carbon picked, else the silicon they talked to last. */
    fun defaultSilicon(): RailItem? {
        val all = silicons()
        val picked = Beetle.prefs.askKey
        return all.firstOrNull { it.key == picked } ?: all.firstOrNull()
    }

    /** The name to show before the list is loaded (the tile, the shortcut). */
    fun defaultName(): String? = defaultSilicon()?.title ?: Beetle.prefs.askName

    fun pick(item: RailItem) {
        Beetle.prefs.askKey = item.key
        Beetle.prefs.askName = item.title
    }

    /** Beetle answers the phone's assistant gesture (long-press power or home). */
    fun isAssistant(context: Context): Boolean {
        if (Build.VERSION.SDK_INT < 29) return false
        val roles = context.getSystemService(RoleManager::class.java) ?: return false
        return roles.isRoleAvailable(RoleManager.ROLE_ASSISTANT) && roles.isRoleHeld(RoleManager.ROLE_ASSISTANT)
    }

    /** Asks the system to put the "Ask" tile in Quick Settings (Android 13+ shows its own prompt). */
    fun addTile(context: Context, done: (Boolean) -> Unit) {
        if (Build.VERSION.SDK_INT < 33) { done(false); return }
        val bar = context.getSystemService(StatusBarManager::class.java) ?: run { done(false); return }
        val label = defaultName()?.let { "Ask $it" } ?: "Ask"
        bar.requestAddTileService(
            ComponentName(context, AskTile::class.java), label, Icon.createWithResource(context, R.drawable.ic_ask),
            context.mainExecutor,
        ) { result -> done(result == StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_ADDED || result == StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_ALREADY_ADDED) }
    }
}
