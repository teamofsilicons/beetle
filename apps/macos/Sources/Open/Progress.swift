import SwiftUI

/// How far something on its way down has come: a thin ring that fills.
struct ProgressRing: View {
    var part: Double
    var tint: Color = Ui.ink

    var body: some View {
        ZStack {
            Circle().strokeBorder(Ui.border, lineWidth: 2.5)
            Circle().inset(by: 1.25).trim(from: 0, to: max(0.03, min(1, part)))
                .stroke(tint, style: StrokeStyle(lineWidth: 2.5, lineCap: .round))
                .rotationEffect(.degrees(-90))
                .animation(.linear(duration: 0.2), value: part)
        }
        .accessibilityLabel("\(Int((part * 100).rounded())) percent")
    }
}

/// Told how far a download has come (0…1; nil while its size is not known).
final class DownloadWatch: NSObject, URLSessionTaskDelegate, URLSessionDownloadDelegate, @unchecked Sendable {
    let told: @Sendable (Double?) -> Void
    init(_ told: @escaping @Sendable (Double?) -> Void) { self.told = told }
    func urlSession(_ s: URLSession, downloadTask: URLSessionDownloadTask, didWriteData n: Int64, totalBytesWritten done: Int64, totalBytesExpectedToWrite all: Int64) {
        told(all > 0 ? min(1, Double(done) / Double(all)) : nil)
    }
    func urlSession(_ s: URLSession, downloadTask: URLSessionDownloadTask, didFinishDownloadingTo location: URL) {}
}
