package com.teamofsilicons.beetle.phone

import com.teamofsilicons.beetle.data.Rule
import com.teamofsilicons.beetle.data.RuleWhen
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.time.Instant

class WifiRulesTest {
    private val now = Instant.parse("2026-12-08T09:00:00Z")
    private fun rule(id: String, network: String?, event: String? = null, paused: Boolean = false, firedAt: String? = null, kind: String = "wifi") =
        Rule(id = id, whenOf = RuleWhen(kind = kind, network = network, event = event), paused = paused, firedAt = firedAt)

    private fun fired(rules: List<Rule>, name: String, connected: Boolean) = wifiFires(rules, name, connected, now).map { it.id }

    @Test fun aRuleFiresForTheNetworkItNamesInAnyCaseAndByPartOfItsName() {
        val rules = listOf(rule("home", "home"), rule("office", "Office Guest"), rule("exact", "Home 5G"))
        assertEquals(listOf("home", "exact"), fired(rules, "Home 5G", connected = true))
        assertEquals(listOf("office"), fired(rules, "office guest 2", connected = true))
        assertEquals(emptyList<String>(), fired(rules, "Cafe", connected = true))
    }

    @Test fun joiningAndLeavingAreDifferentRules() {
        val rules = listOf(rule("in", "Home"), rule("out", "Home", event = "disconnect"))
        assertEquals(listOf("in"), fired(rules, "Home 5G", connected = true))
        assertEquals(listOf("out"), fired(rules, "Home 5G", connected = false))
    }

    @Test fun pausedOtherKindsAndNamelessRulesNeverFire() {
        // A Bluetooth rule names its device, not a network: a network of that name is not its business.
        val bluetooth = Rule(id = "car", whenOf = RuleWhen(kind = "bluetooth", device = "Home", network = "Home"))
        val rules = listOf(rule("paused", "Home", paused = true), bluetooth, rule("blank", " "), rule("none", null))
        assertEquals(emptyList<String>(), fired(rules, "Home", connected = true))
    }

    @Test fun aNetworkThatDropsAndComesBackDoesNotFireAgainForAFewMinutes() {
        val rules = listOf(
            rule("recent", "Home", firedAt = now.minusSeconds(20).toString()),
            rule("earlier", "Home", firedAt = now.minusSeconds(WIFI_QUIET_SECONDS + 1).toString()),
            rule("garbled", "Home", firedAt = "yesterday"),
        )
        assertEquals(listOf("earlier", "garbled"), fired(rules, "Home", connected = true))
    }

    @Test fun aNetworksNameIsReadWithoutAndroidsQuotes() {
        assertEquals("Home 5G", wifiName("\"Home 5G\""))
        assertEquals("AndroidWifi", wifiName("\"AndroidWifi\""))
        // A name that isn't text comes as hex, without quotes.
        assertEquals("48656c6c6f", wifiName("48656c6c6f"))
        assertNull(wifiName("<unknown ssid>"))
        assertNull(wifiName("\"\""))
        assertNull(wifiName(""))
        assertNull(wifiName(null))
    }

    @Test fun movingBetweenNetworksLeavesTheOneThenJoinsTheOther() {
        assertEquals(emptyList<Pair<String, Boolean>>(), wifiChanges("Home", "Home"))
        assertEquals(emptyList<Pair<String, Boolean>>(), wifiChanges(null, null))
        assertEquals(listOf("Home" to true), wifiChanges(null, "Home"))
        assertEquals(listOf("Home" to false), wifiChanges("Home", null))
        assertEquals(listOf("Home" to false, "Office" to true), wifiChanges("Home", "Office"))
    }
}
