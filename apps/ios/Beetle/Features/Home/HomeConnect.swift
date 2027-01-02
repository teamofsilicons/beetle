import SwiftUI
import UIKit
import AuthenticationServices

// Signing an AI account in from a phone. The steps are Shared/Home/ConnectSteps.swift's. Here the provider's page
// opens over Beetle, with Safari's own sign-ins, so Beetle stays in front and goes on asking whether it went through;
// what was copied there is pasted here with one tap.

/// What the sheet is for: a provider, and which account of it (none: a new one). Or one that was left half way.
struct ConnectTo: Identifiable {
    let id = UUID()
    var steps: ConnectSteps
    var resumed = false
    @MainActor init(_ p: Provider, account: String? = nil) { steps = ConnectSteps(p, account: account) }
    @MainActor init(left: ConnectSteps) { steps = left; resumed = true }
}

struct HomeConnectSheet: View {
    var to: ConnectTo
    /// The account that was connected, or nil when it was left.
    var done: (String?) -> Void
    @State private var page = SignInPage()
    /// What the clipboard held when the page was opened: another number now means something was copied there.
    @State private var held = UIPasteboard.general.changeCount
    @State private var copied = false
    @Environment(\.scenePhase) private var phase
    private var steps: ConnectSteps { to.steps }
    private var p: Provider { steps.provider }

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            HStack(spacing: 12) {
                ProviderMark(id: p.id, size: 24).frame(width: 44, height: 44).background(Ui.muted, in: Shapes.control)
                VStack(alignment: .leading, spacing: 1) {
                    Text("Connect \(p.name)").type(Txt.title)
                    if let way = steps.way { Text(verbatim: way.label).type(Txt.small) }
                }
            }
            .accessibilityElement(children: .combine).accessibilityAddTraits(.isHeader)
            switch steps.kind {
            case .choose: ways
            case .starting: HStack(spacing: 10) { Dots(dot: 4); Text("Starting the sign-in…").type(Txt.body) }.padding(.vertical, 20)
            case .code: code
            case .paste: paste
            case .form: form
            case .strange(let what):
                Text("\(p.name) asks for something this Beetle doesn’t know yet (\(what)). Update Beetle, or connect it on a computer.").type(Txt.body)
            case .failed(let why): failed(why)
            case .done: HStack(spacing: 10) { PhIcon(Ph.checkCircle, size: 22, tint: Ui.success); Text("\(p.name) is connected.").type(Txt.body) }.padding(.vertical, 20)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 20).padding(.bottom, 8)
        .task { if to.resumed { steps.resume() } else { steps.begin() } }
        .onChange(of: steps.connected) { _, id in if let id { page.close(); Feel.success(); done(id) } }
        .onChange(of: steps.problem) { _, why in if why != nil { page.close(); Feel.warn() } }
        .onChange(of: steps.refused) { _, why in if why != nil { Feel.warn() } }
        .onChange(of: page.open) { _, open in if !open { look() } }
        .onChange(of: phase) { _, now in
            steps.away(now != .active)
            if now == .active { look() }
        }
        .onDisappear { page.close(); steps.leave() }
        // A sign-in that waits is not put away by a finger that slips.
        .interactiveDismissDisabled(steps.busy)
    }

    private func look() { copied = UIPasteboard.general.changeCount != held && UIPasteboard.general.hasStrings }

    private func open(copying code: String? = nil) {
        guard let url = steps.url else { Toast.show("The page to sign in on didn’t come with it. Start again."); return }
        Feel.tap()
        if let code { UIPasteboard.general.string = code }
        held = UIPasteboard.general.changeCount
        copied = false
        // An address that is to be copied can only be read in the browser itself.
        if steps.kind == .paste && !steps.codeOnly { UIApplication.shared.open(url) } else { page.show(url) }
    }

    // ---------- the ways ----------

    private var ways: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("What do you want to use it with?").type(Txt.body.color(Ui.secondary))
            Card {
                let all = p.choices
                ForEach(all) { w in
                    ListRow(w.label, icon: w.method == "api_key" ? Ph.key : w.method == "local" ? Ph.desktop : Ph.userCircle, chevron: true, divider: w != all.last, action: { Feel.tap(); steps.choose(w) })
                }
            }
        }
    }

    // ---------- a code to enter there ----------

    private var code: some View {
        VStack(alignment: .leading, spacing: 14) {
            safe
            Text("Enter this code on \(steps.site)’s page, and approve.").type(Txt.body)
            Button { UIPasteboard.general.string = steps.code; Feel.tap(); Toast.show("Code copied") } label: {
                HStack {
                    Text(verbatim: steps.code).font(.system(size: 26, weight: .semibold, design: .monospaced)).foregroundStyle(Ui.ink).lineLimit(1).minimumScaleFactor(0.6)
                    Spacer(minLength: 8)
                    PhIcon(Ph.copy, size: 20, tint: Ui.secondary)
                }
                .padding(.horizontal, 16).frame(minHeight: 60).background(Ui.muted, in: Shapes.container)
            }
            .buttonStyle(PlainPress())
            .accessibilityLabel("The code is \(steps.code.map(String.init).joined(separator: " "))").accessibilityHint("Copies it")
            Btn("Copy it and open \(steps.site)", look: .accent, icon: Ph.arrowSquareOut, big: true, stretch: true) { open(copying: steps.code) }
            HStack(spacing: 8) { Dots(color: Ui.textMuted, dot: 4); Text(steps.waiting).type(Txt.small) }.frame(minHeight: 24)
            safari
        }
    }

    // ---------- something to bring back ----------

    private var paste: some View {
        VStack(alignment: .leading, spacing: 16) {
            safe
            step(1, "Open \(steps.site) and sign in") {
                Text("Pick your \(steps.yours) and allow access.").type(Txt.small)
                Btn("Open \(steps.site)", look: copied ? .secondary : .accent, icon: Ph.arrowSquareOut, big: true, stretch: true) { open() }
            }
            step(2, steps.codeOnly ? "Copy the code it shows" : "Copy the address you land on") {
                Text(steps.codeOnly ? "Copy all of it, then close the page." : "The page won’t load. That’s expected. Touch the address and copy the whole of it, or the code if it shows one.").type(Txt.small)
            }
            step(3, "Paste it here") {
                if copied {
                    Text("You copied something while you were there.").type(Txt.small.color(Ui.success))
                }
                HStack(spacing: 8) {
                    PasteButton(payloadType: String.self) { got in
                        guard let first = got.first else { return }
                        Task { @MainActor in steps.pasted = first; steps.submit() }
                    }
                    .buttonBorderShape(.roundedRectangle(radius: Ui.rControl)).tint(copied ? Ui.accentFill : Ui.secondary)
                    Field(Binding(get: { steps.pasted }, set: { steps.pasted = $0 }), steps.codeOnly ? "or type the code" : "or type it", submit: .go) { steps.submit() }.asTyped()
                }
                refused
                if !steps.pasted.isBlank { Btn("Connect", look: .accent, busy: steps.busy, big: true, stretch: true) { steps.submit() } }
            }
            if steps.codeOnly { safari }
        }
    }

    // ---------- a key ----------

    private var form: some View {
        VStack(alignment: .leading, spacing: 12) {
            ForEach(steps.asked, id: \.self) { f in
                let name = f.s("name"), value = Binding(get: { steps.fields[name] ?? "" }, set: { steps.fields[name] = $0 })
                VStack(alignment: .leading, spacing: 6) {
                    Text(verbatim: steps.label(f)).type(Txt.small.color(Ui.secondary)).accessibilityHidden(true)
                    HStack(spacing: 8) {
                        Group {
                            if f.b("secret") {
                                SecureField("", text: value, prompt: Text(verbatim: f.s("placeholder").nilIfBlank ?? "Paste it here").foregroundStyle(Ui.faint))
                            } else {
                                TextField("", text: value, prompt: Text(verbatim: f.s("placeholder")).foregroundStyle(Ui.faint)).keyboardType(name.contains("url") ? .URL : .default)
                            }
                        }
                        .type(Txt.mono).tint(Ui.accent).autocorrectionDisabled().asTyped().submitLabel(.go).onSubmit { steps.submit() }
                        .padding(.horizontal, 12).frame(minHeight: 46).background(Ui.muted, in: Shapes.control)
                        .accessibilityLabel(steps.label(f))
                        PasteButton(payloadType: String.self) { got in if let first = got.first { Task { @MainActor in steps.fields[name] = first.trimmingCharacters(in: .whitespacesAndNewlines) } } }
                            .labelStyle(.iconOnly).buttonBorderShape(.roundedRectangle(radius: Ui.rControl)).tint(Ui.secondary)
                    }
                }
            }
            if steps.way?.method == "local" { Text("Your Home has to reach it: an address only this \(Device.noun) or your own network knows won’t work.").type(Txt.small) }
            Text("Kept in your Home, used only by your silicons.").type(Txt.small)
            refused
            Btn("Connect", look: .accent, busy: steps.busy, big: true, stretch: true) { steps.submit() }.disabled(!steps.ready)
        }
    }

    // ---------- the parts ----------

    private func failed(_ why: String) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            Text(verbatim: why).type(Txt.body.color(Ui.coral.ink)).frame(maxWidth: .infinity, alignment: .leading).padding(12).background(Ui.coral.tint, in: Shapes.container)
            Btn("Start again", look: .primary, big: true, stretch: true) { Feel.tap(); copied = false; steps.again() }
        }
    }

    @ViewBuilder private var refused: some View {
        if let why = steps.refused { Text(verbatim: why).type(Txt.small.color(Ui.danger)) }
    }

    private var safe: some View {
        Text("You sign in on \(steps.site)’s own page. Beetle never sees your password.").type(Txt.small)
    }

    /// For a passkey or a password the browser's own window has and this one hasn't.
    private var safari: some View {
        Button { if let u = steps.url { held = UIPasteboard.general.changeCount; UIApplication.shared.open(u) } } label: {
            Text("Open it in the browser instead").type(Txt.small.color(Ui.accent)).frame(minHeight: 36).contentShape(Rectangle())
        }
        .buttonStyle(PlainPress())
    }

    private func step<V: View>(_ n: Int, _ title: String, @ViewBuilder _ v: () -> V) -> some View {
        HStack(alignment: .top, spacing: 12) {
            Text("\(n)").type(Txt.small.color(Ui.accentStrong).weight(650)).frame(width: 26, height: 26).background(Ui.accentSubtle, in: Shapes.avatar).accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 8) { Text(verbatim: title).type(Txt.label).padding(.top, 3); v() }.frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

/// The provider's page over Beetle: the system's own sign-in sheet, which has Safari's sign-ins and passwords.
/// Nothing comes back through it: what was done there is asked of Beetle, or pasted.
@MainActor
@Observable
final class SignInPage: NSObject, ASWebAuthenticationPresentationContextProviding {
    private(set) var open = false
    @ObservationIgnored private var session: ASWebAuthenticationSession?

    func show(_ url: URL) {
        close()
        let s = ASWebAuthenticationSession(url: url, callbackURLScheme: Config.scheme) { [weak self] _, _ in
            Task { @MainActor in self?.session = nil; self?.open = false }
        }
        s.presentationContextProvider = self
        s.prefersEphemeralWebBrowserSession = false
        session = s
        open = s.start()
        if !open { session = nil; UIApplication.shared.open(url) }
    }

    func close() { session?.cancel(); session = nil; open = false }

    nonisolated func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        MainActor.assumeIsolated { Windows.anchor ?? ASPresentationAnchor() }
    }
}
