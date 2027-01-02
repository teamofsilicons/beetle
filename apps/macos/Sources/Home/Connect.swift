import SwiftUI

// Signing an AI account in to the Home. It happens on the provider's own website, in the person's own
// browser; what they bring back differs (a code to enter there, one to paste here, or a key), so the
// steps are shown first. Beetle never sees a password. One that runs many companies' models (OpenCode, Pi)
// can be connected in several ways, and one of them is chosen before that.

struct ConnectSheet: View {
    var provider: Provider
    var account: String?
    /// The account that was connected, or nil when it was left.
    var done: (String?) -> Void
    /// The way chosen, where there are several.
    @State private var way: ConnectWay?
    @State private var step: JSON = .null
    @State private var problem: String?
    @State private var pasted = ""
    @State private var fields: [String: String] = [:]
    @State private var busy = false
    @State private var waiting = "Waiting for approval…"
    @State private var over = false
    @State private var round = 0
    /// Answers where the provider sends the browser at the end, on this Mac, while that can be had (Core/SignInListener.swift).
    @State private var listener: SignInListener?
    /// The browser came back, and the Home is given what it brought.
    @State private var came = false
    @Environment(\.openURL) private var openURL

    var body: some View {
        SheetBody(width: 460) {
            SheetTitle("Connect \(provider.name)") { done(nil) }
            VStack(alignment: .leading, spacing: 16) {
                if asks { ways } else if let problem {
                    Text(verbatim: problem).type(Txt.body.color(Ui.danger)).fixedSize(horizontal: false, vertical: true)
                    Btn("Start again") { self.problem = nil; step = .null; pasted = ""; fields = [:]; round += 1 }
                } else {
                    switch step.s("kind") {
                    case "": HStack(spacing: 10) { Dots(dot: 4); Text("Starting \(provider.name) sign-in…").type(Txt.body) }.padding(.vertical, 20)
                    case "device_code": safe; device
                    case "oauth": safe; if listener != nil || came { back } else { paste }
                    case "form": form
                    default: Text("\(provider.name) asks for something Beetle can’t show here yet (\(step.so("title") ?? step.s("kind"))).").type(Txt.body)
                    }
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 20)
        }
        .task(id: round) { await begin() }
        .onDisappear { listener?.stop(); if !over, !step.isNull { let s = step; Task { _ = try? await Self.post("cancel", s) } } }
    }

    private var site: String { way?.site ?? provider.by?.nilIfBlank ?? provider.name }
    private var yours: String { provider.id == "agy" ? "Google account" : "\(way?.site ?? provider.name) account" }

    private var asks: Bool { way == nil && !provider.choices.isEmpty }

    private var ways: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("What do you want to use it with?").type(Txt.body.color(Ui.secondary))
            ScrollView {
                Card {
                    let all = provider.choices
                    ForEach(all) { w in
                        ListRow(w.label, icon: w.method == "api_key" ? Ph.key : w.method == "local" ? Ph.desktop : Ph.userCircle, chevron: true, divider: w != all.last, action: { way = w; round += 1 })
                    }
                }
            }
            .frame(maxHeight: 420).fixedSize(horizontal: false, vertical: true)
        }
    }

    private var safe: some View {
        HStack(spacing: 12) {
            ProviderMark(id: provider.id, size: 20).frame(width: 36, height: 36).background(Ui.muted, in: Shapes.control)
            Text("You sign in on \(site)’s own page. Beetle never sees your password.").type(Txt.small.color(Ui.secondary)).fixedSize(horizontal: false, vertical: true)
        }
    }

    private var device: some View {
        VStack(alignment: .leading, spacing: 18) {
            row(1, "Copy this code") {
                HStack {
                    Text(verbatim: step.s("userCode")).font(.system(size: 20, weight: .semibold, design: .monospaced)).foregroundStyle(Ui.ink).textSelection(.enabled)
                    Spacer()
                    Btn("Copy", look: .secondary, icon: Ph.copy) { NSPasteboard.general.clearContents(); NSPasteboard.general.setString(step.s("userCode"), forType: .string); Toast.show("Copied") }
                }
                .padding(.horizontal, 14).padding(.vertical, 10).background(Ui.muted, in: Shapes.container)
            }
            row(2, "Open \(site) and enter it") { Text("Sign in with your \(yours) and approve.").type(Txt.small); openSite }
            row(3, "Come back here") { HStack(spacing: 8) { Dots(color: Ui.textMuted, dot: 4); Text(waiting).type(Txt.small) } }
        }
    }

    /// Nothing to copy: the browser comes back by itself.
    private var back: some View {
        VStack(alignment: .leading, spacing: 18) {
            row(1, "Open \(site) and sign in") { Text("Pick your \(yours) and allow access.").type(Txt.small); openSite }
            row(2, "Come back here") {
                HStack(spacing: 8) { Dots(color: Ui.textMuted, dot: 4); Text(came ? "Finishing…" : "Waiting for you to sign in…").type(Txt.small) }
                if !came { Btn("Paste the address instead", look: .ghost) { listener?.stop(); listener = nil } }
            }
        }
    }

    private func listen() {
        listener?.stop()
        came = false
        let l = SignInListener(step["listen"])
        listener = l?.start { address in
            MainActor.assumeIsolated {
                listener = nil
                if let address { came = true; pasted = address; submit() }
            }
        } == true ? l : nil
    }

    private var paste: some View {
        let codeOnly = step.b("codeOnly")
        return VStack(alignment: .leading, spacing: 18) {
            row(1, "Open \(site) and sign in") { Text("Pick your \(yours) and allow access.").type(Txt.small); openSite }
            row(2, codeOnly ? "Copy the code it shows" : "Copy the address you land on") {
                Text(codeOnly ? "Copy all of it." : "The page won’t load. That’s expected. Copy the whole address from the address bar, or the code if it shows one.").type(Txt.small).fixedSize(horizontal: false, vertical: true)
            }
            row(3, "Paste it here") {
                HStack(spacing: 8) {
                    Field($pasted, codeOnly ? "Paste the code" : "Paste the address or code", mono: true, onSubmit: submit)
                    Btn("Connect", look: .accent, busy: busy, action: submit).disabled(pasted.isBlank)
                }
            }
        }
    }

    private var form: some View {
        VStack(alignment: .leading, spacing: 12) {
            ForEach(step["fields"].array, id: \.self) { f in
                let one = way?.method == "api_key" && step["fields"].array.count == 1
                let name = f.s("name"), value = Binding(get: { fields[name] ?? "" }, set: { fields[name] = $0 })
                VStack(alignment: .leading, spacing: 5) {
                    Text(verbatim: one ? way!.label : f.s("label")).type(Txt.small.color(Ui.secondary)).accessibilityHidden(true)
                    if f.b("secret") {
                        SecureField("", text: value, prompt: Text(verbatim: f.s("placeholder")).foregroundStyle(Ui.faint)).textFieldStyle(.plain).type(Txt.mono).padding(.horizontal, 10).frame(height: 32).background(Ui.muted, in: Squircle(9))
                            .accessibilityLabel(one ? way!.label : f.s("label")).onSubmit(submit)
                    } else { Field(value, f.s("placeholder"), mono: true, onSubmit: submit).accessibilityLabel(f.s("label")) }
                }
            }
            Text("Kept in your Home, used only by your silicons.").type(Txt.small)
            HStack { Spacer(); Btn("Connect", look: .accent, busy: busy, action: submit).keyboardShortcut(.defaultAction).disabled(step["fields"].array.contains { $0.b("required") && (fields[$0.s("name")] ?? "").isBlank }) }
        }
    }

    private var openSite: some View {
        Btn("Open \(site)", icon: Ph.arrowSquareOut) { if let u = URL(string: step.s("url")), u.scheme == "https" { openURL(u) } }
    }

    private func row<V: View>(_ n: Int, _ title: String, @ViewBuilder _ v: () -> V) -> some View {
        HStack(alignment: .top, spacing: 12) {
            Text("\(n)").type(Txt.small.color(Ui.accentStrong).weight(650)).frame(width: 24, height: 24).background(Ui.accentSubtle, in: Shapes.avatar)
            VStack(alignment: .leading, spacing: 8) { Text(verbatim: title).type(Txt.label).padding(.top, 3); v() }.frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    // ---------- talking to the Home ----------

    private static func post(_ action: String, _ step: JSON, _ more: JSON = .object([:])) async throws -> JSON {
        try await Beetle.api.post("/api/home/auth", JSON.of(["action": action, "account": step["account"], "step": step["id"]]).merging(more))
    }

    private func took(_ r: JSON) -> Bool {
        guard r.s("kind") == "done" else { return false }
        over = true
        listener?.stop()
        listener = nil
        if r.s("status") == "authenticated" { done(r.so("account") ?? "") } else { problem = r.so("message")?.nilIfBlank ?? "That sign-in didn’t go through." }
        return true
    }

    private func begin() async {
        guard !asks else { return }
        over = false
        do {
            let s = try await Beetle.api.post("/api/home/connect", .of(["plugin": provider.plugin, "account": step.so("account") ?? account, "method": way?.method, "slot": way?.slot, "listens": true]))["step"]
            if Task.isCancelled { _ = try? await Self.post("cancel", s); return }
            if took(s) { return }
            step = s
            listen()
        } catch { if !Task.isCancelled { problem = error.saying }; return }
        guard step.s("kind") == "device_code" else { return }
        var misses = 0
        while !Task.isCancelled && !over {
            try? await Task.sleep(for: .milliseconds(max(1500, step.i("every"))))
            if Task.isCancelled || over { return }
            do {
                if took(try await Self.post("poll", step)) { return }
                misses = 0; waiting = "Waiting for approval…"
            } catch {
                misses += 1
                if misses >= 3 || (error as? ApiError)?.status == 400 { over = true; problem = error.saying; return }
                waiting = "Connection interrupted. Retrying…"
            }
        }
    }

    private func submit() {
        guard !busy else { return }
        let form = step.s("kind") == "form"
        if form ? step["fields"].array.contains(where: { $0.b("required") && (fields[$0.s("name")] ?? "").isBlank }) : pasted.isBlank { return }
        busy = true
        Task {
            defer { busy = false; if !over { came = false } }
            do {
                let more: JSON = form ? .of(["fields": JSON.object(fields.mapValues { .string($0.trimmingCharacters(in: .whitespacesAndNewlines)) })]) : .of(["code": pasted])
                if !took(try await Self.post("submit", step, more)) { Toast.show(form ? "That wasn’t accepted. Check it and try again." : "Not finished yet. Check what you pasted and try again.") }
            } catch {
                if (error as? ApiError)?.code == "sign_in_over" { over = true; problem = error.saying } else { Toast.show(error.saying) }
            }
        }
    }
}

/// A few messages straight to one account, to see that it answers. Kept nowhere: the session ends with the sheet.
struct TrySheet: View {
    var provider: Provider
    var account: HomeAccount
    var standIn: Bool
    var close: () -> Void
    @State private var models: [HomeModel]?
    @State private var problem: String?
    @State private var model = ""
    @State private var key: String?
    @State private var text = ""
    @State private var lines: [Line] = []
    @State private var busy = false
    struct Line: Identifiable { let id = UUID(); var mine: Bool; var text: String; var note: String?; var bad = false }

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 10) {
                ProviderMark(id: provider.id)
                VStack(alignment: .leading, spacing: 0) { Text(verbatim: account.name).type(Txt.title); Text("A chat to try it, kept nowhere").type(Txt.small) }
                Spacer()
                if let models, !models.isEmpty {
                    Menu { ForEach(models) { m in Button(m.label) { model = m.address } } } label: { PickLabel(text: models.first { $0.address == model }?.label ?? "Model") }
                        .plainMenu().frame(width: 180).disabled(key != nil || busy)
                }
                IconBtn(Ph.x, "Close", tint: Ui.textMuted, size: 26, action: close)
            }
            .padding(16)
            Ui.borderSubtle.frame(height: 1)
            ScrollView {
                VStack(spacing: 8) {
                    if let problem { Empty(Ph.warningCircle, "It can’t be tried", problem) { Btn("Try again", look: .secondary) { Task { await load() } } } }
                    else if models == nil { Dots().padding(60) }
                    else if lines.isEmpty { Empty(Ph.chatsCircle, "Say something", standIn ? "This account gives simulated replies." : "Messages go directly to this account and count toward its usage.") }
                    ForEach(lines) { l in
                        VStack(alignment: l.mine ? .trailing : .leading, spacing: 3) {
                            Text(verbatim: l.text).type(Txt.bubble.color(l.bad ? Ui.danger : l.mine ? .white : Ui.ink)).textSelection(.enabled)
                                .padding(.horizontal, 12).padding(.vertical, 7).background(l.bad ? Ui.coral.tint : l.mine ? Ui.accentFill : Ui.otherBubble, in: Squircle(Ui.bubble))
                            if let n = l.note { Text(verbatim: n).type(Txt.tiny).padding(.horizontal, 8) }
                        }
                        .frame(maxWidth: .infinity, alignment: l.mine ? .trailing : .leading).padding(l.mine ? .leading : .trailing, 60)
                    }
                    if busy { Dots().frame(maxWidth: .infinity, alignment: .leading).padding(8) }
                }
                .padding(16)
            }
            .defaultScrollAnchor(.bottom)
            HStack(spacing: 8) {
                Field($text, "Send a test message", onSubmit: send)
                ChatBoxButton(Ph.arrowUp, "Send", tint: Ui.onPrimary, fill: Ui.primary, side: 32, shape: Squircle(9), action: send).disabled(busy || text.isBlank || model.isEmpty)
            }
            .padding(12)
        }
        .frame(width: 520, height: 520).background(Ui.background)
        .background { Button("") { close() }.keyboardShortcut(.cancelAction).opacity(0).accessibilityHidden(true) }
        .task { await load() }
        .onDisappear { if let key { Task { _ = try? await Beetle.api.delete("/api/home/chats/\(key.enc)") } } }
    }

    private func load() async {
        problem = nil
        do {
            let all = try await Beetle.api.get("/api/home/targets").array.map(HomeModel.init).filter { $0.account == account.id }
            models = all
            model = all.first?.address ?? ""
            if all.isEmpty { problem = "This account has no available models yet. Check its sign-in and refresh Home." }
        } catch { problem = error.saying }
    }

    private func send() {
        let say = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !busy, !say.isEmpty, !model.isEmpty else { return }
        text = ""; busy = true
        lines.append(.init(mine: true, text: say))
        Task {
            defer { busy = false }
            do {
                if key == nil { key = try await Beetle.api.post("/api/home/chats", .of(["account": account.id, "address": model])).so("key") }
                let r = try await Beetle.api.post("/api/home/chats/\((key ?? "").enc)", .of(["text": say]))
                lines.append(.init(mine: false, text: r.s("text"), note: "\(models?.first { $0.address == model }?.label ?? model) · \(r.i("ms")) ms"))
            } catch {
                if let k = key { key = nil; _ = try? await Beetle.api.delete("/api/home/chats/\(k.enc)") }
                lines.append(.init(mine: false, text: error.saying, note: "The next message starts a new chat.", bad: true))
                if text.isEmpty { text = say }
            }
        }
    }
}
