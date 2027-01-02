import SwiftUI

// A group's page: its picture, name and what it is about, calling it, its people and who is there now, its link and
// who asks to come in, what was shared and pinned, muting it, who may change what, leaving it and ending it. Each part
// shows only what the one who looks may do; Beetle says what that is. The same on a Mac (beside the chat), an iPhone
// and an iPad, in the same order and words as on the web (web/group.js).

/// What the page hands on to the app around it. Nil: there is no such thing now.
struct GroupDoes {
    var call: (() -> Void)?
    var video: (() -> Void)?
    var search: (() -> Void)?
    var shared: ((SharedKind) -> Void)?
    var pins: (() -> Void)?
}

struct GroupPage: View {
    var g: GroupModel
    /// What silicons added to this chat's look.
    var look: ChatStandard
    var does: GroupDoes

    static let first = 8          // people shown before "Show all"
    static let many = 12          // more than this, and they can be searched

    private enum Ask: Identifiable {
        case takeOut(Who), withdraw(Who), newLink, clear, leave, end
        var id: String {
            switch self {
            case .takeOut(let w): return "out-\(w.id)"
            case .withdraw(let w): return "withdraw-\(w.id)"
            case .newLink: return "link"
            case .clear: return "clear"
            case .leave: return "leave"
            case .end: return "end"
            }
        }
    }
    private enum Up: Identifiable {
        case picture, add, heir, about(Who)
        var id: String {
            switch self {
            case .picture: return "picture"
            case .add: return "add"
            case .heir: return "heir"
            case .about(let w): return w.id
            }
        }
    }
    @State private var asking: Ask?
    @State private var up: Up?
    @State private var all = false
    @State private var q = ""

    var body: some View {
        ScrollView {
            if let info = g.info {
                VStack(spacing: 0) {
                    hero(info)
                    waiting
                    people(info)
                    linkPart(info)
                    shared
                    quiet
                    looks
                    rules(info)
                    going(info)
                }
                .padding(.horizontal, Fit.pointer ? 16 : 14).padding(.bottom, 32)
            } else if let problem = g.problem {
                Empty(g.out ? Ph.usersThree : Ph.warningCircle, g.out ? problem : "This can’t be read right now", g.out ? nil : problem) {
                    if !g.out { Btn("Try again", look: .secondary) { Task { await g.load() } } }
                }
                .padding(.top, 60)
            } else {
                Dots(color: Ui.faint).frame(maxWidth: .infinity).padding(.top, 90)
            }
        }
        .beetleSheet(item: $up) { sheet($0) }
        .alert(title(asking), isPresented: Binding(get: { asking != nil }, set: { if !$0 { asking = nil } }), presenting: asking) { a in
            Button(yes(a), role: a.id == "link" ? nil : .destructive) { go(a) }
            Button("Cancel", role: .cancel) {}
        } message: { a in if let t = text(a) { Text(verbatim: t) } }
    }

    // ---------- who it is ----------

    private func face(_ info: ChatInfo) -> Who { Who(id: g.cid, name: info.title, pfp: info.pfp) }

    private func hero(_ info: ChatInfo) -> some View {
        VStack(spacing: 0) {
            Group {
                if info.mayPicture {
                    Button { Feel.tap(); up = .picture } label: {
                        Avatar(face(info), size: 112, group: true)
                            .overlay(alignment: .bottomTrailing) {
                                PhIcon(Ph.camera, size: 17, tint: Ui.ink, fill: true).frame(width: 34, height: 34)
                                    .background(Ui.background, in: Circle())
                                    .overlay { Circle().strokeBorder(Ui.border, lineWidth: 1) }
                                    .offset(x: 2, y: 2)
                            }
                    }
                    .buttonStyle(PlainPress())
                    .tip("Change the picture")
                } else { Avatar(face(info), size: 112, group: true) }
            }
            .padding(.top, Fit.pointer ? 14 : 20)
            GroupWords(value: info.title, name: "Name", style: Txt.heading.size(Fit.pointer ? 22 : 26), most: 120, may: info.mayName) { v in await g.rename(v) }
                .padding(.top, 12)
            if info.mayDescribe || !info.description.isBlank {
                GroupWords(value: info.description, name: "Description", empty: "Add a description", hint: "What is this group about?", style: Txt.body.color(Ui.secondary), most: 4000, may: info.mayDescribe, long: true) { v in await g.describe(v) }
                    .padding(.top, 2)
            }
            HStack(spacing: 8) {
                Text(verbatim: info.count.words).type(Txt.small)
                if g.here.count > 1 {
                    HStack(spacing: 5) {
                        Circle().fill(Ui.green.fill).frame(width: 7, height: 7)
                        Text(verbatim: "\(g.here.count) here now").type(Txt.small.color(Ui.green.ink)).contentTransition(.numericText())
                    }
                }
            }
            .padding(.top, 6)
            .accessibilityElement(children: .combine)
            acts(info).padding(.top, 18)
        }
        .frame(maxWidth: .infinity)
    }

