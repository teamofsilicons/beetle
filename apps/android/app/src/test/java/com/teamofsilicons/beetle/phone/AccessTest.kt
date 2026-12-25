package com.teamofsilicons.beetle.phone

import com.teamofsilicons.beetle.data.Device
import com.teamofsilicons.beetle.data.PhoneCap
import com.teamofsilicons.beetle.data.PhoneSilicon
import com.teamofsilicons.beetle.data.PhoneState
import com.teamofsilicons.beetle.data.json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class AccessTest {
    private val all = PhoneCan(notify = true, location = "always", precise = true, bluetooth = true, exactAlarms = true)
    private val none = PhoneCan()

    // ---------- what is sent ----------

    @Test fun aPartIsAllowedOnThisPhoneByItsId() {
        assertEquals(json("photos" to "yes", "from" to "phone-1", "target" to "ref1"), accessBody("photos", "yes", "phone-1", "ref1", null))
        // Beetle has not said what it calls this phone yet: its id is enough.
        assertEquals(json("photos" to "yes", "from" to "phone-1"), accessBody("photos", "yes", "phone-1", null, null))
    }

    /** The part "device" (torch, ringer, brightness) once shared its name with the phone's id: the part has to get through. */
    @Test fun thePartCalledDeviceIsNotOverwrittenByThePhonesId() {
        assertEquals(json("device" to "yes", "from" to "phone-1", "target" to "ref1"), accessBody("device", "yes", "phone-1", "ref1", null))
        assertEquals(json("device" to "no", "target" to "ref2"), accessBody("device", "no", null, "ref1", "ref2"))
        // Said of all their devices, not from one: as the other parts are.
        assertEquals(json("device" to "ask"), accessBody("device", "ask", null, "ref1", null))
    }

    @Test fun anAnswerAboutTheOtherPhoneOfThisSignInIsNotTakenForThisOne() {
        fun state(here: String?, vararg ids: String) = PhoneState(devices = ids.map { Device(id = it, here = it == here) })
        assertTrue(aboutHere(state("a", "a", "b"), "a"))
        assertFalse(aboutHere(state("b", "a", "b"), "a"))
        assertFalse(aboutHere(state(null, "a", "b"), "a"))
        // Not known yet which one this is: with one phone there is no doubt, and an older Beetle names none.
        assertTrue(aboutHere(state("a", "a"), null))
        assertFalse(aboutHere(state("a", "a", "b"), null))
        assertTrue(aboutHere(PhoneState(), null))
    }

    /** A silicon that asks for more meanwhile keeps the same request: the yes was to what the notification or the sheet showed. */
    @Test fun aYesCoversThePartsThatWereShownAndNoMore() {
        assertEquals(json("answer" to "allow", "from" to "phone-1", "caps" to listOf("location")), answerBody("allow", "phone-1", listOf("location")))
        // Not known what was shown (a notification from before): Beetle takes what the request holds, as ever.
        assertEquals(json("answer" to "later", "from" to "phone-1"), answerBody("later", "phone-1", null))
        assertEquals(json("answer" to "allow", "from" to "phone-1"), answerBody("allow", "phone-1", emptyList()))
    }

    @Test fun whatDidNotGetThereGoesBackToWhatBeetleLastSaid() {
        val scout = PhoneSilicon(handle = "scout", access = mapOf("location" to "yes", "wifi" to "yes"))
        val mac = Device(id = "mac", computer = true, access = mapOf("scout" to mapOf("terminal" to "yes")), marks = mapOf("scout" to mapOf("terminal" to "yes")))
        val said = PhoneState(silicons = listOf(scout), caps = listOf(PhoneCap(id = "location")), devices = listOf(mac), push = false)
        // Two taken back with no connection, and something else that came meanwhile.
        val one = said.copy(silicons = listOf(scout.copy(access = scout.access + ("location" to "no"))))
        val two = one.copy(silicons = one.silicons.map { it.copy(access = it.access + ("wifi" to "no")) }, caps = listOf(PhoneCap(id = "location", mode = "off")), devices = listOf(saidOn(mac, "scout", "terminal", "no")), push = true)
        assertEquals(said.copy(push = true), undone(two, said))
    }

    // ---------- words ----------

    @Test fun partsAreListedInBeetlesOrderWithAnAndBeforeTheLast() {
        assertEquals("Location", capWords(listOf("location")))
        assertEquals("Location and Triggers", capWords(listOf("triggers", "location")))
        assertEquals("Notifications, Wi-Fi and Widgets", capWords(listOf("widgets", "wifi", "notify", "wifi")))
        assertEquals("", capWords(emptyList()))
    }

    @Test fun aPartIsNamedAsBeetleNamesItElseAsThePhoneDoes() {
        assertEquals("Wi-Fi", capLabel("wifi"))
        assertEquals("Reminders", capLabel("triggers", listOf(PhoneCap(id = "triggers", label = "Reminders"))))
        assertEquals("Triggers", capLabel("triggers", listOf(PhoneCap(id = "triggers", label = ""))))
        // A part a newer Beetle knows and this app doesn't.
        assertEquals("Camera", capLabel("camera"))
    }

    private fun silicon(name: String, mark: String?) = PhoneSilicon(handle = name.lowercase(), name = name, access = if (mark == null) emptyMap() else mapOf("location" to mark))

    @Test fun whoHasAPartSaysItInAFewWords() {
        val list = PhoneCap(id = "location", mode = "list")
        assertEquals("Nobody yet", whoHas(list, listOf(silicon("Scout", "ask"), silicon("Mira", "no"), silicon("Old", null))))
        assertEquals("Scout", whoHas(list, listOf(silicon("Scout", "yes"), silicon("Mira", "ask"))))
        assertEquals("Scout, Mira", whoHas(list, listOf(silicon("Scout", "yes"), silicon("Mira", "yes"))))
        assertEquals("Scout, Mira and 2 more", whoHas(list, listOf("Scout", "Mira", "Ada", "Bo").map { silicon(it, "yes") }))
        val open = list.copy(mode = "all")
        assertEquals("Everyone", whoHas(open, listOf(silicon("Scout", "ask"), silicon("Mira", "yes"))))
        assertEquals("Everyone but Mira", whoHas(open, listOf(silicon("Scout", "ask"), silicon("Mira", "no"))))
        assertEquals("Everyone but 3", whoHas(open, listOf("Scout", "Mira", "Ada").map { silicon(it, "no") }))
        assertEquals("Off", whoHas(list.copy(mode = "off"), listOf(silicon("Scout", "yes"))))
    }

    @Test fun aSiliconMayUseAPartOnItsListOrOpenToAllUnlessBlockedOrOff() {
        assertTrue(may("list", "yes"))
        assertFalse(may("list", "ask"))
        assertFalse(may("list", null))
        assertFalse(may("list", "no"))
        assertTrue(may("all", "ask"))
        assertTrue(may("all", null))
        assertFalse(may("all", "no"))
        assertFalse(may("off", "yes"))
    }

    @Test fun whatASiliconHasSaysItInAFewWords() {
        val caps = listOf(PhoneCap(id = "notify", label = "Notifications"), PhoneCap(id = "location", label = "Location", mode = "all"), PhoneCap(id = "wifi", label = "Wi-Fi", mode = "off"))
        assertEquals("Location", hasWhat(PhoneSilicon(access = mapOf("wifi" to "yes")), caps))
        assertEquals("Notifications, Location", hasWhat(PhoneSilicon(access = mapOf("notify" to "yes")), caps))
        assertEquals("Nothing yet", hasWhat(PhoneSilicon(access = mapOf("location" to "no")), caps))
        assertEquals("Everything", hasWhat(PhoneSilicon(access = mapOf("notify" to "yes")), caps.map { it.copy(mode = "all") }))
    }

    // ---------- Android's steps ----------

    @Test fun nothingIsAskedWhenThePhoneAllowsItAll() {
        assertEquals(emptyList<Step>(), stepsFor(CAPS, all, exactOffered = false))
        assertEquals(emptyList<String>(), lacking(CAPS, all))
    }

    @Test fun notificationsAndNearbyDevicesAreOneQuestionEach() {
        assertEquals(listOf(Step.Notifications), stepsFor(listOf("notify"), none))
        assertEquals(listOf(Step.Nearby), stepsFor(listOf("bluetooth"), none))
        // Before Android 12 Bluetooth needs no asking; a phone without Bluetooth has nothing to ask for.
        assertEquals(emptyList<Step>(), stepsFor(listOf("bluetooth"), none.copy(sdk = 30)))
        assertEquals(emptyList<Step>(), stepsFor(listOf("bluetooth"), none.copy(hasBluetooth = false)))
    }

    @Test fun locationIsAskedOneStepAtATime() {
        assertEquals(listOf(Step.Location), stepsFor(listOf("location"), none))
        assertEquals(listOf(Step.Always), stepsFor(listOf("location"), none.copy(location = "foreground")))
        assertEquals(emptyList<Step>(), stepsFor(listOf("location"), none.copy(location = "always")))
        // Places need Google Location Accuracy, and the phone's own location switch.
        assertEquals(listOf(Step.Accuracy), stepsFor(listOf("location"), none.copy(location = "always", places = false)))
        assertEquals(listOf(Step.Accuracy), stepsFor(listOf("location"), none.copy(location = "always", locationOn = false)))
    }

    @Test fun wifiNeedsPreciseLocationAllTheTime() {
        assertEquals(listOf(Step.Location), stepsFor(listOf("wifi"), none))
        // Approximate location is not enough for a network's name: Android is asked for precise.
        assertEquals(listOf(Step.Location), stepsFor(listOf("wifi"), none.copy(location = "always", precise = false)))
        assertEquals(listOf(Step.Always), stepsFor(listOf("wifi"), none.copy(location = "foreground", precise = true)))
        assertEquals(listOf(Step.Accuracy), stepsFor(listOf("wifi"), none.copy(location = "always", precise = true, locationOn = false)))
        assertEquals(emptyList<Step>(), stepsFor(listOf("wifi"), none.copy(location = "always", precise = true, places = false)))
        assertEquals(emptyList<Step>(), stepsFor(listOf("wifi"), none.copy(hasWifi = false)))
        assertTrue(none.copy(location = "always", precise = true).wifi)
        assertFalse(none.copy(location = "always", precise = false).wifi)
        assertFalse(none.copy(location = "foreground", precise = true).wifi)
        assertFalse(none.copy(location = "always", precise = true, locationOn = false).wifi)
    }

    @Test fun alarmsToTheMinuteAreOfferedOnceAndNeverMissed() {
        assertEquals(listOf(Step.ExactAlarms), stepsFor(listOf("triggers"), none, exactOffered = false))
        assertEquals(emptyList<Step>(), stepsFor(listOf("triggers"), none, exactOffered = true))
        assertEquals(emptyList<Step>(), stepsFor(listOf("triggers"), none.copy(exactAlarms = true), exactOffered = false))
        assertEquals(emptyList<Step>(), stepsFor(listOf("triggers"), none.copy(sdk = 30), exactOffered = false))
        assertEquals(emptyList<String>(), lacking(listOf("triggers", "widgets"), none))
    }

    @Test fun severalPartsAskEachStepOnceInBeetlesOrder() {
        assertEquals(listOf(Step.Notifications, Step.Location, Step.Nearby, Step.ExactAlarms), stepsFor(listOf("triggers", "wifi", "bluetooth", "location", "notify", "widgets"), none, exactOffered = false))
    }

    @Test fun whatIsStillOffOnThisPhoneIsNamedPartByPart() {
        assertEquals(listOf("notify", "location", "bluetooth", "wifi"), lacking(CAPS, none))
        assertEquals(listOf("wifi"), lacking(listOf("wifi", "location", "widgets"), all.copy(precise = false)))
    }

    @Test fun whatThePhoneIsAskedToTurnOnAddsUp() {
        val scout = com.teamofsilicons.beetle.data.Who(id = "si:scout", name = "Scout", kind = "silicon")
        val first = PhoneOwed().adding(listOf("wifi", "location"), null, "all")
        assertEquals(listOf("location", "wifi"), first.caps)
        val more = first.adding(listOf("notify", "location"), scout, "scout")
        assertEquals(listOf("notify", "location", "wifi"), more.caps)
        assertEquals("si:scout", more.silicon?.id)
        assertEquals(listOf("all", "scout"), more.notes)
        assertEquals("si:scout", more.adding(emptyList(), null, "all").silicon?.id)
    }
}
