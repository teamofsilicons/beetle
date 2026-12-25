import SwiftUI
import PencilKit

/// A sheet of paper to draw on, with a Pencil or a finger: what is drawn goes with the message as a picture.
struct ChatSketch: View {
    /// The picture, or nil when nothing was kept.
    var done: (URL?) -> Void
    @State private var paper = SketchPaper()
    @State private var leaving = false

    var body: some View {
        NavigationStack {
            SketchCanvas(paper: paper)
                .ignoresSafeArea(edges: .bottom)
                .background(Color.white)
                .navigationTitle("Draw").navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) { Button("Cancel") { if paper.empty { done(nil) } else { leaving = true } } }
                    ToolbarItemGroup(placement: .primaryAction) {
                        Button { paper.view.undoManager?.undo() } label: { PhIcon(Ph.arrowUUpLeft, size: 20) }.accessibilityLabel("Undo").keyboardShortcut("z").disabled(paper.empty)
                        Button { paper.view.undoManager?.redo() } label: { PhIcon(Ph.arrowUUpRight, size: 20) }.accessibilityLabel("Redo").keyboardShortcut("z", modifiers: [.command, .shift])
                        Button("Add") { Feel.tap(); done(paper.png().flatMap { ChatFiles.write($0, named: "Drawing.png") }) }.fontWeight(.semibold).disabled(paper.empty)
                    }
                }
                .confirmationDialog("Leave without this drawing?", isPresented: $leaving, titleVisibility: .visible) {
                    Button("Leave", role: .destructive) { done(nil) }
                    Button("Keep drawing", role: .cancel) {}
                }
        }
        .tint(Ui.accent)
        .interactiveDismissDisabled(!paper.empty)
    }
}

@MainActor
@Observable
final class SketchPaper: NSObject, PKCanvasViewDelegate {
    @ObservationIgnored let view = PKCanvasView()
    @ObservationIgnored let tools = PKToolPicker()
    private(set) var empty = true

    func canvasViewDrawingDidChange(_ v: PKCanvasView) { empty = v.drawing.strokes.isEmpty }

    func png() -> Data? { Self.png(view.drawing) }

    /// The drawing on white, cut to what was drawn with a little room around it.
    nonisolated static func png(_ d: PKDrawing) -> Data? {
        guard !d.strokes.isEmpty else { return nil }
        let r = d.bounds.insetBy(dx: -24, dy: -24)
        // Never past what a phone can hold in one picture.
        let scale = min(3, 4096 / max(r.width, r.height, 1))
        let format = UIGraphicsImageRendererFormat()
        format.scale = scale
        format.opaque = true
        var ink = UIImage()
        UITraitCollection(userInterfaceStyle: .light).performAsCurrent { ink = d.image(from: r, scale: scale) }
        return UIGraphicsImageRenderer(size: r.size, format: format).pngData { c in
            UIColor.white.setFill()
            c.fill(CGRect(origin: .zero, size: r.size))
            ink.draw(in: CGRect(origin: .zero, size: r.size))
        }
    }
}

private struct SketchCanvas: UIViewRepresentable {
    var paper: SketchPaper

    func makeUIView(context: Context) -> PKCanvasView {
        let v = paper.view
        v.drawingPolicy = .anyInput
        v.backgroundColor = .white
        v.overrideUserInterfaceStyle = .light
        v.delegate = paper
        paper.tools.setVisible(true, forFirstResponder: v)
        paper.tools.addObserver(v)
        DispatchQueue.main.async { v.becomeFirstResponder() }
        return v
    }
    func updateUIView(_ v: PKCanvasView, context: Context) {}
}
