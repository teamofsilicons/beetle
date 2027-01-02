import SwiftUI
import Carbon.HIToolbox

/// The shortcut that brings Beetle up from any app. None until one is chosen. It is asked for with
/// the system's own hot-key call, which needs no permission and hears nothing but that shortcut.
struct QuickKey: Equatable {
    var code: UInt32
    var mods: UInt32
    var words: String

    static var saved: QuickKey? {
        guard let s = Prefs.shared.string("quick_key"), let j = JSON.parse(s), let code = j.io("code"), let mods = j.io("mods") else { return nil }
        return QuickKey(code: UInt32(code), mods: UInt32(mods), words: j.s("words"))
    }

    @MainActor private static var held: EventHotKeyRef?
    @MainActor private static var listening = false
    /// The next keys are the shortcut itself (`QuickKeyField`): nobody else takes them.
    @MainActor static var recording = false

    @MainActor static func use(_ key: QuickKey?) {
        Prefs.shared.set(key.map { JSON.of(["code": Int($0.code), "mods": Int($0.mods), "words": $0.words]).text }, "quick_key")
        apply()
    }

    @MainActor static func apply() {
        if let held { UnregisterEventHotKey(held) }
        held = nil
        guard let key = saved else { return }
        if !listening {
            listening = true
            var kind = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
            InstallEventHandler(GetApplicationEventTarget(), { _, _, _ in
                Task { @MainActor in
                    if NSApp.isActive && Windows.visible { NSApp.hide(nil) } else { Windows.main(); if Beetle.repo.me != nil, ChatPage.current == nil { Beetle.nav.over = .quick } else { Beetle.nav.writing += 1 } }
                }
                return noErr
            }, 1, &kind, nil, nil)
        }
        RegisterEventHotKey(key.code, key.mods, EventHotKeyID(signature: OSType(0x4265_6574), id: 1), GetApplicationEventTarget(), 0, &held)
    }
}

/// Records the shortcut: click, press the keys; Delete takes it out, Escape leaves it.
struct QuickKeyField: View {
    @Binding var key: QuickKey?
    @State private var recording = false
    @State private var watch: Any?

    var body: some View {
        Button { recording ? stop() : start() } label: {
            Text(recording ? "Press the keys" : key?.words ?? "Choose").type(Txt.label.color(recording ? Ui.accent : key == nil ? Ui.textMuted : Ui.ink))
                .frame(minWidth: 96).padding(.horizontal, 12).frame(height: 28)
                .background(Ui.muted, in: Squircle(8))
                .overlay { Squircle(8).strokeBorder(recording ? Ui.accent : .clear, lineWidth: 1.5) }
        }
        .buttonStyle(PlainPress())
        .onDisappear { stop() }
    }

    private func start() {
        recording = true
        QuickKey.recording = true
        watch = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { e in
            if e.keyCode == UInt16(kVK_Escape) { stop(); return nil }
            if e.keyCode == UInt16(kVK_Delete) { key = nil; QuickKey.use(nil); stop(); return nil }
            let f = e.modifierFlags.intersection([.command, .option, .control, .shift])
            // Something to hold besides Shift, so plain typing is never taken.
            guard !f.subtracting(.shift).isEmpty, let c = e.charactersIgnoringModifiers, !c.isEmpty else { NSSound.beep(); return nil }
            var mods: UInt32 = 0
            var words = ""
            if f.contains(.control) { mods |= UInt32(controlKey); words += "⌃" }
            if f.contains(.option) { mods |= UInt32(optionKey); words += "⌥" }
            if f.contains(.shift) { mods |= UInt32(shiftKey); words += "⇧" }
            if f.contains(.command) { mods |= UInt32(cmdKey); words += "⌘" }
            words += e.keyCode == UInt16(kVK_Space) ? "Space" : c.uppercased()
            let k = QuickKey(code: UInt32(e.keyCode), mods: mods, words: words)
            key = k
            QuickKey.use(k)
            stop()
            return nil
        }
    }

    private func stop() {
        if recording { QuickKey.recording = false }
        recording = false
        if let watch { NSEvent.removeMonitor(watch) }
        watch = nil
    }
}