    private func acts(_ info: ChatInfo) -> some View {
        HStack(spacing: 8) {
            if let call = does.call { act(Ph.phone, "Call", call) }
            if let video = does.video { act(Ph.videoCamera, "Video", video) }
            if let search = does.search { act(Ph.magnifyingGlass, "Search", search) }
            if info.mayInvite { act(Ph.userPlus, "Add") { up = .add } } else if let shared = does.shared { act(Ph.images, "Shared") { shared(.all) } }
        }
    }

    private func act(_ icon: String, _ words: String, _ run: @escaping () -> Void) -> some View { ActTile(icon: icon, words: words, run: run) }

    // ---------- its people ----------

    @ViewBuilder private var waiting: some View {
        if let asks = g.link?.requests, !asks.isEmpty {
            SectionLabel(asks.count > 1 ? "Waiting to join · \(asks.count)" : "Waiting to join")
            Card {
                ForEach(asks) { a in
                    VStack(spacing: 10) {
                        HStack(spacing: 12) {
                            Avatar(a.who, size: Fit.face)
                            VStack(alignment: .leading, spacing: 0) {
                                Text(verbatim: a.who.label).type(Txt.label).lineLimit(1)
                                Text(verbatim: a.who.id).type(Txt.tiny).lineLimit(1)
                            }
                            Spacer(minLength: 0)
                        }
                        HStack(spacing: 8) {
                            Btn("Decline", look: .secondary, stretch: true) { Task { await g.answer(a, false) } }
                            Btn("Accept", look: .accent, busy: g.busy == a.id, stretch: true) { Task { await g.answer(a, true) } }
                        }
                        .disabled(g.busy != nil)
                    }
                    .padding(.horizontal, 14).padding(.vertical, 12)
                    if a.id != asks.last?.id { line }
                }
            }
        }
    }

    private var line: some View { Ui.borderSubtle.frame(height: 1).padding(.leading, 14) }

