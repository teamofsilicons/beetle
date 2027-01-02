import SwiftUI

// A silicon's name and what it is for, changed on a sheet. The rest of its settings are shared with the
// Mac (apple/Shared/Silicon); they are opened from the silicon's page (Info.swift).

struct SiliconNameSheet: View {
    var spec: SiliconSpec
    var done: () -> Void
    @State private var name: String
    @State private var about: String
    @State private var busy = false
    @FocusState private var focused: Bool

    init(spec: SiliconSpec, done: @escaping () -> Void) {
        self.spec = spec; self.done = done
        _name = State(initialValue: spec.displayName ?? "")
        _about = State(initialValue: spec.description ?? "")
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text("Name and about").type(Txt.title)
            Text("Name").type(Txt.small).padding(.top, 14).padding(.bottom, 6)
            Field($name, "Its name").focused($focused)
                .onChange(of: name) { _, new in if new.count > 60 { name = String(new.prefix(60)) } }
            Text("About").type(Txt.small).padding(.top, 14).padding(.bottom, 6)
            TextField("", text: $about, prompt: Text("What is it for?").foregroundStyle(Ui.faint), axis: .vertical)
                .type(Txt.body).tint(Ui.accent).autocorrectionDisabled().lineLimit(3...6)
                .padding(.horizontal, 12).padding(.vertical, 9)
                .background(Ui.muted, in: Shapes.control)
                .onChange(of: about) { _, new in if new.count > 400 { about = String(new.prefix(400)) } }
            Btn("Save", look: .primary, busy: busy, big: true, stretch: true) { save() }
                .disabled(name.isBlank)
                .opacity(name.isBlank ? 0.5 : 1)
                .padding(.top, 18)
        }
        .padding(.horizontal, 20).padding(.bottom, 8)
        .onAppear { focused = true }
    }

    private func save() {
        let n = name.trimmingCharacters(in: .whitespacesAndNewlines)
        let a = about.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !n.isEmpty, !busy else { return }
        if n == (spec.displayName ?? "") && a == (spec.description ?? "") { done(); return }
        busy = true
        Task {
            let ok = await SiliconSave.patch(spec.handle, .of(["displayName": n, "description": a]))
            busy = false
            if ok {
                Feel.success()
                // Its name in the list of chats, too.
                await Beetle.repo.loadRail()
                done()
            }
        }
    }
}
