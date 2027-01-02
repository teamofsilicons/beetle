import Foundation
import UIKit
import EventKit
import Contacts
import HealthKit
import Photos
import MediaPlayer
import CoreMotion
import AVFoundation
import Intents

/// Why something a silicon asked of the phone was not done, in words for the silicon.
struct PartProblem: Error {
    var words: String
    /// failed, or refused (the carbon or iOS does not let it).
    var state = "failed"
    static func off(_ what: String) -> PartProblem { PartProblem(words: "\(what) is off for Beetle in \(PhoneWords.os)’s settings on this \(PhoneWords.device).", state: "refused") }
    static func unknown(_ part: String, _ action: String, _ can: [String]) -> PartProblem { PartProblem(words: "An \(PhoneWords.os == "iPadOS" ? "iPad" : "iPhone") has no “\(action)” for \(part). It does: \(can.joined(separator: ", ")).", state: "refused") }
}

/// The newer parts of the phone: calendar, reminders, contacts, health, photos, media, clipboard and
/// the device itself. How iOS stands on each, its one question, and what a silicon may do with it.
@MainActor
enum PhoneParts {
    private static let events = EKEventStore()
    private static let people = CNContactStore()
    private static let health = HKHealthStore()

    // ---------- how iOS stands on each ----------

    /// The parts this phone has, each as "on", "ask" or "denied". `apps` and `clipboard` need nothing of iOS.
    static func states() -> [String: String] {
        var out: [String: String] = [:]
        for p in ["sensors", "apps", "calendar", "reminders", "contacts", "health", "photos", "media", "device", "clipboard"] { out[p] = state(p) }
        return out
    }

    static func state(_ part: String) -> String? {
        switch part {
        case "apps", "clipboard": return "on"
        case "sensors":
            guard PhoneSignals.hasSensors else { return nil }
            switch CMMotionActivityManager.authorizationStatus() { case .authorized: return "on"; case .notDetermined: return "ask"; default: return "denied" }
        case "calendar", "reminders":
            switch EKEventStore.authorizationStatus(for: part == "calendar" ? .event : .reminder) {
            case .fullAccess: return "on"
            // Allowed to add only: it is asked again for the rest.
            case .notDetermined, .writeOnly: return "ask"
            default: return "denied"
            }
        case "contacts":
            switch CNContactStore.authorizationStatus(for: .contacts) {
            case .authorized: return "on"
            case .notDetermined: return "ask"
            case .denied, .restricted: return "denied"
            default: return "on"                                     // limited: the people they picked
            }
        case "health":
            guard HKHealthStore.isHealthDataAvailable() else { return nil }
            return Config.defaults.bool(forKey: "health_asked") ? "on" : "ask"
        case "photos":
            switch PHPhotoLibrary.authorizationStatus(for: .readWrite) { case .authorized, .limited: return "on"; case .notDetermined: return "ask"; default: return "denied" }
        case "media":
            switch MPMediaLibrary.authorizationStatus() { case .authorized: return "on"; case .notDetermined: return "ask"; default: return "denied" }
        case "device":
            // The torch and the brightness need nothing; whether a Focus is on is iOS's to ask for.
            return INFocusStatusCenter.default.authorizationStatus == .notDetermined ? "ask" : "on"
        default: return nil
        }
    }

    /// iOS's own question for a part, as the carbon allows it. Nothing when it was answered before.
    static func ask(_ part: String) async {
        switch part {
        case "sensors":
            // iOS asks as the first steps are read.
            let p = CMPedometer()
            await withCheckedContinuation { (c: CheckedContinuation<Void, Never>) in
                p.queryPedometerData(from: Date().addingTimeInterval(-60), to: Date()) { _, _ in _ = p; c.resume() }
            }
        case "calendar": _ = try? await events.requestFullAccessToEvents()
        case "reminders": _ = try? await events.requestFullAccessToReminders()
        case "contacts": _ = try? await people.requestAccess(for: .contacts)
        case "health":
            guard (try? await health.requestAuthorization(toShare: [], read: Set(kinds.values))) != nil else { return }
            Config.defaults.set(true, forKey: "health_asked")
        case "photos": _ = await PHPhotoLibrary.requestAuthorization(for: .readWrite)
        case "media": _ = await MPMediaLibrary.requestAuthorization()
        case "device": _ = await withCheckedContinuation { c in INFocusStatusCenter.default.requestAuthorization { c.resume(returning: $0) } }
        default: break
        }
    }

