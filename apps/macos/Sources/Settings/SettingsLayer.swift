import AppKit
import SwiftTerm
import SwiftUI

/// Settings over the window, in a drawing of their own: the chat under them is left exactly as it is. Nothing of it is laid
/// out or drawn again when they open, close or change (the system's compositor dims it and brings the panel).
struct SettingsLayer: View {
    private var place = SettingsPlace.shared
    var body: some View { SettingsHolder(open: place.open) }
}

private struct SettingsHolder: NSViewRepresentable {
    var open: Bool

    func makeNSView(context: Context) -> SettingsView { SettingsView(frame: .zero) }
    func updateNSView(_ v: SettingsView, context: Context) { v.show(open) }
    /// (Said at once: it is as big as the window, whatever is in it.)
    func sizeThatFits(_ p: ProposedViewSize, nsView: SettingsView, context: Context) -> CGSize? { p.replacingUnspecifiedDimensions(by: CGSize(width: 1140, height: 760)) }
}

final class SettingsView: NSView {
    private let dim = Dim(frame: .zero), panel = Panel(frame: .zero)
    private var host: NSHostingView<AnyView>?
    private var open = false, keys: Any?
    /// Who had the keyboard before, and has it again after.
    private weak var typing: NSResponder?

    override var isFlipped: Bool { true }
    override init(frame: NSRect) {
        super.init(frame: frame)
        wantsLayer = true
        setAccessibilityModal(true)
        setAccessibilityElement(false)
    }
    required init?(coder: NSCoder) { nil }

    /// The panel keeps clear of the window's three buttons, and leaves a rim of the window in sight.

    override func setFrameSize(_ s: NSSize) { super.setFrameSize(s); place() }
    private func place() {
        dim.frame = bounds
        let r = SettingsRoom.of(bounds.size)
        if panel.frame != r { panel.frame = r }
    }
    override func hitTest(_ p: NSPoint) -> NSView? { open ? super.hitTest(p) : nil }

    func show(_ on: Bool) {
        guard on != open else { return }
        open = on
        let still = NSWorkspace.shared.accessibilityDisplayShouldReduceMotion || window == nil
        if on {
            if host == nil {
                let h = NSHostingView(rootView: AnyView(SettingsHub().tint(Ui.accent).noWritingTools()))
                h.sizingOptions = []
                h.safeAreaRegions = []
                panel.hold(h)
                host = h
            }
            if dim.superview == nil { addSubview(dim); addSubview(panel) }
            place()
            if !still { come(in: true) {} }
            let was = window?.firstResponder
            // (A field that is written in hands the keyboard to an editor the window lends it.)
            typing = (was as? NSTextView)?.isFieldEditor == true ? (was as? NSTextView)?.delegate as? NSResponder : was
            window?.makeFirstResponder(host)
            listen(true)
        } else {
            listen(false)
            if let t = typing as? NSView, t.window === window { window?.makeFirstResponder(t) } else { window?.makeFirstResponder(nil) }
            let out = { [weak self] in
                guard let self, !self.open else { return }
                self.dim.removeFromSuperview(); self.panel.removeFromSuperview()
                self.host?.removeFromSuperview(); self.host = nil
            }
            if still { out() } else { come(in: false, then: out) }
        }
    }

    private func come(in on: Bool, then done: @escaping () -> Void) {
        func fade(_ v: NSView, _ time: Double) {
            guard let l = v.layer else { return }
            let a = CABasicAnimation(keyPath: "opacity")
            a.fromValue = l.presentation()?.opacity ?? (on ? 0 : 1)
            if on, l.animation(forKey: "opacity") == nil { a.fromValue = 0 }
            a.toValue = on ? 1 : 0
            a.duration = time
            a.timingFunction = CAMediaTimingFunction(name: .easeOut)
            l.opacity = on ? 1 : 0
            l.add(a, forKey: "opacity")
        }
        CATransaction.begin()
        CATransaction.setCompletionBlock(done)
        fade(dim, on ? 0.16 : 0.13)
        fade(panel, on ? 0.12 : 0.11)
        if on { panel.layer?.add(Slide.from(10, "transform.translation.y", time: 0.24), forKey: "rise") }
        CATransaction.commit()
    }

