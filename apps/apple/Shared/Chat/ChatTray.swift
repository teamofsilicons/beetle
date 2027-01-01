import SwiftUI

// What waits in the composer to go with the message.

/// What becomes of a recording.
enum VoiceAction { case discard, save, send }

/// Over a picture on its way to Beetle: a ring that fills as it goes, with the percent in it; all
/// gone, it turns until Beetle has put the picture away.
struct ChatUploadRing: View {
    var part: Double
    @Environment(\.accessibilityReduceMotion) private var still
    @State private var turn = false

    var body: some View {
        let done = part >= 1
        ZStack {
            Circle().fill(Color.black.opacity(0.62))
            Circle().strokeBorder(Color.white.opacity(0.32), lineWidth: 3.5)
            Circle().inset(by: 1.75).trim(from: 0, to: done ? 0.25 : part)
                .stroke(Color.white, style: StrokeStyle(lineWidth: 3.5, lineCap: .butt))
                .rotationEffect(.degrees(-90 + (done && turn ? 360 : 0)))
                .animation(done ? (still ? nil : .linear(duration: 0.7).repeatForever(autoreverses: false)) : (still ? nil : .linear(duration: 0.18)), value: done ? (turn ? 1 : 0) : part)
            if !done {
                Text(verbatim: "\(Int(part * 100))%").font(.system(size: 10, weight: .semibold)).monospacedDigit().foregroundStyle(.white)
            }
        }
        .frame(width: 34, height: 34)
        .onChange(of: done, initial: true) { turn = done }
    }
}

/// One file waiting to go with the message. While it is still on its way to Beetle it says how
/// that is going: a file with the words under its name and a bar along its foot, a picture with a
/// ring and the percent over it (web/tab/tab.js renderTray, paintUpload).
struct ChatTrayItem: View {
    var a: Attachment
    /// Its upload, while it is going.
    var up: ChatUpload?
    var onRemove: () -> Void
    @Environment(\.accessibilityReduceMotion) private var still

    var body: some View {
        let waiting = a.ref == nil && a.gif == nil && up != nil
        let name = a.name.isBlank ? "File" : a.name
        let words = waiting ? (up?.words ?? "Starting…") : ChatActs.sizeWords(a.size)
        let part = up?.part ?? 0
        ZStack(alignment: .topTrailing) {
            Group {
                if a.kind == "image" || a.kind == "gif" {
                    Color.clear.frame(width: 64, height: 64)
                        .overlay { ChatPicture(a: a, preview: true, pixels: 200) }
                        .overlay { if waiting { ZStack { Color.black.opacity(0.18); ChatUploadRing(part: part) } } }
                        .clipShape(Shapes.control)
                } else {
                    HStack(spacing: 8) {
                        PhIcon(a.kind == "video" ? Ph.filmStrip : a.kind == "audio" ? Ph.waveform : Ph.file, size: 18, tint: Ui.secondary)
                        VStack(alignment: .leading, spacing: 1) {
                            Text(verbatim: name).type(Txt.small.color(Ui.ink)).lineLimit(1).truncationMode(.middle)
                            if !words.isEmpty {
                                Text(verbatim: words).type(Txt.tiny.color(Ui.faint)).monospacedDigit().lineLimit(1).minimumScaleFactor(0.8)
                            }
                        }
                    }
                    .padding(.horizontal, 12)
                    .frame(maxWidth: waiting ? 236 : 180).frame(height: 64)
                    .background(Ui.muted, in: Shapes.control)
                    .overlay(alignment: .bottomLeading) {
                        if waiting {
                            GeometryReader { g in
                                ZStack(alignment: .leading) {
                                    Ui.ink.opacity(0.09)
                                    Ui.accent.frame(width: g.size.width * part)
                                }
                            }
                            .frame(height: 3)
                            .animation(still ? nil : .linear(duration: 0.18), value: part)
                        }
                    }
                    .clipShape(Shapes.control)
                }
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(waiting ? "\(name), uploading: \(words)" : words.isEmpty ? name : "\(name), \(words)")
            Button(action: onRemove) {
                PhIcon(Ph.x, size: 11, tint: .white).frame(width: 20, height: 20).background(Ui.plate.opacity(0.85), in: Squircle(7))
                    .frame(width: Fit.pointer ? 26 : 32, height: Fit.pointer ? 26 : 32).contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .offset(x: Fit.pointer ? 8 : 10, y: Fit.pointer ? -8 : -10)
            .accessibilityLabel("\(waiting ? "Stop uploading" : "Remove") \(a.name.isBlank ? "file" : a.name)")
        }
        .padding(.top, 4).padding(.trailing, 4)
        .accessibilityElement(children: .contain)
    }
}
