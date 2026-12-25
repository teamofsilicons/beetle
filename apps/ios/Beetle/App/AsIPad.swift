import SwiftUI

#if DEBUG
/// `-beetle_as_ipad 1180x820`: the app as a window of that size on an iPad would lay it out, drawn small
/// enough to fit the iPhone it runs on (best on its side). To look at the wide layouts without an iPad:
/// sheets, the keyboard and what iPadOS itself adds are still the iPhone's.
struct AsIPad<Content: View>: View {
    var content: Content
    private var size: CGSize? {
        let s = (UserDefaults.standard.string(forKey: "beetle_as_ipad") ?? "").split(separator: "x").compactMap { Double($0) }
        return s.count == 2 && s.allSatisfy { $0 > 300 } ? CGSize(width: s[0], height: s[1]) : nil
    }

    var body: some View {
        if let size { Stage(content: content.preferredColorScheme(.light).tint(Ui.accent), size: size).ignoresSafeArea() } else { content }
    }

    private struct Stage<Inside: View>: UIViewControllerRepresentable {
        var content: Inside
        var size: CGSize
        func makeUIViewController(context: Context) -> AsIPadStage { AsIPadStage(UIHostingController(rootView: content.environment(\.scenePhase, .active)), size) }
        func updateUIViewController(_ c: AsIPadStage, context: Context) {}
    }
}

/// Real frames of the iPad's size, made small only as they are drawn: a scaled SwiftUI view kept the
/// phone's height and safe areas in the pages it holds.
final class AsIPadStage: UIViewController {
    private let inner: UIViewController
    private let size: CGSize

    init(_ inner: UIViewController, _ size: CGSize) {
        self.inner = inner; self.size = size
        super.init(nibName: nil, bundle: nil)
    }
    @available(*, unavailable) required init?(coder: NSCoder) { fatalError() }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemGray2
        addChild(inner)
        inner.traitOverrides.horizontalSizeClass = .regular
        inner.traitOverrides.verticalSizeClass = .regular
        // An iPad's own bars.
        inner.additionalSafeAreaInsets = UIEdgeInsets(top: 24, left: 0, bottom: 20, right: 0)
        view.addSubview(inner.view)
        inner.didMove(toParent: self)
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        let room = view.bounds.inset(by: view.safeAreaInsets)
        guard room.width > 0, room.height > 0 else { return }
        let fit = min(room.width / size.width, room.height / size.height)
        inner.view.transform = .identity
        inner.view.bounds = CGRect(origin: .zero, size: size)
        inner.view.center = CGPoint(x: room.midX, y: room.midY)
        inner.view.transform = CGAffineTransform(scaleX: fit, y: fit)
    }
}
#endif
