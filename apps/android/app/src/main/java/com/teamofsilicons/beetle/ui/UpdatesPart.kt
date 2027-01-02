package com.teamofsilicons.beetle.ui

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.BuildConfig
import com.teamofsilicons.beetle.ui.chat.Links

/** "Updates and apps" in Settings: which Beetle this is, and Beetle for their other devices. */
@Composable
fun UpdatesPart() {
    val context = LocalContext.current
    Column {
        SectionLabel("About")
        Card { ListRow("Beetle for Android", detail = "Version ${BuildConfig.VERSION_NAME} · ${Beetle.api.base.removePrefix("https://")}", icon = Ph.BugBeetle, divider = false) }
        Spacer(Modifier.height(18.dp))
        Card { ListRow("Beetle for other devices", detail = "iPhone, iPad, Mac and Windows", icon = Ph.Devices, chevron = true, divider = false) { Links.open(context, "${Beetle.api.base}/#/settings/updates") } }
    }
}