    /// Keys while they are open: ⌘F and / look for a setting; Escape leaves a field, then Settings. A terminal keeps all
    /// of its keys, and so does a sheet, a menu or another window.
    private func listen(_ on: Bool) {
        if let keys { NSEvent.removeMonitor(keys) }
        keys = nil
        guard on else { return }
        keys = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { [weak self] e in
            guard let self, let w = self.window, e.window === w, w.attachedSheet == nil, !QuickKey.recording else { return e }
            let held = e.modifierFlags.intersection([.command, .option, .control, .shift]), place = SettingsPlace.shared
            if held == .command, e.charactersIgnoringModifiers == "f" { place.find(); return nil }
            guard held.isEmpty else { return e }
            let at = (w.firstResponder as? NSView).flatMap { $0.isDescendant(of: self) ? $0 : nil }
            if at is TerminalView { return e }
            let writes = at is NSTextView || at is NSTextField
            if e.charactersIgnoringModifiers == "/", !writes { place.find(); return nil }
            guard e.keyCode == 53 else { return e }
            if !place.words.isEmpty { place.words = "" } else if writes { w.makeFirstResponder(self.host) } else { place.close() }
            return nil
        }
    }

    /// The dark over the window: pressed, Settings close. Along its top the window is still moved by it.
    private final class Dim: NSView {
        override var isFlipped: Bool { true }
        override var wantsUpdateLayer: Bool { true }
        override init(frame: NSRect) { super.init(frame: frame); wantsLayer = true }
        required init?(coder: NSCoder) { nil }
        override func updateLayer() {
            let dark = effectiveAppearance.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua
            layer?.backgroundColor = NSColor.black.withAlphaComponent(dark ? 0.55 : 0.32).cgColor
        }
        override func mouseDown(with e: NSEvent) {
            if convert(e.locationInWindow, from: nil).y < Bar.height { window?.performDrag(with: e); return }
            SettingsPlace.shared.close()
        }
        override func scrollWheel(with e: NSEvent) {}
        override func rightMouseDown(with e: NSEvent) {}
    }

    private final class Panel: NSView {
        private let ground = NSView(frame: .zero)
        private static let radius: CGFloat = 16
        override var isFlipped: Bool { true }
        override var wantsUpdateLayer: Bool { true }
        override init(frame: NSRect) {
            super.init(frame: frame)
            wantsLayer = true
            ground.wantsLayer = true
            ground.layer?.masksToBounds = true
            for l in [layer, ground.layer] { l?.cornerRadius = Self.radius; l?.cornerCurve = .continuous }
            ground.layer?.borderWidth = 1
            addSubview(ground)
        }
        required init?(coder: NSCoder) { nil }
        func hold(_ v: NSView) { v.frame = ground.bounds; ground.addSubview(v) }
        override func updateLayer() {
            layer?.backgroundColor = NSColor(Ui.background).cgColor
            ground.layer?.borderColor = NSColor(Ui.border).cgColor
            layer?.shadowColor = NSColor.black.cgColor
            layer?.shadowOpacity = 0.28
            layer?.shadowRadius = 30
            layer?.shadowOffset = CGSize(width: 0, height: 12)
        }
        override func setFrameSize(_ s: NSSize) {
            super.setFrameSize(s)
            ground.frame = bounds
            ground.subviews.forEach { $0.frame = ground.bounds }
            layer?.shadowPath = CGPath(roundedRect: bounds, cornerWidth: Self.radius, cornerHeight: Self.radius, transform: nil)
        }
        /// Nothing pressed beside a button goes through to the dark behind.
        override func mouseDown(with e: NSEvent) { window?.makeFirstResponder(ground.subviews.first) }
    }
}
