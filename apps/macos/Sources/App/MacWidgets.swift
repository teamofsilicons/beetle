import SwiftUI
import WidgetKit

/// Keeps the widgets fed while the app runs: what Beetle says each shows, its pictures, and what is
/// done on them told to Beetle.
@MainActor
final class MacWidgets {
    private var sending = false
    private var again = false
    private var fetching: Task<Void, Never>?
    private var listening = false
    private var told: [Owner: [WidgetSpot]] = [:]
    private var all: [Owner] { SessionStore.shared.all.map(\.owner) }

    /// `state` is what Beetle says of this Mac (`/api/phone`): its widgets, and what each spot shows.
    func took(_ state: JSON, of who: Owner?) {
        listen()
        guard let who, state["widgets"].arrayOrNil != nil else { return }
        let m = WidgetShelf.Made(at: WidgetShelf.now, signedIn: true, widgets: state.list("widgets", SiliconWidget.init), spots: (state["spots"].object ?? [:]).compactMapValues(\.string))
        if WidgetShelf.save(m, of: who, among: all) { WidgetCenter.shared.reloadAllTimelines() }
        #if DEBUG
        draw(m.widgets)
        #endif
        fetch(WidgetShelf.made(), as: who)
        tellSpots(of: who)
        flush()
    }

    /// Signed in on a Beetle that has no widgets for a Mac: they say what to do, not "sign in".
    func signedIn() {
        listen()
        let e = WidgetShelf.every()
        guard !e.all.signedIn, let who = SessionStore.shared.owner else { return }
        var m = e.of[WidgetShelf.name(who)] ?? .init()
        m.signedIn = true
        if WidgetShelf.save(m, of: who, among: all) { WidgetCenter.shared.reloadAllTimelines() }
    }

    func clear(_ who: Owner, last: Bool) { told[who] = nil; fetching?.cancel(); if last { WidgetShelf.clear() } else { WidgetShelf.drop(who) }; WidgetCenter.shared.reloadAllTimelines() }

    private func fetch(_ m: WidgetShelf.Made, as who: Owner) {
        var want = Set(m.widgets.compactMap { $0.silicon?.photo })
        for w in m.widgets { for s in ["small", "medium", "large", "xlarge"] { want.formUnion(WidgetDesign.pictures(WidgetDesign.pick(w, size: s))) } }
        let missing = want.filter { !WidgetShelf.hasPicture($0) }
        guard !missing.isEmpty else { return }
        fetching?.cancel()
        fetching = Task {
            var got = false
            for u in missing {
                if let d = await Acting.on(who, { await Pictures.shared.bytes(u.hasPrefix("http") ? u : Api.of(who).base + u) }) { WidgetShelf.keep(d, picture: u); got = true }
                if Task.isCancelled { return }
            }
            if got { WidgetCenter.shared.reloadAllTimelines() }
        }
    }

    /// Which widgets are on this Mac, so each silicon hears that its own is there.
    private func tellSpots(of who: Owner) {
        Task {
            // (Asked the old way: the async one needs macOS 15.)
            guard let infos: [WidgetInfo] = await withCheckedContinuation({ c in WidgetCenter.shared.getCurrentConfigurations { c.resume(returning: try? $0.get()) } }) else { return }
            var seen = Set<String>(), out: [WidgetSpot] = []
            for i in infos {
                guard let slot = WidgetShelf.slot(of: i.kind) else { continue }
                let s = WidgetSpot(size: SiliconWidgetView.size(i.family), pin: i.widgetConfigurationIntent(of: SiliconWidgetChoice.self)?.widget?.id, slot: slot)
                if seen.insert(s.id).inserted { out.append(s) }
            }
            out.sort { $0.id < $1.id }
            guard out != told[who] else { return }
            guard let j = try? await Api.of(who).put("/api/phone/devices/\(Beetle.macs.of(who).device.enc)/spots", .of(["spots": JSON.array(out.map(\.json))])) else { return }
            guard all.contains(who) else { return }
            told[who] = out
            var m = WidgetShelf.every().of[WidgetShelf.name(who)] ?? .init(signedIn: true)
            m.at = WidgetShelf.now
            if j["widgets"].arrayOrNil != nil { m.widgets = j.list("widgets", SiliconWidget.init) }
            m.spots = (j["spots"].object ?? [:]).compactMapValues(\.string)
            if WidgetShelf.save(m, of: who, among: all) { WidgetCenter.shared.reloadAllTimelines() }
        }
    }

    /// A widget was used (it rings a bell), or the app came back: what waits goes to Beetle.
    func flush() {
        let all = WidgetShelf.events()
        guard !all.isEmpty, Beetle.repo.signedIn else { return }
        if sending { again = true; return }
        sending = true
        Task {
            // Each to the account whose silicon made that widget, whichever is in front.
            let every = WidgetShelf.every()
            for (name, its) in Dictionary(grouping: all, by: { every.owner(of: $0.s("widget")) }) {
                guard let who = self.all.first(where: { WidgetShelf.name($0) == name }) ?? (name == "" ? SessionStore.shared.owner : nil) else { WidgetShelf.done(its); continue }
                do {
                    try await Api.of(who).post("/api/phone/events", .of(["device": Beetle.macs.of(who).device, "events": JSON.array(its)]))
                    WidgetShelf.done(its)
                } catch let e as ApiError where !e.offline && e.status < 500 { WidgetShelf.done(its) } catch {}
            }
            sending = false
            if again { again = false; flush() }
        }
    }

    private func listen() {
        guard !listening else { return }
        listening = true
        CFNotificationCenterAddObserver(CFNotificationCenterGetDarwinNotifyCenter(), nil, { _, _, _, _, _ in Task { @MainActor in Beetle.widgets.flush() } },
                                        WidgetShelf.bell as CFString, nil, .deliverImmediately)
    }

    #if DEBUG
    /// `-beetle_widget_pictures <folder>` draws each widget there, in every size, light and dark: a widget
    /// on the desktop needs a signed build and someone to put it there.
    private func draw(_ widgets: [SiliconWidget]) {
        guard let to = UserDefaults.standard.string(forKey: "beetle_widget_pictures").map({ URL(fileURLWithPath: $0) }) else { return }
        for w in widgets {
            for (family, size) in [(WidgetFamily.systemSmall, CGSize(width: 165, height: 165)), (.systemMedium, CGSize(width: 345, height: 165)), (.systemLarge, CGSize(width: 345, height: 345))] {
                for scheme in [ColorScheme.light, .dark] {
                    let view = SiliconWidgetView(kind: .made, widget: w, family: family, live: false)
                        .frame(width: size.width, height: size.height).background(Ui.background).clipShape(Squircle(22)).environment(\.colorScheme, scheme)
                    let host = NSHostingView(rootView: view)
                    host.appearance = NSAppearance(named: scheme == .dark ? .darkAqua : .aqua)
                    host.frame = CGRect(origin: .zero, size: size)
                    host.layoutSubtreeIfNeeded()
                    guard let r = host.bitmapImageRepForCachingDisplay(in: host.bounds) else { continue }
                    host.cacheDisplay(in: host.bounds, to: r)
                    let name = "\(w.key.replacingOccurrences(of: "/", with: "-"))-\(SiliconWidgetView.size(family))-\(scheme == .dark ? "dark" : "light").png"
                    try? r.representation(using: .png, properties: [:])?.write(to: to.appendingPathComponent(name))
                }
            }
        }
    }
    #endif
}