    @ViewBuilder private func people(_ info: ChatInfo) -> some View {
        let inside = info.sorted(here: Set(g.here.keys)), invited = info.invited
        let many = inside.count + invited.count > Self.many
        let want = many ? q.trimmingCharacters(in: .whitespaces) : ""
        let fits = { (w: Who) in want.isEmpty || "\(w.name) \(w.id)".localizedCaseInsensitiveContains(want) }
        let whole = all || inside.count <= Self.first + 1 || !want.isEmpty
        let shown = whole ? inside.filter(fits) : Array(inside.prefix(Self.first))
        let asked = whole ? invited.filter { fits($0.who) } : Array(invited.prefix(3))
        SectionLabel("People")
        if many { Field($q, "Search people", icon: Ph.magnifyingGlass).padding(.bottom, 8) }
        Card {
            LazyVStack(spacing: 0) {
                if want.isEmpty, info.mayInvite {
                    ListRow("Add people", divider: !shown.isEmpty, action: { Feel.tap(); up = .add }, leading: {
                        PhIcon(Ph.userPlus, size: 18, tint: Ui.accentStrong).frame(width: Fit.face, height: Fit.face).background(Ui.accentSubtle, in: Shapes.avatar)
                    })
                }
                ForEach(shown) { w in
                    person(w, info)
                    if w.id != shown.last?.id || !asked.isEmpty || !whole { line }
                }
                ForEach(asked) { i in
                    guest(i, info)
                    if i.id != asked.last?.id || !whole { line }
                }
                if !whole {
                    ListRow("Show all \(inside.count + invited.count)", divider: false, action: { withAnimation(.snappy(duration: 0.25)) { all = true } }, trailing: { PhIcon(Ph.caretDown, size: 16, tint: Ui.faint) })
                }
                if !want.isEmpty, shown.isEmpty, asked.isEmpty { Text("Nobody by that name here.").type(Txt.small).padding(16) }
            }
        }
        if !info.named { Text("To change who’s here, start a new group.").type(Txt.small).frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 4).padding(.top, 8) }
    }

    private func person(_ w: Who, _ info: ChatInfo) -> some View {
        let doing = g.here[w.id]
        return HStack(spacing: 12) {
            Avatar(w, size: Fit.face)
                .overlay(alignment: .bottomTrailing) {
                    if doing != nil { Circle().fill(Ui.green.fill).frame(width: 10, height: 10).overlay { Circle().strokeBorder(Ui.raised, lineWidth: 2) }.padding(-1).accessibilityLabel("Here now") }
                }
            VStack(alignment: .leading, spacing: 0) {
                (Text(verbatim: w.label) + Text(verbatim: w.me ? " (you)" : "").foregroundColor(Ui.textMuted)).type(Txt.label).lineLimit(1)
                if let d = doing?.nilIfBlank { Text(verbatim: d).type(Txt.tiny.color(Ui.green.ink)).lineLimit(1) } else if w.label != w.id { Text(verbatim: w.id).type(Txt.tiny).lineLimit(1) }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            if w.owner { Badge("Owner", tone: Ui.blue) }
            if g.busy == w.id { Dots(dot: 4) } else if !w.me || (info.mayManage && w.owner && info.owners > 1) {
                Menu { choices(w, info) } label: { dots }.plainMenu().fixedSize().tip("More about \(w.label)")
            }
        }
        .padding(.leading, 14).padding(.trailing, 8).padding(.vertical, 7)
        .contentShape(Rectangle())
        .contextMenu { choices(w, info) }
    }

    private var dots: some View { PhIcon(Ph.dotsThree, size: 20, tint: Ui.textMuted).frame(width: Fit.clear, height: Fit.clear).contentShape(Rectangle()).aloneInMenu() }

    @ViewBuilder private func choices(_ w: Who, _ info: ChatInfo) -> some View {
        if !w.me { Button(w.isSilicon ? "About this silicon" : "About this person") { up = .about(w) } }
        if info.mayManage, !w.deleted {
            if !w.owner { Button("Make an owner") { Task { await g.owner(w, true) } } } else if info.owners > 1 { Button("No longer an owner") { Task { await g.owner(w, false) } } }
        }
        if info.mayTakeOut, !w.me {
            Divider()
            Button("Take out of the group", role: .destructive) { asking = .takeOut(w) }
        }
    }

    private func guest(_ i: GroupInvited, _ info: ChatInfo) -> some View {
        HStack(spacing: 12) {
            Avatar(i.who, size: Fit.face).opacity(0.7)
            VStack(alignment: .leading, spacing: 0) {
                Text(verbatim: i.who.label).type(Txt.label).lineLimit(1)
                Text(verbatim: i.by.map { "Invited by \($0)" } ?? i.who.id).type(Txt.tiny).lineLimit(1)
            }
            Spacer(minLength: 0)
            Badge("Invited", tone: Ui.amber)
            if g.busy == i.id { Dots(dot: 4) } else if info.mayInvite || info.mayTakeOut {
                Menu { Button("Withdraw invitation", role: .destructive) { asking = .withdraw(i.who) } } label: { dots }.plainMenu().fixedSize().tip("More about \(i.who.label)")
            }
        }
        .padding(.leading, 14).padding(.trailing, 8).padding(.vertical, 7)
    }

    // ---------- its link ----------

    @ViewBuilder private func linkPart(_ info: ChatInfo) -> some View {
        if let link = g.link, info.mayInvite {
            SectionLabel("Group link")
            Card {
                if let l = link.link {
                    HStack(spacing: 8) {
                        Text(verbatim: l.replacingOccurrences(of: #"^https?://"#, with: "", options: .regularExpression)).type(Txt.mono).lineLimit(1).truncationMode(.middle).textSelection(.enabled)
                            .frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 10).frame(height: Fit.press).background(Ui.muted, in: Shapes.control)
                        Btn("Copy", look: .accent, icon: Ph.copy) { Task { await g.copyLink() } }
                        Menu {
                            ShareLink("Share…", item: l)
                            Button("Make a new link") { asking = .newLink }
                            Button("Turn off", role: .destructive) { Task { await g.noLink() } }
                        } label: { dots }.plainMenu().fixedSize().tip("More about the link")
                    }
                    .padding(.leading, 12).padding(.trailing, 8).padding(.vertical, 10)
                    line
                    ListRow("Ask first", detail: link.ask ? "You let each person in." : "Whoever opens the link joins right away.", icon: Ph.hand, divider: false, trailing: {
                        Toggler("Ask first", on: Binding(get: { link.ask }, set: { on in Feel.tick(); Task { await g.askFirst(on) } })).disabled(g.busy != nil)
                    })
                } else {
                    ListRow("Invite with a link", detail: "Whoever opens it can join this group.", icon: Ph.link, divider: false, trailing: {
                        Btn("Make a link", look: .secondary, busy: g.busy == "link") { Task { await g.makeLink() } }
                    })
                }
            }
        }
    }

    // ---------- what is in it ----------

    @ViewBuilder private var shared: some View {
        if does.shared != nil || does.pins != nil {
            SectionLabel("Shared")
            if !g.recent.isEmpty, let open = does.shared {
                HStack(spacing: 6) {
                    ForEach(Array(g.recent.prefix(Fit.pointer ? 4 : 5).enumerated()), id: \.offset) { _, a in
                        Button { open(.all) } label: {
                            Color.clear.aspectRatio(1, contentMode: .fit).overlay { ChatPicture(a: a, preview: true, pixels: 240) }.clipShape(Shapes.control).contentShape(Shapes.control)
                        }
                        .buttonStyle(PlainPress())
                        .accessibilityLabel(a.name.isBlank ? "Picture" : a.name)
                    }
                }
                .padding(.bottom, 8)
            }
            Card {
                if let open = does.shared {
                    ListRow("Pictures and files", icon: Ph.images, chevron: true, action: { open(.all) })
                    ListRow("Links", icon: Ph.link, chevron: true, divider: does.pins != nil, action: { open(.links) })
                }
                if let pins = does.pins { ListRow("Pinned messages", icon: Ph.pushPin, chevron: true, divider: false, action: pins) }
            }
        }
    }

    @ViewBuilder private var quiet: some View {
        if let item = Beetle.repo.item(g.key), !item.request {
            SectionLabel("Notifications")
            Card {
                ListRow("Mute", detail: "No notifications and no sounds from it. Calls still ring.", icon: item.muted ? Ph.bellSlash : Ph.bell, divider: false, trailing: {
                    Toggler("Mute", on: Binding(get: { Beetle.repo.muted(g.key) }, set: { on in Feel.tick(); Beetle.repo.mute(g.key, on) }))
                })
            }
        }
    }

    @ViewBuilder private var looks: some View {
        if !look.now.isEmpty {
            SectionLabel("Look")
            Card { ListRow("Clear what was added", detail: "Buttons, panels and colours silicons made here, for everyone.", icon: Ph.eraser, divider: false, action: { asking = .clear }) }
        }
    }

    // ---------- who may, and going ----------

    @ViewBuilder private func rules(_ info: ChatInfo) -> some View {
        if info.mayManage, let owners = info.more.owners {
            SectionLabel("Who may")
            Card {
                ForEach(GroupRule.allCases) { r in
                    ListRow(r.label, divider: r != GroupRule.allCases.last, trailing: {
                        if g.busy == r.rawValue { Dots(dot: 4) } else {
                            Menu {
                                Picker(r.label, selection: Binding(get: { owners.contains(r) }, set: { on in Feel.tick(); Task { await g.rule(r, owners: on) } })) {
                                    Text("Everyone").tag(false)
                                    Text("Owners").tag(true)
                                }
                                .pickerStyle(.inline).labelsHidden()
                            } label: {
                                HStack(spacing: 5) {
                                    Text(owners.contains(r) ? "Owners" : "Everyone").type(Txt.label.color(Ui.secondary))
                                    PhIcon(Ph.caretDown, size: 12, tint: Ui.textMuted)
                                }
                                .padding(.horizontal, 10).frame(height: Fit.pill).background(Ui.muted, in: Shapes.control).contentShape(Shapes.control)
                            }
                            .plainMenu().fixedSize().tip(r.label)
                        }
                    })
                }
            }
        }
    }

    private func going(_ info: ChatInfo) -> some View {
        let item = Beetle.repo.item(g.key), ends = info.more.may?.end == true
        return Card {
            if let item { ListRow("Hide from Beetle", detail: "It stays on Silicon DM, and comes back when you open it.", icon: Ph.eyeSlash, divider: info.mayLeave || ends, action: { hide(item) }) }
            if info.mayLeave { ListRow("Leave group", icon: Ph.signOut, danger: true, divider: ends, action: { if info.more.may?.heir == true { up = .heir } else { asking = .leave } }, trailing: { if g.busy == "leave" { Dots(dot: 4) } }) }
            if ends { ListRow("Delete group", icon: Ph.trash, danger: true, divider: false, action: { asking = .end }, trailing: { if g.busy == "end" { Dots(dot: 4) } }) }
        }
        .padding(.top, 22)
    }

    private func hide(_ item: RailItem) {
        Beetle.repo.setHidden(item, true)
        g.onLeft()
        Toast.show("“\(item.title)” is hidden.", label: "Undo") { Beetle.repo.setHidden(item, false) }
    }

    // ---------- asking, and what comes up over it ----------

    private func title(_ a: Ask?) -> String {
        switch a {
        case .takeOut(let w): return "Take \(w.label) out?"
        case .withdraw(let w): return "Withdraw \(w.label)’s invitation?"
        case .newLink: return "Make a new link?"
        case .clear: return "Clear what was added?"
        case .leave: return "Leave \(g.info?.title ?? "")?"
        case .end: return "Delete \(g.info?.title ?? "")?"
        case nil: return ""
        }
    }
    private func text(_ a: Ask) -> String? {
        switch a {
        case .takeOut(let w): return "\(w.label) won’t see this group any more. What they sent stays."
        case .withdraw: return nil
        case .newLink: return "The old one stops working."
        case .clear: return "This chat goes back to its plain look, for everyone here. Silicons can add things again."
        case .leave: return "Someone in the group can invite you back."
        case .end: return "Everyone is taken out, and nobody can read it any more. This can’t be undone."
        }
    }
    private func yes(_ a: Ask) -> String {
        switch a {
        case .takeOut: return "Take out"
        case .withdraw: return "Withdraw"
        case .newLink: return "Make a new link"
        case .clear: return "Clear"
        case .leave: return "Leave"
        case .end: return "Delete"
        }
    }
    private func go(_ a: Ask) {
        Task {
            switch a {
            case .takeOut(let w), .withdraw(let w): await g.takeOut(w)
            case .newLink: await g.newLink()
            case .clear: await look.reset()
            case .leave: await g.leave()
            case .end: await g.end()
            }
        }
    }

    @ViewBuilder private func sheet(_ s: Up) -> some View {
        switch s {
        case .picture: GroupPictureSheet(g: g) { up = nil }
        case .add: GroupAddSheet(g: g) { up = nil }
        case .heir: GroupHeirSheet(g: g) { up = nil }
        case .about(let w): GroupPersonSheet(who: w) { up = nil }
        }
    }
}

// ---------- words changed in their place ----------

/// A name or a few lines that are pressed to be changed where they stand: Return saves, Escape puts back what was there.
struct GroupWords: View {
    var value: String
    var name: String
    var empty = ""
    var hint = ""
    var style: TypeStyle
    var most: Int
    var may: Bool
    var long = false
    var save: (String) async -> Bool
    @State private var text = ""
    @State private var writing = false
    /// As it was just set here, until Beetle's own answer is drawn.
    @State private var set: String?
    @FocusState private var focused: Bool

    var body: some View {
        let now = set ?? value
        Group {
            if writing {
                TextField("", text: $text, prompt: Text(hint.isEmpty ? name : hint).foregroundStyle(Ui.faint), axis: long ? .vertical : .horizontal)
                    .textFieldStyle(.plain).type(style.color(Ui.ink)).multilineTextAlignment(.center).tint(Ui.accent)
                    .lineLimit(long ? 1...8 : 1...1)
                    .submitLabel(.done)
                    .focused($focused)
                    .onSubmit { end(true) }
                    // A field of several lines takes Return for itself.
                    .onChange(of: text) { _, t in
                        if long, t.hasSuffix("\n") { text = String(t.dropLast()); end(true) } else if t.count > most { text = String(t.prefix(most)) }
                    }
                    .onChange(of: focused) { _, on in if !on { end(true) } }
                    .onKeyPress(.escape) { end(false); return .handled }
                    .padding(.horizontal, 12).padding(.vertical, 6)
                    .background(Ui.muted, in: Shapes.control)
                    .accessibilityLabel(name)
            } else if may {
                Button { text = now; writing = true; focused = true } label: {
                    (Text(verbatim: now.isBlank ? empty : now) + Text(verbatim: " ") + Text(Image(systemName: "pencil")).font(.system(size: style.size * 0.66)).foregroundColor(Ui.faint))
                        .type(now.isBlank ? style.color(Ui.textMuted) : style).multilineTextAlignment(.center)
                        .fixedSize(horizontal: false, vertical: true)
                        .padding(.horizontal, 12).padding(.vertical, 6).contentShape(Rectangle())
                }
                .buttonStyle(RowPress(radius: 10))
                .tip("Change the \(name.lowercased())")
                .accessibilityValue(now)
            } else if !now.isBlank {
                Text(verbatim: now).type(style).multilineTextAlignment(.center).textSelection(.enabled).fixedSize(horizontal: false, vertical: true).padding(.horizontal, 12).padding(.vertical, 6)
            }
        }
        .onChange(of: value) { set = nil }
    }

    private func end(_ keep: Bool) {
        guard writing else { return }
        writing = false; focused = false
        let v = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard keep, v != value, long || !v.isEmpty else { return }
        set = v
        Task { if await !save(v) { set = nil } }
    }
}

// ---------- adding people, who is who, and who owns it next ----------

private struct GroupAddSheet: View {
    var g: GroupModel
    var done: () -> Void
    @State private var q = ""
    @State private var found: [Who] = []
    @State private var read = false
    @State private var said: String?

    var body: some View {
        let known = Set((g.info?.members ?? []).map(\.id) + (g.info?.invited ?? []).map(\.id))
        let list = found.filter { !known.contains($0.id) }
        VStack(alignment: .leading, spacing: 12) {
            Text("Add people").type(Txt.title)
            Field($q, "Name or id", icon: Ph.magnifyingGlass) { if let w = list.first, !q.isBlank { add(w) } }.asTyped()
            if let said {
                Text(verbatim: said).type(Txt.small.color(Ui.green.ink)).frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal, 12).padding(.vertical, 9).background(Ui.green.tint, in: Shapes.control)
            }
            ScrollView {
                LazyVStack(spacing: 0) {
                    ForEach(list) { w in
                        Button { add(w) } label: {
                            HStack(spacing: 12) {
                                Avatar(w, size: Fit.face)
                                VStack(alignment: .leading, spacing: 0) {
                                    Text(verbatim: w.label).type(Txt.label).lineLimit(1)
                                    Text(verbatim: w.id).type(Txt.tiny).lineLimit(1)
                                }
                                Spacer(minLength: 0)
                                if g.busy == w.id { Dots(dot: 4) } else { PhIcon(Ph.plus, size: Fit.plus, tint: Ui.accentStrong) }
                            }
                            .padding(.horizontal, 8).padding(.vertical, 7)
                        }
                        .buttonStyle(RowPress(radius: 10))
                        .accessibilityLabel("Add \(w.label)")
                    }
                    if read, list.isEmpty { Text(q.isBlank ? "Type a name or an id, such as c:ana." : "Nobody found.").type(Txt.small).padding(.vertical, 24) }
                }
            }
            .frame(height: 264)
            if g.info?.more.may != nil {
                Card {
                    ListRow("Copy group link", detail: "Send it to anyone you want here", icon: Ph.link, iconTint: Ui.accentStrong, divider: false, action: { Task { await g.copyLink() } }, trailing: { if g.busy == "link" { Dots(dot: 4) } })
                }
            }
            Btn("Done", look: .secondary, stretch: true, action: done)
        }
        .padding(.horizontal, 20)
        .task(id: q) {
            if read { try? await Task.sleep(nanoseconds: 200_000_000) }
            if Task.isCancelled { return }
            let got = await FindPeople.search(q)
            if !Task.isCancelled { found = got; read = true }
        }
    }

    private func add(_ w: Who) {
        Task { if await g.add(w) { withAnimation(.snappy(duration: 0.25)) { said = "\(w.label) is invited. They join when they accept." }; Feel.success() } }
    }
}