    // ---------- what a silicon asks for ----------

    /// Whether it takes Beetle open: iOS lets no app do these from the background.
    static func needsOpen(_ part: String, _ action: String) -> Bool {
        switch part {
        case "clipboard": return true
        case "device": return !["state", "read", "get"].contains(action)
        case "photos": return action == "pick"
        default: return false
        }
    }

    /// Does it and says what came of it, or throws a `PartProblem`.
    static func act(_ part: String, _ action: String, _ a: JSON) async throws -> JSON {
        guard let s = state(part) else { throw PartProblem(words: "This \(PhoneWords.device) has no \(PhoneWords.label(part).lowercased()).", state: "refused") }
        // The system's own picker needs no access: only what they pick is seen.
        guard s == "on" || part == "device" || (part == "photos" && action == "pick") else { throw PartProblem.off(PhoneWords.label(part)) }
        switch part {
        case "calendar": return try await calendar(action, a)
        case "reminders": return try await reminders(action, a)
        case "contacts": return try contacts(action, a)
        case "health": return try await vitals(action, a)
        case "photos": return try await photos(action, a)
        case "media": return try media(action)
        case "clipboard": return try clipboard(action, a)
        case "device": return try device(action, a)
        case "sensors": return .object(await PhoneSignals.shared.sense())
        case "apps": return .of(["installed": JSON.array(PhoneSignals.found().map { .string($0) }),
                                 "asked": JSON.array(PhoneSignals.apps.map { .string($0.name) })])
        default: throw PartProblem(words: "This \(PhoneWords.device) does not know that part.", state: "refused")
        }
    }

    // ---------- the calendar ----------

    /// "2026-12-25T09:00:00Z", "2026-12-25T09:00" (here) or "2026-12-25".
    static func date(_ s: String?) -> Date? {
        guard let s, !s.isBlank else { return nil }
        if let d = When.parse(s) { return d }
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        for p in ["yyyy-MM-dd'T'HH:mm:ss", "yyyy-MM-dd'T'HH:mm", "yyyy-MM-dd HH:mm", "yyyy-MM-dd"] { f.dateFormat = p; if let d = f.date(from: s) { return d } }
        return nil
    }

    private static func words(_ e: EKEvent) -> JSON {
        .of(["id": e.calendarItemExternalIdentifier ?? e.eventIdentifier, "title": e.title, "start": When.iso(e.startDate), "end": When.iso(e.endDate), "all_day": e.isAllDay ? true : nil,
             "location": e.location?.nilIfBlank, "notes": e.notes.flatMap { String($0.prefix(1000)).nilIfBlank }, "calendar": e.calendar?.title, "repeats": e.hasRecurrenceRules ? true : nil])
    }

