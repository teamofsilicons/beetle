import SwiftUI

/// The list is the base, and what is open lies on it as a sheet of paper (Silicon UI's AppShell).
enum Paper {
    /// How far a sheet is from the window's edge, and from the next sheet.
    static let gap: CGFloat = 8
    static let radius = Ui.rContainer

    private static let corner: CGFloat = 24, side: CGFloat = 50
    /// The part of the picture that is stretched: everything but the corners.
    static let middle = CGRect(x: corner / side, y: corner / side, width: 1 - 2 * corner / side, height: 1 - 2 * corner / side)

    /// The sheet's edge, and the base in the corners outside of it, as a picture with nothing in the middle.
    static func picture(base: CGColor, line: CGColor, scale: CGFloat) -> CGImage? {
        let n = Int((side * scale).rounded())
        guard let c = CGContext(data: nil, width: n, height: n, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return nil }
        c.scaleBy(x: scale, y: scale)
        let all = CGRect(x: 0, y: 0, width: side, height: side), sheet = Squircle(radius).path(in: all).cgPath
        c.addRect(all); c.addPath(sheet)
        c.setFillColor(base); c.fillPath(using: .evenOdd)
        c.addPath(sheet); c.clip()
        c.addPath(sheet)
        c.setStrokeColor(line); c.setLineWidth(2); c.strokePath()
        return c.makeImage()
    }
}

/// Lies over a page and makes a sheet of it: one layer, whatever is on the page and however it moves. Nothing on the page is cut
/// for it, and it hears no press.
#if os(macOS)
struct PaperEdge: NSViewRepresentable {
    func makeNSView(context: Context) -> Lies { Lies(frame: .zero) }
    func updateNSView(_ v: Lies, context: Context) {}
    func sizeThatFits(_ p: ProposedViewSize, nsView: Lies, context: Context) -> CGSize? { p.replacingUnspecifiedDimensions() }

    final class Lies: NSView {
        private var drawn: (dark: Bool, scale: CGFloat)?
        override var isFlipped: Bool { true }
        override init(frame: NSRect) {
            super.init(frame: frame)
            wantsLayer = true
            layerContentsRedrawPolicy = .never
            layer?.contentsCenter = Paper.middle
            setAccessibilityElement(false)
        }
        required init?(coder: NSCoder) { nil }
        override func hitTest(_ p: NSPoint) -> NSView? { nil }
        override func viewDidMoveToWindow() { super.viewDidMoveToWindow(); draw() }
        override func viewDidChangeEffectiveAppearance() { super.viewDidChangeEffectiveAppearance(); draw() }
        override func viewDidChangeBackingProperties() { super.viewDidChangeBackingProperties(); draw() }

        private func draw() {
            guard let w = window else { return }
            let now = (dark: effectiveAppearance.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua, scale: w.backingScaleFactor)
            guard drawn.map({ $0 != now }) ?? true else { return }
            drawn = now
            effectiveAppearance.performAsCurrentDrawingAppearance {
                layer?.contents = Paper.picture(base: NSColor(Ui.canvas).cgColor, line: NSColor(Ui.sheetEdge).cgColor, scale: now.scale)
            }
            layer?.contentsScale = now.scale
        }
    }
}
#else
struct PaperEdge: UIViewRepresentable {
    func makeUIView(context: Context) -> Lies { Lies(frame: .zero) }
    func updateUIView(_ v: Lies, context: Context) {}
    func sizeThatFits(_ p: ProposedViewSize, uiView: Lies, context: Context) -> CGSize? { p.replacingUnspecifiedDimensions() }

    final class Lies: UIView {
        override init(frame: CGRect) {
            super.init(frame: frame)
            isUserInteractionEnabled = false
            layer.contentsCenter = Paper.middle
            registerForTraitChanges([UITraitUserInterfaceStyle.self, UITraitDisplayScale.self]) { (v: Lies, _: UITraitCollection) in v.draw() }
        }
        required init?(coder: NSCoder) { nil }
        override func didMoveToWindow() { super.didMoveToWindow(); draw() }

        private func draw() {
            guard window != nil else { return }
            let scale = max(1, traitCollection.displayScale)
            layer.contents = Paper.picture(base: UIColor(Ui.canvas).resolvedColor(with: traitCollection).cgColor, line: UIColor(Ui.sheetEdge).resolvedColor(with: traitCollection).cgColor, scale: scale)
            layer.contentsScale = scale
        }
    }
}
#endif
