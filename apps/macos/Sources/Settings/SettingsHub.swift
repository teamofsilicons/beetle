import SwiftUI

extension EnvironmentValues {
    private struct InSettings: EnvironmentKey { static let defaultValue = false }
    /// A page that is drawn in Settings, which say on top which page it is.
    var inSettings: Bool { get { self[InSettings.self] } set { self[InSettings.self] = newValue } }
}

/// Settings: everything of Beetle that is not a chat. The sections on the left, with a search that finds any one setting;
/// the open one beside them. Each has an address (`beetle://settings/<section>`).
struct SettingsHub: View {
    private var place = SettingsPlace.shared
    private var spot: SettingsSpot { place.at }

    var body: some View {
        HStack(spacing: 0) {
            SettingsSide().frame(width: 224)
            Ui.border.frame(width: 1)
            VStack(spacing: 0) {
                SettingsTop()
                Ui.borderSubtle.frame(height: 1)
                page.frame(maxWidth: .infinity, maxHeight: .infinity).environment(\.inSettings, true)
            }
        }
        .background(Ui.background)
        .overlay { ToastHost(says: false) }
    }

    @ViewBuilder private var page: some View {
        switch spot.inside {
        case .usage?: UsagePage()
        case .terminals?: TerminalsPage()
        case .device(let id)?: DevicePage(id: id).id(id)
        case .silicon(let h, let part)?: SiliconPage(handle: h, part: part).id(h)
        case .org(let r)?: orgPage(r)
        case .models?, nil:
            switch spot.section {
            case .org: orgPage(OrgRoute(.overview))
            case .home: HomePage()
            case .computer: ComputerPage()
            default: SettingsColumn { section }.id(spot.section)
            }
        }
    }

    private func orgPage(_ r: OrgRoute) -> some View { SettingsColumn { OrgPageView(route: r) }.id(r) }

    @ViewBuilder private var section: some View {
        switch spot.section {
        case .general: GeneralSettings()
        case .notifications: NotificationSettings()
        case .calls: CallSettings()
        case .storage: StorageSettings()
        case .silicons: SiliconSettings()
        case .widgets: WidgetSettings()
        case .account: AccountSettings()
        case .privacy: CountedPart(); OwnActivity()
        case .devices: DevicesPart()
        case .updates: UpdatesPart()
        case .help: HelpSettings()
        case .home, .computer, .org: EmptyView()
        }
    }
}

/// A section's settings in a readable column. The one that was looked for is brought into sight.
struct SettingsColumn<Content: View>: View {
    @ViewBuilder var content: () -> Content

    var body: some View {
        ScrollViewReader { to in
            ScrollView {
                VStack(alignment: .leading, spacing: 0) { content() }
                    .frame(maxWidth: 680, alignment: .leading).padding(.horizontal, 28).padding(.bottom, 44).frame(maxWidth: .infinity)
            }
            .bringsPointed(to)
        }
    }
}

extension View {
    /// Brings the setting that is looked for into sight, once its rows are there.
    func bringsPointed(_ to: ScrollViewProxy) -> some View {
        onChange(of: SettingsPlace.shared.pointed, initial: true) { _, at in
            guard let at else { return }
            DispatchQueue.main.async { withAnimation(.smooth(duration: 0.25)) { to.scrollTo(at, anchor: .center) } }
        }
    }
}

extension View {
    /// A setting that search and links lead to by this name: lit for a moment when they do.
    func setting(_ at: String) -> some View { modifier(SettingMark(at: at)) }
}

private struct SettingMark: ViewModifier {
    var at: String
    @State private var lit = false
    func body(content: Content) -> some View {
        let here = SettingsPlace.shared.pointed == at
        content.background(lit ? Ui.accentSubtle : .clear).id(at)
            .task(id: here) {
                guard here else { return }
                withAnimation(.easeOut(duration: 0.2)) { lit = true }
                try? await Task.sleep(for: .milliseconds(1400))
                withAnimation(.easeOut(duration: 0.6)) { lit = false }
                SettingsPlace.shared.seen(at)
            }
    }
}

// ---------- the top: where one is, and the way out ----------

private struct SettingsTop: View {
    private var place = SettingsPlace.shared

    var body: some View {
        HStack(spacing: 6) {
            crumb("Settings", on: false) { place.show(SettingsSpot(.general)) }
            step
            if let r = place.at.org {
                crumb(Beetle.repo.me?.org?.name ?? r.section.label, on: false) { place.show(SettingsSpot(OrgRoute(.overview))) }
                step
                crumb(r.section.label, on: r.at == nil) { place.show(SettingsSpot(OrgRoute(r.section))) }
                if r.at != nil { step; crumb(r.title, on: true) {} }
            } else {
                crumb(place.at.section.label, on: place.at.inside == nil) { place.show(SettingsSpot(place.at.section)) }
                if let more { step; crumb(more, on: true) {} }
            }
            Spacer(minLength: 12)
            if place.at.inside == nil { RestoreDefaults(section: place.at.section) }
            IconBtn(Ph.x, "Close Settings", tint: Ui.secondary) { place.close() }
        }
        .padding(.leading, 22).padding(.trailing, 12).frame(height: Bar.height)
    }