    private static func calendar(_ action: String, _ a: JSON) async throws -> JSON {
        switch action {
        case "list", "read", "get", "events":
            let from = date(a.so("from")) ?? Calendar.current.startOfDay(for: Date())
            let to = date(a.so("to")) ?? from.addingTimeInterval((a.d("days") ?? 7) * 86400)
            guard to > from, to.timeIntervalSince(from) <= 370 * 86400 else { throw PartProblem(words: "Give a `to` after `from`, a year apart at most.") }
            let q = a.s("query").lowercased()
            let all = events.events(matching: events.predicateForEvents(withStart: from, end: to, calendars: nil))
                .filter { q.isEmpty || "\($0.title ?? "") \($0.location ?? "")".lowercased().contains(q) }.sorted { $0.startDate < $1.startDate }
            return .of(["events": JSON.array(all.prefix(200).map(words)), "more": all.count > 200 ? true : nil])
        case "add", "create":
            guard let title = a.so("title")?.nilIfBlank, let start = date(a.so("start") ?? a.so("at")) else { throw PartProblem(words: "An event needs a `title` and a `start`.") }
            guard let cal = a.so("calendar").flatMap({ n in events.calendars(for: .event).first { $0.title.caseInsensitiveCompare(n) == .orderedSame && $0.allowsContentModifications } }) ?? events.defaultCalendarForNewEvents else { throw PartProblem(words: "There is no calendar to add to on this \(PhoneWords.device).") }
            let e = EKEvent(eventStore: events)
            e.calendar = cal
            e.title = title; e.startDate = start; e.isAllDay = a.b("all_day")
            try fill(e, a, start: start)
            try events.save(e, span: .thisEvent)
            return .of(["added": words(e)])
        case "change", "update":
            let e = try event(a.s("id"))
            if let t = a.so("title")?.nilIfBlank { e.title = t }
            if let s = date(a.so("start")) { let long = e.endDate.timeIntervalSince(e.startDate); e.startDate = s; e.endDate = s.addingTimeInterval(long) }
            try fill(e, a, start: e.startDate, new: false)
            try events.save(e, span: .thisEvent)
            return .of(["changed": words(e)])
        case "remove", "delete":
            let e = try event(a.s("id")), was = words(e)
            try events.remove(e, span: .thisEvent)
            return .of(["removed": was])
        default: throw PartProblem.unknown("the calendar", action, ["list", "add", "change", "remove"])
        }
    }

    private static func fill(_ e: EKEvent, _ a: JSON, start: Date, new: Bool = true) throws {
        if let end = date(a.so("end")) { e.endDate = end } else if let m = a.d("minutes") { e.endDate = start.addingTimeInterval(m * 60) } else if new { e.endDate = start.addingTimeInterval(e.isAllDay ? 0 : 3600) }
        guard e.endDate >= e.startDate else { throw PartProblem(words: "The event ends before it starts.") }
        if let l = a.so("location") { e.location = l }
        if let n = a.so("notes") { e.notes = n }
        if let u = a.so("url").flatMap(URL.init(string:)) { e.url = u }
        if let m = a.d("remind") ?? a.d("alarm") { e.addAlarm(EKAlarm(relativeOffset: -abs(m) * 60)) }
    }

    private static func event(_ id: String) throws -> EKEvent {
        guard let e = events.calendarItems(withExternalIdentifier: id).first as? EKEvent ?? events.event(withIdentifier: id) else { throw PartProblem(words: "There is no such event. List them again.") }
        return e
    }

    // ---------- reminders ----------

    private static func words(_ r: EKReminder) -> JSON {
        .of(["id": r.calendarItemIdentifier, "title": r.title, "due": r.dueDateComponents.flatMap { Calendar.current.date(from: $0) }.map(When.iso), "done": r.isCompleted,
             "notes": r.notes.flatMap { String($0.prefix(1000)).nilIfBlank }, "list": r.calendar?.title, "priority": r.priority == 0 ? nil : r.priority])
    }

