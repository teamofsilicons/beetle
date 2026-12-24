import SwiftUI
import AlarmKit

/// Nothing to say about an alarm beyond what iOS shows itself.
struct BeetleAlarmNote: AlarmMetadata {}

/// An alarm or timer a silicon offered, set with iOS's own alarms (AlarmKit): it rings like the
/// Clock app's, through silent mode and Focus.
@MainActor
enum PhoneClock {
    /// Beetle may set alarms without iOS asking first.
    static var allowed: Bool { AlarmManager.shared.authorizationState == .authorized }
    static var refused: Bool { AlarmManager.shared.authorizationState == .denied }

    /// Asks iOS (once) whether Beetle may set alarms.
    @discardableResult
    static func ask() async -> Bool {
        if allowed { return true }
        return (try? await AlarmManager.shared.requestAuthorization()) == .authorized
    }

    /// Sets it. Nil when it is set, else what went wrong.
    static func set(_ a: ClockOffer, label: String) async -> String? {
        guard await ask() else { return "Beetle may not set alarms on this \(PhoneWords.device). Turn Alarms on for Beetle in Settings." }
        NotifyKit.alarmsOK = true
        let timer = a.timer != nil
        let title = LocalizedStringResource(stringLiteral: label.isBlank ? (timer ? "Timer" : "Alarm") : label)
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

    private static let weekday: [String: Locale.Weekday] = ["mon": .monday, "tue": .tuesday, "wed": .wednesday, "thu": .thursday, "fri": .friday, "sat": .saturday, "sun": .sunday]
}