    private var step: some View { PhIcon(Ph.caretRight, size: 11, tint: Ui.faint) }
    private func crumb(_ name: String, on: Bool, _ go: @escaping () -> Void) -> some View {
        Button(action: go) { Text(verbatim: name).type(Txt.label.color(on ? Ui.ink : Ui.textMuted)).lineLimit(1) }.buttonStyle(PlainPress()).allowsHitTesting(!on)
            .accessibilityAddTraits(on ? .isHeader : [])
    }

    private var more: String? {
        switch place.at.inside {
        case nil, .models?: return nil
        case .org?: return nil
        case .usage?: return "Usage"
        case .terminals?: return "Terminals"
        case .device(let id)?: return DeviceBook.shared.device(id)?.name ?? "Device"
        case .silicon(let h, _)?: return Beetle.repo.silicon(h)?.name ?? h
        }
    }
}

/// Puts a section back as Beetle ships it, there only once something in it is changed.
private struct RestoreDefaults: View {
    var section: MacSection
    @Bindable private var prefs = Prefs.shared
    init(section: MacSection) { self.section = section }

    private var changed: Bool {
        switch section {
        case .general: return prefs.appearance != "system" || !prefs.enterSends || prefs.chatSize != .usual
        case .notifications: return !prefs.notify || !prefs.notifyWords || !prefs.sounds || prefs.still != MacQuiet()
        case .calls: return prefs.ringHere == false
        default: return false
        }
    }

    var body: some View {
        if changed {
            Btn("Restore defaults", look: .ghost, icon: Ph.arrowCounterClockwise) {
                switch section {
                case .general: prefs.appearance = "system"; prefs.enterSends = true; ChatSize.use(.usual); Appearance.apply()
                case .notifications: prefs.notify = true; prefs.notifyWords = true; prefs.sounds = true; prefs.still = MacQuiet()
                case .calls: prefs.ringHere = nil
                default: break
                }
            }
        }
    }
}

// ---------- the sections, and the search ----------

private struct SettingsSide: View {
    @Bindable private var place = SettingsPlace.shared
    @State private var chosen = 0
    @State private var things: [SettingThing] = []
    @FocusState private var looking: Bool

    /// The section that is open, by the name its row has here: the list is taller than the window, and it is scrolled to it.
    private var here: String { place.at.org.map { "org \($0.section.rawValue)" } ?? "section \(place.at.section.rawValue)" }
    private var found: [SettingThing] { SettingsFind.find(place.words, in: things) }

    var body: some View {
        VStack(spacing: 0) {
            search.padding(.horizontal, 10).padding(.top, 10).padding(.bottom, 8)
            ScrollViewReader { to in
                ScrollView {
                    VStack(alignment: .leading, spacing: 1) {
                        if place.words.isBlank { sections } else { results }
                    }
                    .padding(.horizontal, 10).padding(.bottom, 12)
                }
                .onChange(of: chosen) { _, n in to.scrollTo("found \(n)") }
                .onChange(of: here, initial: true) { _, n in if place.words.isBlank { DispatchQueue.main.async { to.scrollTo(n) } } }
            }
            me
        }
        .background(Ui.canvas)
        .onChange(of: place.finding) { looking = true }
        .onChange(of: place.words) { old, new in
            chosen = 0
            if old.isBlank, !new.isBlank { things = SettingsFind.all() }
        }
    }

    private var search: some View {
        HStack(spacing: 7) {
            PhIcon(Ph.magnifyingGlass, size: 15, tint: Ui.textMuted)
            TextField("", text: $place.words, prompt: Text("Search settings").foregroundStyle(Ui.faint))
                .textFieldStyle(.plain).type(Txt.body).focused($looking)
                .onSubmit { open(chosen) }
                .onKeyPress(.downArrow) { chosen = min(chosen + 1, max(0, found.count - 1)); return .handled }
                .onKeyPress(.upArrow) { chosen = max(0, chosen - 1); return .handled }
                .accessibilityLabel("Search settings")
            if place.words.isEmpty {
                Text("/").type(Txt.tiny).frame(width: 18, height: 18).background(Ui.background, in: Squircle(5)).overlay { Squircle(5).strokeBorder(Ui.border) }.accessibilityHidden(true)
            } else {
                Button { place.words = "" } label: { PhIcon(Ph.x, size: 11, tint: Ui.textMuted).frame(width: 18, height: 18) }.buttonStyle(RoundPress()).accessibilityLabel("Clear")
            }
        }
        .padding(.leading, 9).padding(.trailing, 7).frame(height: 32)
        .background(Ui.muted, in: Squircle(9))
        .overlay { Squircle(9).strokeBorder(looking ? Ui.accent.opacity(0.55) : .clear, lineWidth: 1.5) }
        .contentShape(Rectangle()).onTapGesture { looking = true }
    }

