import SwiftUI
import AlarmKit
import UserNotifications

/// Nothing to say about an alarm beyond what iOS shows itself.
@available(iOS 26.0, *)
struct BeetleAlarmNote: AlarmMetadata {}

/// An alarm or timer a silicon offered. From iOS 26 it is set with iOS's own alarms (AlarmKit): it
/// rings like the Clock app's, through silent mode and Focus. Before that iOS lets no app set an
/// alarm, so it is a notification that rings at the time (time-sensitive, with the ringtone).
@MainActor
enum PhoneClock {
    /// This iOS has alarms an app may set.
    static var rings: Bool { if #available(iOS 26.0, *) { return !OldOS.pretend } else { return false } }

    /// Beetle may set alarms without iOS asking first.
    static var allowed: Bool {
        if #available(iOS 26.0, *), rings { return AlarmManager.shared.authorizationState == .authorized }
        return Beetle.phone.can.notify
    }
    static var refused: Bool {
        if #available(iOS 26.0, *), rings { return AlarmManager.shared.authorizationState == .denied }
        return false
    }

    /// Asks iOS (once) whether Beetle may set alarms.
    @discardableResult
    static func ask() async -> Bool {
        if allowed { return true }
        if #available(iOS 26.0, *), rings { return (try? await AlarmManager.shared.requestAuthorization()) == .authorized }
        return await Beetle.notifier.ask()
    }

    /// Sets it. Nil when it is set, else what went wrong.
    static func set(_ a: ClockOffer, label: String) async -> String? {
        let timer = a.timer != nil
        let name = label.isBlank ? (timer ? "Timer" : "Alarm") : label
        if #available(iOS 26.0, *), rings { return await setAlarm(a, name: name) }
        return await setNotice(a, name: name)
    }

    @available(iOS 26.0, *)
    private static func setAlarm(_ a: ClockOffer, name: String) async -> String? {
        guard await ask() else { return "Beetle may not set alarms on this \(PhoneWords.device). Turn Alarms on for Beetle in Settings." }
        NotifyKit.alarmsOK = true
        let title = LocalizedStringResource(stringLiteral: name)
        let alert: AlarmPresentation.Alert
        if #available(iOS 26.1, *) {
            alert = AlarmPresentation.Alert(title: title)
        } else {
            alert = AlarmPresentation.Alert(title: title, stopButton: AlarmButton(text: "Stop", textColor: .white, systemImageName: "stop.fill"))
        }
        let attributes = AlarmAttributes<BeetleAlarmNote>(presentation: AlarmPresentation(alert: alert), tintColor: Ui.accent)
        let schedule: Alarm.Schedule
        if let seconds = a.timer {
            // A timer is an alarm at the moment it ends.
            schedule = .fixed(Date().addingTimeInterval(TimeInterval(seconds)))
        } else if let (h, m) = PhoneWords.time(a.time) {
            let days = a.days.compactMap { weekday[String($0.lowercased().prefix(3))] }
            schedule = .relative(.init(time: .init(hour: h, minute: m), repeats: days.isEmpty ? .never : .weekly(days)))
        } else {
            return "That alarm has no time."
        }
        do {
            _ = try await AlarmManager.shared.schedule(id: UUID(), configuration: .alarm(schedule: schedule, attributes: attributes))
            return nil
        } catch AlarmManager.AlarmError.maximumLimitReached {
            return "This \(PhoneWords.device) has as many alarms as \(PhoneWords.os) lets Beetle set. Remove one first."
        } catch {
            return "\(PhoneWords.os) didn’t set it. Try again."
        }
    }

    /// Before iOS 26: a notification at the time, one for each day it repeats on.
    private static func setNotice(_ a: ClockOffer, name: String) async -> String? {
        guard await ask() else { return "Beetle may not show notifications on this \(PhoneWords.device). Turn them on for Beetle in Settings." }
        NotifyKit.alarmsOK = true
        var triggers: [UNNotificationTrigger] = []
        if let seconds = a.timer {
            triggers = [UNTimeIntervalNotificationTrigger(timeInterval: max(1, TimeInterval(seconds)), repeats: false)]
        } else if let (h, m) = PhoneWords.time(a.time) {
            let days = a.days.compactMap { number[String($0.lowercased().prefix(3))] }
            triggers = days.isEmpty
                ? [UNCalendarNotificationTrigger(dateMatching: DateComponents(hour: h, minute: m), repeats: false)]
                : days.map { UNCalendarNotificationTrigger(dateMatching: DateComponents(hour: h, minute: m, weekday: $0), repeats: true) }
        } else {
            return "That alarm has no time."
        }
        let content = UNMutableNotificationContent()
        content.title = name
        content.body = PhoneWords.clock(a)
        content.sound = .defaultRingtone
        content.interruptionLevel = .timeSensitive
        let id = UUID().uuidString
        do {
            for (i, t) in triggers.enumerated() {
                try await UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: "beetle.clock.\(id).\(i)", content: content, trigger: t))
            }
            return nil
        } catch {
            return "\(PhoneWords.os) didn’t set it. Try again."
        }
    }

    /// The days as the calendar numbers them: Sunday is 1.
    private static let number: [String: Int] = ["sun": 1, "mon": 2, "tue": 3, "wed": 4, "thu": 5, "fri": 6, "sat": 7]
    private static let weekday: [String: Locale.Weekday] = ["mon": .monday, "tue": .tuesday, "wed": .wednesday, "thu": .thursday, "fri": .friday, "sat": .saturday, "sun": .sunday]
}