private struct GroupPersonSheet: View {
    var who: Who
    var done: () -> Void
    @State private var writing = false

    var body: some View {
        VStack(spacing: 0) {
            Avatar(who, size: 96).padding(.top, 8)
            Text(verbatim: who.label).type(Txt.heading).multilineTextAlignment(.center).padding(.top, 12)
            Button { Board.copy(who.id); Feel.tap(); Toast.show("Id copied") } label: {
                HStack(spacing: 5) { Text(verbatim: who.id).type(Txt.small); PhIcon(Ph.copy, size: 13, tint: Ui.textMuted) }.padding(.horizontal, 10).padding(.vertical, 4)
            }
            .buttonStyle(RowPress(radius: 9)).tip("Copy the id")
            if !who.deleted {
                Btn("Message", look: .accent, icon: Ph.chatCircle, busy: writing, big: true, stretch: true) {
                    writing = true
                    Task { await GroupModel.write(to: who); writing = false; done() }
                }
                .padding(.top, 18)
                if Beetle.repo.features.contacts {
                    #if os(macOS)
                    ContactPart(who: who).padding(.top, 10)
                    #else
                    ContactCard(who: who)
                    #endif
                }
            }
        }
        .padding(.horizontal, 24)
    }
}

private struct GroupHeirSheet: View {
    var g: GroupModel
    var done: () -> Void
    @State private var next: String?