    @ViewBuilder private var sections: some View {
        ForEach(MacSection.Group.allCases, id: \.self) { g in
            let these = MacSection.allCases.filter { $0.group == g && $0.here }
            if !these.isEmpty {
                if g != .first { Text(verbatim: g == .org ? Beetle.repo.me?.org?.name ?? g.rawValue : g.rawValue).type(Txt.tiny.size(11.5)).padding(.leading, 10).padding(.top, 14).padding(.bottom, 4).accessibilityAddTraits(.isHeader) }
                if g == .org { ForEach(OrgSection.mine) { s in orgRow(s).id("org \(s.rawValue)") } } else { ForEach(these) { s in row(s).id("section \(s.rawValue)") } }
            }
        }
    }

    private func orgRow(_ s: OrgSection) -> some View {
        let on = place.at.org?.section == s
        return Button { place.show(SettingsSpot(OrgRoute(s))) } label: {
            HStack(spacing: 9) {
                PhIcon(s.icon, size: 17, tint: on ? Ui.ink : Ui.secondary)
                Text(s.label).type(Txt.body.weight(on ? 550 : 450).color(on ? Ui.ink : Ui.secondary)).lineLimit(1)
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 10).frame(height: 32).background(on ? Ui.pressed : .clear, in: Squircle(8))
        }
        .buttonStyle(RowPress(radius: 8)).accessibilityAddTraits(on ? .isSelected : [])
    }

    private func row(_ s: MacSection) -> some View {
        let on = place.at.section == s
        return Button { place.show(SettingsSpot(s)) } label: {
            HStack(spacing: 9) {
                PhIcon(s.icon, size: 17, tint: on ? Ui.ink : Ui.secondary)
                Text(s.label).type(Txt.body.weight(on ? 550 : 450).color(on ? Ui.ink : Ui.secondary)).lineLimit(1)
                Spacer(minLength: 0)
                mark(s)
            }
            .padding(.horizontal, 10).frame(height: 32)
            .background(on ? Ui.pressed : .clear, in: Squircle(8))
        }
        .buttonStyle(RowPress(radius: 8)).accessibilityAddTraits(on ? .isSelected : [])
    }

    /// What waits in a section, beside its name.
    @ViewBuilder private func mark(_ s: MacSection) -> some View {
        let waits = s == .computer ? Beetle.mac.wishes.count + Beetle.mac.requests.count : 0
        if waits > 0 { Text("\(waits)").type(Txt.tiny.color(.white).weight(600)).padding(.horizontal, 5).frame(minWidth: 17, minHeight: 17).background(Ui.accentFill, in: Capsule()) }
        else if s == .home, FootSay.trouble(Beetle.repo.home, member: Beetle.repo.me?.can.home == true) != nil { PhIcon(Ph.warningCircle, size: 15, tint: Ui.warning) }
        else if s == .updates, Beetle.updates.offered != nil { Circle().fill(Ui.accentFill).frame(width: 7, height: 7).accessibilityLabel("An update waits") }
    }

    @ViewBuilder private var results: some View {
        let found = found
        if found.isEmpty { Text("Nothing for “\(place.words)”").type(Txt.small).padding(.top, 24).frame(maxWidth: .infinity) }
        ForEach(Array(found.enumerated()), id: \.offset) { i, t in
            Button { open(i) } label: {
                HStack(spacing: 9) {
                    PhIcon(t.spot.org?.section.icon ?? t.spot.section.icon, size: 17, tint: Ui.secondary)
                    VStack(alignment: .leading, spacing: 0) {
                        Text(verbatim: t.title).type(Txt.label).lineLimit(2).multilineTextAlignment(.leading)
                        if t.place != t.title { Text(t.place).type(Txt.tiny) }
                    }
                    Spacer(minLength: 0)
                }
                .padding(.horizontal, 10).padding(.vertical, 6)
                .background(i == chosen ? Ui.pressed : .clear, in: Squircle(8))
            }
            .buttonStyle(RowPress(radius: 8)).id("found \(i)").accessibilityAddTraits(i == chosen ? .isSelected : [])
        }
    }

    private func open(_ i: Int) {
        let found = found
        guard found.indices.contains(i) else { return }
        looking = false
        place.show(found[i].spot, at: found[i].at)
    }

    @ViewBuilder private var me: some View {
        if let a = Beetle.repo.me?.account {
            Ui.borderSubtle.frame(height: 1).padding(.horizontal, 10)
            Button { place.show(SettingsSpot(.account)) } label: {
                HStack(spacing: 9) { Avatar(a.who, size: 26); Text(a.who.label).type(Txt.label).lineLimit(1); Spacer(minLength: 0) }.padding(.horizontal, 8).frame(height: 40)
            }
            .buttonStyle(RowPress(radius: 9)).padding(8)
        }
    }
}