    private static func reminders(_ action: String, _ a: JSON) async throws -> JSON {
        switch action {
        case "list", "read", "get":
            let lists = a.so("list").map { n in events.calendars(for: .reminder).filter { $0.title.caseInsensitiveCompare(n) == .orderedSame } }
            let p = a.b("done") ? events.predicateForCompletedReminders(withCompletionDateStarting: Date().addingTimeInterval(-30 * 86400), ending: nil, calendars: lists)
                : events.predicateForIncompleteReminders(withDueDateStarting: nil, ending: date(a.so("to")), calendars: lists)
            let out: JSON = await withCheckedContinuation { c in
                events.fetchReminders(matching: p) { got in c.resume(returning: JSON.array((got ?? []).prefix(300).map { words($0) })) }
            }
            return .of(["reminders": out, "lists": JSON.array(events.calendars(for: .reminder).map { .string($0.title) })])
        case "add", "create":
            guard let title = a.so("title")?.nilIfBlank else { throw PartProblem(words: "A reminder needs a `title`.") }
            guard let list = a.so("list").flatMap({ n in events.calendars(for: .reminder).first { $0.title.caseInsensitiveCompare(n) == .orderedSame } }) ?? events.defaultCalendarForNewReminders() else { throw PartProblem(words: "There is no list to add to on this \(PhoneWords.device).") }
            let r = EKReminder(eventStore: events)
            r.calendar = list; r.title = title
            fill(r, a)
            try events.save(r, commit: true)
            return .of(["added": words(r)])
        case "done", "complete", "change", "update":
            let r = try reminder(a.s("id"))
            if action == "done" || action == "complete" { r.isCompleted = a["on"].boolOrNil ?? true } else if let d = a["done"].boolOrNil { r.isCompleted = d }
            if let t = a.so("title")?.nilIfBlank { r.title = t }
            fill(r, a)
            try events.save(r, commit: true)
            return .of(["changed": words(r)])
        case "remove", "delete":
            let r = try reminder(a.s("id")), was = words(r)
            try events.remove(r, commit: true)
            return .of(["removed": was])
        default: throw PartProblem.unknown("reminders", action, ["list", "add", "done", "change", "remove"])
        }
    }

    private static func fill(_ r: EKReminder, _ a: JSON) {
        if let n = a.so("notes") { r.notes = n }
        if let p = a.io("priority") { r.priority = min(9, max(0, p)) }
        if let s = a.so("due"), let d = date(s) {
            let day = s.count == 10
            r.dueDateComponents = Calendar.current.dateComponents(day ? [.year, .month, .day] : [.year, .month, .day, .hour, .minute], from: d)
            if !day { r.alarms?.forEach(r.removeAlarm); r.addAlarm(EKAlarm(absoluteDate: d)) }
        }
    }

    private static func reminder(_ id: String) throws -> EKReminder {
        guard let r = events.calendarItem(withIdentifier: id) as? EKReminder else { throw PartProblem(words: "There is no such reminder. List them again.") }
        return r
    }

    // ---------- contacts ----------

