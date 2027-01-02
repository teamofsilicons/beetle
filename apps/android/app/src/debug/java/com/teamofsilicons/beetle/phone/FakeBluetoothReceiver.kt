package com.teamofsilicons.beetle.phone

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.teamofsilicons.beetle.Beetle

/**
 * Debug builds only: stands in for a Bluetooth device connecting or disconnecting, which nothing
 * but the system can announce (BluetoothReceiver takes the real ones). Only the shell may send it:
 *   adb shell am broadcast -n com.teamofsilicons.beetle.debug/com.teamofsilicons.beetle.phone.FakeBluetoothReceiver \
 *     --es name "Honda HR-V" --ez connected true
 */
class FakeBluetoothReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val name = intent.getStringExtra("name")?.takeIf { it.isNotBlank() } ?: return
        val connected = intent.getBooleanExtra("connected", true)
        for (s in Beetle.accounts.all.value.filter { s -> s.signedIn && s.inside { s.phone.watchesBluetooth && s.phone.bluetooth() } }) later(s) { s.phone.onBluetooth(name, connected) }
    }
}
