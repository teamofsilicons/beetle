import SwiftUI
import Observation
import UserNotifications
import UIKit

extension PhoneStep: Identifiable {
    var id: String { rawValue }
}

/// iOS's own steps for the parts of the phone, in one place. Given parts ("location", "wifi"…), it
/// walks through what they still need on this phone, one step after another: iOS's own question
/// where it has one left to ask, Beetle's word first where iOS's needs explaining, and Settings only
/// when iOS leaves no other way. Used after the carbon allows what a silicon asked for, from the
/// "Turn on…" notification, and by Phone tools' rows.
@MainActor
@Observable
final class PhoneSetup {
    /// Goes up whenever a setting may have changed: pages read the phone's settings again.
    var tick = 0
    /// Walking through steps now.
    private(set) var running = false
    /// The step Beetle says a word about before iOS's question, or before Settings.
    private(set) var asking: PhoneStep?
    private(set) var caps: [String] = []
    @ObservationIgnored private var tried: Set<PhoneStep> = []

    private var places: PhonePlaces { Beetle.phone.places }

    /// Walks the system's steps that `caps` (notify, location, bluetooth, wifi…) still need on this
    /// phone. Nothing shows when nothing is missing.
    func run(_ caps: [String]) {
        guard !caps.isEmpty else { return }
        self.caps = caps
        tried = []
        asking = nil
        running = true
        Task { await next() }
    }

    /// The same, until all of it was answered.
    func through(_ caps: [String]) async {
        run(caps)
        while running { try? await Task.sleep(nanoseconds: 100_000_000) }
    }

    /// The step before is done (or was refused): the next one that is still missing, never the same twice.
    private func next() async {
        let can = await Beetle.phone.readCan()
        tick += 1
        guard running else { return }
        guard let step = PhoneWords.steps(for: caps, can).first(where: { !tried.contains($0) }) else {
            running = false
            return
        }
        tried.insert(step)
        if await wordFirst(step) {
            // A sheet that just closed (what the silicon asked) gets out of the way first.
            try? await Task.sleep(nanoseconds: 450_000_000)
            asking = step
        } else {
            await start(step)
        }
    }

    /// Whether Beetle explains before iOS takes over: always for "all the time", and whenever the
    /// only way left is Settings (iOS asks each thing once).
    private func wordFirst(_ step: PhoneStep) async -> Bool {
        switch step {
        case .notifications: return await UNUserNotificationCenter.current().notificationSettings().authorizationStatus != .notDetermined
        case .location: return places.asked
        case .always, .precise, .services: return true
        // iOS asks each of these once; after a no, only Settings is left.
        default: return step.part.map { PhoneParts.state($0) == "denied" } ?? false
        }
    }

    /// The carbon read Beetle's word and goes on.
    func yes() {
        guard let step = asking else { return }
        asking = nil
        Task { await start(step) }
    }

    /// Not now: on to whatever else is missing.
    func no() {
        asking = nil
        Task { await next() }
    }

    private func start(_ step: PhoneStep) async {
        switch step {
        case .notifications:
            if await UNUserNotificationCenter.current().notificationSettings().authorizationStatus == .notDetermined {
                await Beetle.notifier.ask()
            } else {
                await settings(UIApplication.openNotificationSettingsURLString)
            }
        case .location:
            if !places.asked {
                places.askWhileOpen()
                // iOS is sure to ask the first time, though its question can take a moment to come
                // up (behind another of its questions, say): wait for the answer itself.
                for _ in 0..<3000 where !places.asked { try? await Task.sleep(nanoseconds: 100_000_000) }
                try? await Task.sleep(nanoseconds: 200_000_000)
            } else {
                await settings(UIApplication.openSettingsURLString)
            }
        case .always:
            let before = places.level
            places.askAlways()
            // iOS asks this once; when it stays silent, Settings is the only way.
            if await !answered(), places.level == before { await settings(UIApplication.openSettingsURLString) }
        case .precise, .services:
            await settings(UIApplication.openSettingsURLString)
        default:
            guard let part = step.part else { break }
            if PhoneParts.state(part) == "denied" { await settings(UIApplication.openSettingsURLString) } else { await PhoneParts.ask(part) }
        }
        Beetle.phone.settingsChanged()
        await next()
    }

    private var active: Bool { UIApplication.shared.applicationState == .active }

    /// Waits for iOS's question to come up and be answered. False when it never came up.
    @discardableResult
    private func answered() async -> Bool {
        let before = places.status
        var up = false
        for _ in 0..<25 {
            try? await Task.sleep(nanoseconds: 100_000_000)
            if places.status != before { return true }
            if !active { up = true; break }
        }
        guard up else { return false }
        for _ in 0..<3000 where !active { try? await Task.sleep(nanoseconds: 100_000_000) }
        try? await Task.sleep(nanoseconds: 200_000_000)
        return true
    }

    /// Opens Settings and waits for the carbon to come back.
    private func settings(_ address: String) async {
        guard let url = URL(string: address) else { return }
        await UIApplication.shared.open(url)
        for _ in 0..<30 where active { try? await Task.sleep(nanoseconds: 100_000_000) }
        for _ in 0..<6000 where !active { try? await Task.sleep(nanoseconds: 100_000_000) }
        try? await Task.sleep(nanoseconds: 300_000_000)
    }

    /// What Beetle says before a step.
    func words(_ step: PhoneStep) -> (icon: String, title: String, text: String, yes: String) {
        switch step {
        case .notifications:
            return (Ph.bell, "Turn on notifications", "They’re off for Beetle. Settings opens next: turn Allow Notifications on.", "Open Settings")
        case .location:
            return (Ph.mapPin, "Turn on Location", "It’s off for Beetle. Settings opens next: tap Location, then While Using the App.", "Open Settings")
        case .always:
            // Wi-Fi alone: to iOS, the name of the network is where the phone is.
            let why = caps.contains("wifi") && !caps.contains("location")
                ? "So rules know when this \(PhoneWords.device) joins or leaves a Wi-Fi network, even with Beetle closed."
                : "So silicons can remind you when you reach or leave a place, even with Beetle closed."
            return (Ph.mapPin, "Allow all the time?", "\(why) \(PhoneWords.os) asks next: choose Change to Always Allow.", "Continue")
        case .precise:
            return (Ph.crosshair, "Turn on Precise Location", "\(PhoneWords.os) names the Wi-Fi network only for apps that know exactly where the \(PhoneWords.device) is. Settings opens next: tap Location, then turn Precise Location on.", "Open Settings")
        case .services:
            return (Ph.mapPinSimpleLine, "Location Services are off", "They’re off for the whole \(PhoneWords.device). Turn them on in Settings, under Privacy & Security, then come back.", "Open Settings")
        default:
            let part = step.part ?? ""
            // The switch's own name on Beetle's page in Settings.
            let name = ["sensors": "Motion & Fitness", "calendar": "Calendars", "media": "Media & Apple Music", "device": "Focus"][part] ?? PhoneWords.label(part)
            return (phoneCapIcon(part), "Turn on \(name)", "It’s off for Beetle. Settings opens next: \(["calendar", "reminders", "photos"].contains(part) ? "tap \(name), then Full Access" : "turn \(name) on").", "Open Settings")
        }
    }
}