    private static func contacts(_ action: String, _ a: JSON) throws -> JSON {
        guard ["search", "find", "list", "read", "get"].contains(action) else { throw PartProblem.unknown("contacts", action, ["search", "list"]) }
        let keys = [CNContactFormatter.descriptorForRequiredKeys(for: .fullName)] + [CNContactOrganizationNameKey, CNContactPhoneNumbersKey, CNContactEmailAddressesKey, CNContactBirthdayKey, CNContactPostalAddressesKey, CNContactNicknameKey].map { $0 as CNKeyDescriptor }
        let q = (a.so("query") ?? a.so("q") ?? a.so("name") ?? "").trimmingCharacters(in: .whitespaces)
        let digits = q.filter(\.isNumber)
        let most = min(500, max(1, a.io("limit") ?? 100))
        var found: [CNContact] = []
        if !q.isEmpty {
            let p = q.contains("@") ? CNContact.predicateForContacts(matchingEmailAddress: q)
                : digits.count >= 5 && digits.count >= q.count - 5 ? CNContact.predicateForContacts(matching: CNPhoneNumber(stringValue: q)) : CNContact.predicateForContacts(matchingName: q)
            found = try people.unifiedContacts(matching: p, keysToFetch: keys)
        } else {
            let r = CNContactFetchRequest(keysToFetch: keys)
            r.sortOrder = .userDefault
            try people.enumerateContacts(with: r) { c, stop in found.append(c); if found.count > most { stop.pointee = true } }
        }
        return .of(["contacts": JSON.array(found.prefix(most).map { c in
            .of(["id": c.identifier, "name": CNContactFormatter.string(from: c, style: .fullName) ?? c.organizationName, "nickname": c.nickname.nilIfBlank, "company": c.organizationName.nilIfBlank,
                 "phones": JSON.array(c.phoneNumbers.map { .string($0.value.stringValue) }), "emails": JSON.array(c.emailAddresses.map { .string($0.value as String) }),
                 "birthday": c.birthday.flatMap { b in b.month.flatMap { m in b.day.map { String(format: "%02d-%02d", m, $0) } } },
                 "addresses": c.postalAddresses.isEmpty ? nil : JSON.array(c.postalAddresses.map { .string(CNPostalAddressFormatter.string(from: $0.value, style: .mailingAddress).replacingOccurrences(of: "\n", with: ", ")) })])
        }), "more": found.count > most ? true : nil,
             "limited": { if #available(iOS 18.0, *) { return CNContactStore.authorizationStatus(for: .contacts) == .limited ? true : nil }; return nil }()])
    }

    // ---------- health ----------

    private static let kinds: [String: HKObjectType] = [
        "steps": HKQuantityType(.stepCount), "heart_rate": HKQuantityType(.heartRate), "sleep": HKCategoryType(.sleepAnalysis), "workouts": HKObjectType.workoutType(),
    ]

    private static func vitals(_ action: String, _ a: JSON) async throws -> JSON {
        let what = ["read", "get", "list"].contains(action) ? a.so("what") ?? "steps" : action
        let to = date(a.so("to")) ?? Date()
        let from = date(a.so("from")) ?? Calendar.current.startOfDay(for: to).addingTimeInterval(-86400 * (min(90, max(1, a.d("days") ?? 7)) - 1))
        let span = HKQuery.predicateForSamples(withStart: from, end: to)
        do {
            switch what {
            case "steps":
                let q = HKStatisticsCollectionQueryDescriptor(predicate: .quantitySample(type: HKQuantityType(.stepCount), predicate: span), options: .cumulativeSum,
                                                              anchorDate: Calendar.current.startOfDay(for: from), intervalComponents: DateComponents(day: 1))
                let got = try await q.result(for: health)
                var days: [JSON] = []
                got.enumerateStatistics(from: from, to: to) { s, _ in if let n = s.sumQuantity()?.doubleValue(for: .count()) { days.append(.of(["day": day(s.startDate), "steps": Int(n)])) } }
                return none(days, .of(["days": JSON.array(days)]))
            case "heart_rate", "heart":
                let bpm = HKUnit.count().unitDivided(by: .minute())
                let got = try await HKSampleQueryDescriptor(predicates: [.quantitySample(type: HKQuantityType(.heartRate), predicate: span)], sortDescriptors: [SortDescriptor(\.startDate, order: .reverse)], limit: 2000).result(for: health)
                let v = got.map { $0.quantity.doubleValue(for: bpm) }
                guard let first = got.first, !v.isEmpty else { return none([], .null) }
                return .of(["latest": .of(["bpm": Int(v[0].rounded()), "at": When.iso(first.startDate)]) as JSON, "average": Int((v.reduce(0, +) / Double(v.count)).rounded()), "lowest": Int(v.min()!.rounded()), "highest": Int(v.max()!.rounded()), "readings": v.count])
            case "sleep":
                let got = try await HKSampleQueryDescriptor(predicates: [.categorySample(type: HKCategoryType(.sleepAnalysis), predicate: span)], sortDescriptors: [SortDescriptor(\.startDate)], limit: 4000).result(for: health)
                let asleep = Set(HKCategoryValueSleepAnalysis.allAsleepValues.map(\.rawValue))
                // A night belongs to the day it ended. The watch and the phone may both tell of it: time told twice counts once.
                var nights: [String: [DateInterval]] = [:]
                for s in got where asleep.contains(s.value) { nights[day(s.endDate.addingTimeInterval(6 * 3600)), default: []].append(DateInterval(start: s.startDate, end: s.endDate)) }
                let out: [JSON] = nights.keys.sorted().map { d in
                    let m = merged(nights[d]!)
                    return .of(["day": d, "hours": (m.reduce(0) { $0 + $1.duration } / 360).rounded() / 10, "from": When.iso(m.first!.start), "to": When.iso(m.last!.end)])
                }
                return none(out, .of(["nights": JSON.array(out)]))
            case "workouts", "workout":
                let got = try await HKSampleQueryDescriptor(predicates: [.workout(span)], sortDescriptors: [SortDescriptor(\.startDate, order: .reverse)], limit: 100).result(for: health)
                let out: [JSON] = got.map { w in
                    .of(["kind": name(w.workoutActivityType), "at": When.iso(w.startDate), "minutes": Int((w.duration / 60).rounded()),
                         "km": (w.totalDistance?.doubleValue(for: .meterUnit(with: .kilo))).map { ($0 * 10).rounded() / 10 },
                         "kcal": (w.statistics(for: HKQuantityType(.activeEnergyBurned))?.sumQuantity()?.doubleValue(for: .kilocalorie())).map { Int($0) }])
                }
                return none(out, .of(["workouts": JSON.array(out)]))
            default: throw PartProblem.unknown("health", what, ["steps", "sleep", "workouts", "heart_rate"])
            }
        } catch let e as HKError where e.code == .errorDatabaseInaccessible {
            throw PartProblem(words: "The \(PhoneWords.device) is locked: health data can be read once they unlock it.")
        }
    }

    /// iOS does not say whether there is nothing or it may not be read: the silicon is told both are possible.
    private static func none(_ list: [JSON], _ out: JSON) -> JSON {
        list.isEmpty ? .of(["empty": true, "note": "There is nothing for those days, or they did not allow it in the Health app. \(PhoneWords.os) does not say which."]) : out
    }

    static func merged(_ list: [DateInterval]) -> [DateInterval] {
        list.sorted().reduce(into: []) { out, i in
            if let last = out.last, i.start <= last.end { out[out.count - 1] = DateInterval(start: last.start, end: max(last.end, i.end)) } else { out.append(i) }
        }
    }

    private static func day(_ d: Date) -> String { let c = Calendar.current.dateComponents([.year, .month, .day], from: d); return String(format: "%04d-%02d-%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0) }

    private static func name(_ t: HKWorkoutActivityType) -> String {
        switch t {
        case .walking: return "walking"
        case .running: return "running"
        case .cycling: return "cycling"
        case .swimming: return "swimming"
        case .hiking: return "hiking"
        case .yoga: return "yoga"
        case .traditionalStrengthTraining, .functionalStrengthTraining: return "strength"
        case .highIntensityIntervalTraining: return "intervals"
        case .rowing: return "rowing"
        case .pilates: return "pilates"
        case .cooldown: return "cooldown"
        case .elliptical: return "elliptical"
        case .tennis: return "tennis"
        case .soccer: return "football"
        case .basketball: return "basketball"
        case .socialDance, .cardioDance: return "dance"
        default: return "workout"
        }
    }

    // ---------- photos ----------

    /// The album silicons may see, chosen in Phone tools, where iOS lets Beetle see all of them.
    static var album: String? {
        get { Config.defaults.string(forKey: "photos_album") }
        set { Config.defaults.set(newValue, forKey: "photos_album") }
    }

    static var limited: Bool { PHPhotoLibrary.authorizationStatus(for: .readWrite) == .limited }

    static func albums() -> [(id: String, title: String, count: Int)] {
        var out: [(String, String, Int)] = []
        let add: (PHAssetCollection, Int, UnsafeMutablePointer<ObjCBool>) -> Void = { c, _, _ in
            let n = PHAsset.fetchAssets(in: c, options: nil).count
            if n > 0, let t = c.localizedTitle { out.append((c.localIdentifier, t, n)) }
        }
        PHAssetCollection.fetchAssetCollections(with: .album, subtype: .any, options: nil).enumerateObjects(add)
        PHAssetCollection.fetchAssetCollections(with: .smartAlbum, subtype: .smartAlbumFavorites, options: nil).enumerateObjects(add)
        PHAssetCollection.fetchAssetCollections(with: .smartAlbum, subtype: .smartAlbumScreenshots, options: nil).enumerateObjects(add)
        return out
    }

    /// What may be seen: the pictures they picked for Beetle, or the one album they chose. Never the whole library.
    private static func seen() throws -> PHFetchResult<PHAsset> {
        let o = PHFetchOptions()
        o.sortDescriptors = [NSSortDescriptor(key: "creationDate", ascending: false)]
        o.predicate = NSPredicate(format: "mediaType == %d", PHAssetMediaType.image.rawValue)
        if limited { return PHAsset.fetchAssets(with: o) }
        guard let id = album, let c = PHAssetCollection.fetchAssetCollections(withLocalIdentifiers: [id], options: nil).firstObject else {
            throw PartProblem(words: "They have not chosen an album for you yet. It is in Beetle’s Settings, What silicons may do, under Photos.", state: "refused")
        }
        return PHAsset.fetchAssets(in: c, options: o)
    }

    private static func photos(_ action: String, _ a: JSON) async throws -> JSON {
        switch action {
        case "list", "latest", "read":
            let got = try seen()
            var out: [JSON] = []
            got.enumerateObjects(at: IndexSet(integersIn: 0..<min(got.count, min(200, max(1, a.io("limit") ?? 50)))), options: []) { p, _, _ in
                out.append(.of(["id": p.localIdentifier, "at": p.creationDate.map(When.iso), "width": p.pixelWidth, "height": p.pixelHeight]))
            }
            return .of(["photos": JSON.array(out), "count": got.count])
        case "get":
            let got = try seen()
            var hit: PHAsset?
            got.enumerateObjects { p, _, stop in if p.localIdentifier == a.s("id") { hit = p; stop.pointee = true } }
            guard let hit else { throw PartProblem(words: "There is no such photo among those you may see.") }
            let o = PHImageRequestOptions()
            o.isNetworkAccessAllowed = true; o.deliveryMode = .highQualityFormat; o.resizeMode = .exact
            let side = min(2048, max(200, a.d("size") ?? 1280))
            let data: Data? = await withCheckedContinuation { c in
                PHImageManager.default().requestImage(for: hit, targetSize: CGSize(width: side, height: side), contentMode: .aspectFit, options: o) { i, _ in c.resume(returning: i.flatMap { PhotoAsk.small($0, side: side) }) }
            }
            guard let data else { throw PartProblem(words: "That photo could not be read now.") }
            return .of(["id": hit.localIdentifier, "at": hit.creationDate.map(When.iso), "mime": "image/jpeg", "image": "data:image/jpeg;base64," + data.base64EncodedString()])
        case "pick":
            guard Beetle.foreground else { throw PartProblem(words: "Beetle is not open on this \(PhoneWords.device), so nothing could be picked.") }
            let got = await PhotoAsk.pick(most: min(10, max(1, a.io("limit") ?? 1)))
            guard !got.isEmpty else { throw PartProblem(words: "They picked no photo.", state: "refused") }
            return .of(["photos": JSON.array(got.map { .of(["mime": "image/jpeg", "image": "data:image/jpeg;base64," + $0.base64EncodedString()]) })])
        default: throw PartProblem.unknown("photos", action, ["list", "get", "pick"])
        }
    }

    // ---------- what is playing ----------

    private static func media(_ action: String) throws -> JSON {
        let p = MPMusicPlayerController.systemMusicPlayer
        switch action {
        case "now", "playing", "state", "read", "get": break
        case "play", "resume": p.play()
        case "pause", "stop": p.pause()
        case "next", "skip": p.skipToNextItem()
        case "previous", "back": p.skipToPreviousItem()
        case "volume": throw PartProblem(words: "\(PhoneWords.os) lets no app change the volume. It is \(Int(AVAudioSession.sharedInstance().outputVolume * 100))% now.", state: "refused")
        default: throw PartProblem.unknown("media", action, ["now", "play", "pause", "next", "previous"])
        }
        let i = p.nowPlayingItem
        let state = action == "play" ? "playing" : action == "pause" ? "paused" : p.playbackState == .playing ? "playing" : p.playbackState == .paused ? "paused" : "stopped"
        return .of(["app": "Music", "state": i == nil ? "stopped" : state, "title": i?.title, "artist": i?.artist, "album": i?.albumTitle, "seconds": i.map { Int($0.playbackDuration) },
                    "at": i == nil || !p.currentPlaybackTime.isFinite ? nil : Int(p.currentPlaybackTime), "volume": Int(AVAudioSession.sharedInstance().outputVolume * 100),
                    "note": i == nil ? "\(PhoneWords.os) tells Beetle only of the Music app: another app may be playing." : nil])
    }

    // ---------- the clipboard and the device ----------

    private static func clipboard(_ action: String, _ a: JSON) throws -> JSON {
        guard Beetle.foreground else { throw PartProblem(words: "Beetle is not open on this \(PhoneWords.device), so \(PhoneWords.os) keeps the clipboard from it.") }
        switch action {
        case "read", "get":
            let b = UIPasteboard.general
            guard b.hasStrings || b.hasURLs else { return .of(["empty": !b.hasImages, "image": b.hasImages ? true : nil]) }
            guard let s = b.string ?? b.url?.absoluteString else { throw PartProblem(words: "They did not let it be pasted.", state: "refused") }
            return .of(["text": String(s.prefix(100_000))])
        case "write", "set", "copy":
            guard let t = a.so("text"), !t.isEmpty else { throw PartProblem(words: "Say the `text` to copy.") }
            UIPasteboard.general.string = t
            return .of(["copied": true])
        default: throw PartProblem.unknown("the clipboard", action, ["read", "write"])
        }
    }

    private static func device(_ action: String, _ a: JSON) throws -> JSON {
        switch action {
        case "torch":
            guard let c = AVCaptureDevice.default(for: .video), c.hasTorch, c.isTorchAvailable else { throw PartProblem(words: "This \(PhoneWords.device) has no torch.", state: "refused") }
            let on = a["on"].boolOrNil ?? true
            try c.lockForConfiguration()
            defer { c.unlockForConfiguration() }
            if on { try c.setTorchModeOn(level: Float(min(1, max(0.05, a.d("level") ?? 1)))) } else { c.torchMode = .off }
            return .of(["torch": on])
        case "brightness":
            guard let v = a.d("level") else { return .of(["brightness": Double((UIScreen.main.brightness * 100).rounded() / 100)]) }
            UIScreen.main.brightness = CGFloat(min(1, max(0, v > 1 ? v / 100 : v)))
            return .of(["brightness": Double((UIScreen.main.brightness * 100).rounded() / 100)])
        case "state", "read", "get":
            let focus = INFocusStatusCenter.default
            return .of(["battery": PhoneSignals.battery, "charging": PhoneSignals.charging, "low_power": ProcessInfo.processInfo.isLowPowerModeEnabled,
                        "brightness": Double((UIScreen.main.brightness * 100).rounded() / 100), "volume": Int(AVAudioSession.sharedInstance().outputVolume * 100),
                        "focus": focus.authorizationStatus == .authorized ? focus.focusStatus.isFocused : nil])
        case "ringer", "dnd", "do_not_disturb", "volume": throw PartProblem(words: "\(PhoneWords.os) lets no app change that.", state: "refused")
        default: throw PartProblem.unknown("the device", action, ["torch", "brightness", "state"])
        }
    }
}
