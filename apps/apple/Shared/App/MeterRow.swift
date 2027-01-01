import SwiftUI

/// One limit, like a battery: a full green bar means plenty left.
struct MeterRow: View {
    var meter: Meter
    @State private var shown = false

    private var words: String {
        if let left = meter.leftPct { return "\(left)% left" }
        if let r = meter.remaining {
            let unit = meter.unit == "ratio" ? "" : (meter.unit ?? "")
            return "\(Int(r)) \(unit) left".split(separator: " ").joined(separator: " ")
        }
        return ""
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack {
                Text(meter.label ?? "Limit").type(Txt.small.color(Ui.secondary)).frame(maxWidth: .infinity, alignment: .leading)
                Text(words).type(Txt.small.color(Ui.ink).weight(600)).contentTransition(.numericText())
            }
            if let left = meter.leftPct {
                GeometryReader { geo in
                    ZStack(alignment: .leading) {
                        Capsule().fill(Ui.muted)
                        Capsule().fill(usageLevel(left)?.fill ?? Ui.accent)
                            .frame(width: geo.size.width * CGFloat(shown ? max(2, min(100, left)) : 0) / 100)
                    }
                }
                .frame(height: 6)
                .padding(.top, 6)
                .animation(.spring(response: 0.6, dampingFraction: 0.85), value: left)
                .accessibilityHidden(true)
            }
            if let reset = meter.resetAt, !reset.isBlank {
                Text("Resets in \(When.until(reset))").type(Txt.tiny).padding(.top, 4)
            }
        }
        .onAppear { withAnimation(.spring(response: 0.7, dampingFraction: 0.85).delay(0.05)) { shown = true } }
    }
}
