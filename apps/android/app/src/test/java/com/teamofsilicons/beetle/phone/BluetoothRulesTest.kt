package com.teamofsilicons.beetle.phone

import com.teamofsilicons.beetle.data.Rule
import com.teamofsilicons.beetle.data.RuleWhen
import org.junit.Assert.assertEquals
import org.junit.Test
import java.time.Instant

class BluetoothRulesTest {
    private val now = Instant.parse("2026-12-08T09:00:00Z")
    private fun rule(id: String, device: String?, event: String? = null, paused: Boolean = false, firedAt: String? = null, kind: String = "bluetooth") =
        Rule(id = id, whenOf = RuleWhen(kind = kind, device = device, event = event), paused = paused, firedAt = firedAt)

    private fun fired(rules: List<Rule>, name: String, connected: Boolean) = bluetoothFires(rules, name, connected, now).map { it.id }

    @Test fun aRuleFiresForTheDeviceItNamesInAnyCaseAndByPartOfItsName() {
        val rules = listOf(rule("car", "honda"), rule("buds", "Pixel Buds"), rule("exact", "Honda HR-V"))
        assertEquals(listOf("car", "exact"), fired(rules, "Honda HR-V", connected = true))
        assertEquals(listOf("buds"), fired(rules, "Pixel Buds Pro", connected = true))
        assertEquals(emptyList<String>(), fired(rules, "Galaxy Watch", connected = true))
    }

    @Test fun connectingAndDisconnectingAreDifferentRules() {
        val rules = listOf(rule("in", "Car"), rule("out", "Car", event = "disconnect"))
        assertEquals(listOf("in"), fired(rules, "My Car", connected = true))
        assertEquals(listOf("out"), fired(rules, "My Car", connected = false))
    }

    @Test fun pausedOtherKindsAndNamelessRulesNeverFire() {
        val rules = listOf(rule("paused", "Car", paused = true), rule("place", "Car", kind = "place"), rule("blank", " "), rule("none", null))
        assertEquals(emptyList<String>(), fired(rules, "Car", connected = true))
    }

    @Test fun aRuleThatJustFiredWaitsAFewMinutes() {
        val rules = listOf(
            rule("recent", "Car", firedAt = now.minusSeconds(60).toString()),
            rule("earlier", "Car", firedAt = now.minusSeconds(BLUETOOTH_QUIET_SECONDS + 1).toString()),
            rule("garbled", "Car", firedAt = "yesterday"),
        )
        assertEquals(listOf("earlier", "garbled"), fired(rules, "Car", connected = true))
    }
}