    var body: some View {
        let others = g.info?.heirs ?? []
        let chosen = next ?? others.first?.id
        VStack(alignment: .leading, spacing: 12) {
            Text(verbatim: "Leave \(g.info?.title ?? "")?").type(Txt.title)
            Text("You are its only owner. Choose who owns it next.").type(Txt.body.color(Ui.secondary))
            ScrollView {
                LazyVStack(spacing: 0) { ForEach(others) { w in PersonRow(who: w, on: w.id == chosen) { Feel.tick(); next = w.id } } }
            }
            .frame(height: min(300, CGFloat(max(1, others.count)) * 58))
            HStack(spacing: 8) {
                Btn("Cancel", look: .secondary, stretch: true, action: done)
                Btn("Leave", look: .danger, busy: g.busy == "leave", stretch: true) { Task { await g.leave(next: chosen); done() } }.disabled(chosen == nil)
            }
        }
        .padding(.horizontal, 20)
    }
}

/// What can be done with a chat, beside its others under who it is with: its icon over its word.
struct ActTile: View {
    var icon: String
    var words: String
    var run: () -> Void

    var body: some View {
        Button { Feel.tap(); run() } label: {
            VStack(spacing: 4) {
                PhIcon(icon, size: Fit.pointer ? 20 : 22, tint: Ui.accentStrong)
                Text(words).type(Txt.small.color(Ui.ink)).lineLimit(1)
            }
            .frame(maxWidth: 110).frame(height: Fit.pointer ? 54 : 62)
            .background(Ui.accentSubtle, in: Shapes.container)
            .contentShape(Shapes.container)
        }
        .buttonStyle(PlainPress())
    }
}
