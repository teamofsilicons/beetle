import AppKit
import SwiftUI

// The thread on the Mac: the system's own scroll view. Scrolling moves what is already drawn and lays nothing out again.
// A message that is only words is a `PlainRow`: how tall it is comes from its words (`Said`), before there is a view of
// it. Every other row is drawn by SwiftUI in a view of its own. Rows are made a little before they come into sight;
// what is looked at stays where it is when anything over, under or beside it changes.

/// What one row shows. A row whose look is the same as before is left alone.
enum ThreadLook: Equatable {
    case older(Bool)
    case day(String), divider(String)
    case msg(ChatMessageRow)
    case work([Entry])
    case call(ChatCall, join: Bool)
    case pending(Outgoing, CGFloat, Int)
    case busy(CGFloat)
    case stuck(Blocked)
    case typing([String])

    /// The side of the thread it keeps to, when that gets wider or narrower.
    var right: Bool { switch self { case .msg(let r): return r.e.mine; case .pending: return true; default: return false } }
    var message: ChatMessageRow? { if case .msg(let r) = self { return r }; return nil }

    /// The same where a bubble may be this wide.
    func fitted(_ most: CGFloat) -> ThreadLook {
        switch self {
        case .msg(var r): r.wide = r.group && !r.e.mine ? most - 42 : most; return .msg(r)
        case .pending(let o, _, let stamp): return .pending(o, most, stamp)
        case .busy: return .busy(most)
        default: return self
        }
    }

    /// A column a little wider or narrower leaves it as it is: it only keeps to its side of it.
    func rides(from: CGFloat, to: CGFloat) -> Bool {
        switch self {
        case .msg, .pending, .day, .divider, .call, .older: return true
        // (Its words go as far as the column does.)
        case .work, .busy, .stuck, .typing: return to >= from
        }
    }
    /// How far it is moved to keep to it.
    func ride(from: CGFloat, to: CGFloat) -> CGFloat {
        switch self {
        case .day, .divider, .call, .older: return ((to - from) / 2).rounded()
        default: return right ? to - from : 0
        }
    }

    /// About how tall it will be, until it is made.
    var guess: CGFloat {
        switch self {
        case .older: return 28
        case .day, .divider, .typing: return 38
        case .work, .stuck: return 30
        // (Exactly as tall as it will be: nothing moves when it is made.)
        case .call: return ChatCallRow.height
        case .pending(let o, let wide, _): return Self.guess(o.text, wide) + 24 + CGFloat(o.attachments.count) * 70
        case .busy: return 60
        case .msg(let r):
            let files = r.e.attachments.reduce(0) { $0 + ($1.kind == "image" || $1.kind == "gif" ? 240 : 64) }
            return Self.guess(r.e.text, r.wide) + CGFloat(files) + (r.first ? 8 : 2) + (r.e.reply == nil ? 0 : 50) + (r.e.reactions.isEmpty ? 0 : 28)
        }
    }

    private static func guess(_ text: String, _ wide: CGFloat) -> CGFloat {
        if text.isEmpty { return 0 }
        let fits = max(10, Int(wide / 7))
        return 16 + 20.5 * CGFloat(text.utf8.split(separator: 10, omittingEmptySubsequences: false).reduce(0) { $0 + 1 + $1.count / fits })
    }
}

/// What the page around the thread is told: whether its end is in sight, and whether what came before is wanted.
@MainActor @Observable
final class ThreadPlace {
    fileprivate(set) var atEnd = true
    fileprivate(set) var nearTop = false
}

/// The same for every row.
struct ThreadDress: Equatable {
    /// How wide the column of messages is (the page finds out).
    var column: CGFloat
    var theme: ChatTheme
    /// VoiceOver is on: each message says what can be done with it.
    var spoken: Bool
}

/// One row, in a view of its own.
private final class ThreadHost: NSHostingView<AnyView> {
    weak var line: ThreadLine?
    var measuring = false
    var grew: (ThreadLine) -> Void = { _ in }

    required init(rootView: AnyView) {
        super.init(rootView: rootView)
        sizingOptions = [.intrinsicContentSize]
        safeAreaRegions = []
        autoresizingMask = []
    }
    required init?(coder: NSCoder) { nil }

    /// (Not every system says so by itself: what is in it says how tall it is too, see `root`.)
    override func invalidateIntrinsicContentSize() {
        super.invalidateIntrinsicContentSize()
        if !measuring, let line { grew(line) }
    }
}

private final class ThreadLine {
    let id: String
    var look: ThreadLook
    var top: CGFloat = 0
    var height: CGFloat
    /// Its height was measured, not guessed.
    var known = false
    var host: NSView?
    /// How wide the column was when its view was last made for it, and whether that view is behind what it shows now.
    var made: CGFloat = 0
    var behind = false
    /// Only words: a `PlainRow`.
    var plain = false
    /// It was seen coming in.
    var arrived = false
    init(_ id: String, _ look: ThreadLook) { self.id = id; self.look = look; height = look.guess }
    var bottom: CGFloat { top + height }
}

/// The long page the rows lie on.
final class ThreadPage: NSView {
    private var lines: [ThreadLine] = []
    private var byId: [String: ThreadLine] = [:]
    private var dress = ThreadDress(column: 0, theme: ChatTheme(), spoken: false)
    /// What lies over its sides: the list of chats, a panel.
    private var left: CGFloat = 0, right: CGFloat = 0
    /// How wide a bubble may be: as long as there is room for it always the same, so its lines stay as they are when what
    /// is beside the thread gets wider.
    static let bubble: CGFloat = 560
    private var most = ThreadPage.bubble
    /// The column got another width a moment ago, and may again in the next: its rows are moved with it, and made for it at rest.
    private var resting: DispatchWorkItem?
    private let column = Column()
    private var changed: Set<ObjectIdentifier> = []
    /// The newest is in sight and stays there as more comes.
    private(set) var following = true
    private var reading = false
    private var moving = false
    /// Its chat is not open: it stays as it is.
    var parked = false {
        didSet {
            guard parked else { return }
            warming?.invalidate()
            warming = nil
            // What is out of sight is quickly made again.
            let s = seen
            for l in lines where l.plain && l.host != nil && (l.bottom < s.minY || l.top > s.maxY) { drop(l) }
        }
    }
    private var over: String?
    private var ahead: CGFloat = -1
    private var lastY: CGFloat = 0
    private var lastRoom = NSSize.zero
    private var warming: CADisplayLink?

    var place: ThreadPlace?
    var view: (ThreadLook) -> AnyView = { _ in AnyView(EmptyView()) }
    var menuOf: (ChatMessageRow, [BeetleMenu.Line]) -> BeetleMenu? = { _, _ in nil }

    private static let over: CGFloat = 10, under: CGFloat = 6

    private final class Column: NSView {
        override var isFlipped: Bool { true }
        override func hitTest(_ p: NSPoint) -> NSView? { let v = super.hitTest(p); return v === self ? nil : v }
    }

    override init(frame: NSRect) {
        super.init(frame: frame)
        wantsLayer = true
        column.wantsLayer = true
        addSubview(column)
    }
    required init?(coder: NSCoder) { nil }

    override var isFlipped: Bool { true }
    override var isOpaque: Bool { false }
    private var scroll: NSScrollView? { enclosingScrollView }
    private var seen: NSRect { scroll?.contentView.bounds ?? .zero }
    private var content: CGFloat { (lines.last?.bottom ?? 0) + Self.under }
    private var gap: CGFloat { frame.height - seen.maxY }

    // ---------- what it shows ----------

    /// The rows from the oldest to the newest. `eased`: what moves goes there, instead of being there.
    func show(_ looks: [(String, ThreadLook)], dress new: ThreadDress, right r: CGFloat, eased: Bool) {
        var new = new
        new.column = dress.column
        let redress = new != dress
        let before = eased ? spots() : [:]
        let hold = held()
        if redress {
            dress = new
            for l in lines { l.known = false; l.plain = isPlain(l.look); dressUp(l) }
        }
        if right != r { right = r; reach() }
        var next: [ThreadLine] = []
        next.reserveCapacity(looks.count)
        var left = byId
        for (id, look) in looks {
            let look = look.fitted(most)
            guard let l = left.removeValue(forKey: id) else {
                let l = ThreadLine(id, look)
                l.plain = isPlain(look)
                next.append(l)
                continue
            }
            if l.look != look {
                l.look = look
                l.plain = isPlain(look)
                if l.host == nil { if !l.known { l.height = look.guess } } else { dressUp(l) }
                l.known = false
            }
            next.append(l)
        }
        for l in left.values { drop(l) }
        if let o = over, left[o] != nil { over = nil }
        lines = next
        byId = Dictionary(next.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        settle(hold)
        if eased { ease(from: before) }
    }

    /// What lies over its left side is this wide now. `eased`: the rows go there.
    func clear(left l: CGFloat, eased: Bool) {
        guard l != left else { return }
        let before = eased ? spots() : [:], hold = held()
        left = l
        reach()
        settle(hold)
        if eased { ease(from: before) }
    }

    /// How wide its column is, and a bubble in it, in the room there is. Rows that are as tall as before in another width
    /// are moved with it; the others are made and measured again, those in sight at once.
    private func reach() {
        guard seen.width > 1 else { return }
        let c = max(200, min(seen.width - left - right, ChatView.most)), m = max(180, min(Self.bubble, c - 64)), was = dress.column
        if m != most {
            most = m
            for l in lines {
                let look = l.look.fitted(m)
                if look != l.look { l.look = look; l.known = false; l.behind = true }
            }
        }
        guard c != was else { return }
        dress.column = c
        for l in lines where !l.look.rides(from: l.made, to: c) { l.known = false; l.behind = true }
        guard was > 1 else { return }
        resting?.cancel()
        let w = DispatchWorkItem { [weak self] in MainActor.assumeIsolated { self?.rest() } }
        resting = w
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.35, execute: w)
    }

    /// The column stays as it is for a while: every row is made for it, those in sight now and the others between refreshes.
    private func rest() {
        resting = nil
        for l in lines where l.host != nil && l.made != dress.column { l.known = false; l.behind = true }
        settle(held())
    }

    private func isPlain(_ look: ThreadLook) -> Bool { look.message.map { PlainRow.shows($0, spoken: dress.spoken) } ?? false }

    /// Its view shows what it is now. One of the other kind goes, and is made when it is wanted.
    private func dressUp(_ l: ThreadLine) {
        l.behind = false
        if l.host != nil { l.made = dress.column }
        if l.plain, let h = l.host as? PlainRow, let r = l.look.message { h.show(r, theme: dress.theme, column: dress.column) } else if !l.plain, let h = l.host as? ThreadHost {
            h.measuring = true
            h.rootView = root(l)
            h.measuring = false
        } else if l.host != nil { drop(l) }
    }

    private func root(_ l: ThreadLine) -> AnyView {
        var look = l.look
        if case .msg(var r) = look { r.over = over == l.id; r.spoken = dress.spoken; look = .msg(r) }
        return AnyView(view(look).padding(.horizontal, 20).frame(width: l.made).fixedSize(horizontal: false, vertical: true)
            // Something in it got taller or shorter by itself: a picture's card came, the steps of some work were opened.
            .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { [weak self, weak l] h in
                guard let self, let l, l.known, abs(h - l.height) > 1 else { return }
                self.grew(l)
            }
            .frame(minHeight: 0, maxHeight: .infinity, alignment: .top)
            .environment(\.chatTheme, dress.theme).tint(dress.theme.tint))
    }

    // ---------- where the rows are ----------

    private enum Hold { case end, row(ThreadLine, CGFloat), none }

    /// What keeps its place while the rest changes: the end when it is in sight, else the first row looked at.
    private func held() -> Hold {
        if following { return .end }
        let y = seen.minY
        var first: ThreadLine?
        for l in lines[index(at: y)...] {
            if l.top >= seen.maxY { break }
            if first == nil { first = l }
            if l.known, l.top >= y || l.bottom > y + 40 { return .row(l, l.top - y) }
        }
        return first.map { .row($0, $0.top - y) } ?? .none
    }

    /// The first row that reaches below this.
    private func index(at y: CGFloat) -> Int {
        var a = 0, b = lines.count
        while a < b { let m = (a + b) / 2; if lines[m].bottom <= y { a = m + 1 } else { b = m } }
        return a
    }

    private func lay() {
        let room = seen.size
        var y = Self.over
        for l in lines { l.top = y; y += l.height }
        let all = y + Self.under
        if all < room.height { let d = room.height - all; for l in lines { l.top += d } }
        let size = NSSize(width: room.width, height: max(all, room.height))
        if frame.size != size { setFrameSize(size) }
        center(room.width, size.height)
        for l in lines { if let h = l.host, h.superview != nil { put(h, l) } }
    }

    private func center(_ wide: CGFloat, _ tall: CGFloat) {
        let f = NSRect(x: (left + (wide - left - right - dress.column) / 2).rounded(), y: 0, width: dress.column, height: tall)
        if column.frame != f { column.frame = f }
    }

    private func put(_ h: NSView, _ l: ThreadLine) {
        let f = NSRect(x: l.look.ride(from: l.made, to: dress.column), y: l.top, width: l.made, height: l.height)
        if h.frame != f { h.frame = f }
    }

    private func back(to hold: Hold) {
        var y = seen.minY
        switch hold {
        case .end: y = frame.height - seen.height
        case .row(let l, let d): if byId[l.id] === l { y = l.top - d }
        case .none: break
        }
        go(y)
    }

    private func go(_ y: CGFloat) {
        guard let clip = scroll?.contentView else { return }
        let to = min(max(0, y), max(0, frame.height - clip.bounds.height))
        // (While it bounces at an end, that is the system's to bring back.)
        guard abs(to - clip.bounds.minY) > 0.25, !(reading && (clip.bounds.minY < 0 || clip.bounds.maxY > frame.height)) else { return }
        moving = true
        clip.scroll(to: NSPoint(x: 0, y: to))
        scroll?.reflectScrolledClipView(clip)
        moving = false
        lastY = seen.minY
        lastRoom = NSSize(width: content, height: seen.height)
    }

    /// Lays everything out again and has the rows in sight made and measured.
    private func settle(_ hold: Hold) {
        // (Not before it is in the window: rows take things from it, and would be measured all over again there.)
        guard seen.height > 1, dress.column > 1, window != nil, !parked else { return }
        lay()
        back(to: hold)
        for _ in 0..<12 {
            let some = lines[index(at: seen.minY)...].prefix { $0.top < seen.maxY }.filter { !$0.known }
            if some.isEmpty { break }
            for l in some { measure(l) }
            lay()
            back(to: hold)
        }
        tile()
        tell()
        warm()
    }

    private func make(_ l: ThreadLine) -> ThreadHost {
        if let h = l.host as? ThreadHost { return h }
        l.made = dress.column
        l.behind = false
        let h = ThreadHost(rootView: root(l))
        h.line = l
        h.grew = { [weak self] l in self?.grew(l) }
        l.host = h
        return h
    }

    /// Puts a message that is only words on the page.
    private func stand(_ l: ThreadLine) {
        guard l.host == nil, let r = l.look.message else { return }
        let h = PlainRow(frame: NSRect(x: 0, y: l.top, width: dress.column, height: l.height))
        h.show(r, theme: dress.theme, column: dress.column)
        l.host = h
        l.made = dress.column
        l.behind = false
        column.addSubview(h)
        if !l.arrived, !r.e.mine, let at = When.parse(r.e.at), abs(Date().timeIntervalSince(at)) < 2.5 { h.arrive() }
        l.arrived = true
    }


    private func measure(_ l: ThreadLine) {
        if l.plain, let r = l.look.message {
            l.height = PlainRow.plan(r, theme: dress.theme, column: dress.column).height
            l.known = true
            if l.behind { dressUp(l) }
            return
        }
        if l.behind, l.host != nil { dressUp(l) }
        let h = make(l)
        h.measuring = true
        // In the window first: what it takes from there (the screen, light or dark) would have it measured all over again.
        if h.superview == nil { put(h, l); column.addSubview(h) }
        l.height = max(0, h.intrinsicContentSize.height.rounded(.up))
        l.known = true
        h.measuring = false
    }

    private func grew(_ l: ThreadLine) {
        changed.insert(ObjectIdentifier(l))
        needsLayout = true
        // (A row mostly says so while the window lays itself out, when this page had its turn: that goes unheard.)
        guard !asked else { return }
        asked = true
        RunLoop.main.perform(inModes: [.common]) { [weak self] in MainActor.assumeIsolated { self?.asked = false; self?.regrow() } }
    }
    private var asked = false

    override func layout() {
        super.layout()
        regrow()
    }

    /// Those that got taller or shorter by themselves have their room.
    private func regrow() {
        guard !changed.isEmpty else { return }
        let some = lines.filter { changed.contains(ObjectIdentifier($0)) && $0.host != nil && !$0.plain }
        changed = []
        let hold = held(), was = some.map(\.height), before = spots()
        for l in some { measure(l) }
        let other = zip(some, was).filter { $0.height != $1 }.map(\.0)
        guard let at = other.first else { return }
        guard case .work = at.look, other.count == 1, !parked, window != nil else { settle(hold); return }
        // The steps of some work were opened or put away: the line that was pressed stays where it is, or goes up
        // as far as it takes to see them. (Of several turns on one line, each has a line of its own in it.)
        let d = at.top - seen.minY, p = window.map { convert($0.mouseLocationOutsideOfEventStream, from: nil) } ?? .zero
        let old = was[some.firstIndex { $0 === at } ?? 0], on = p.y > at.top && p.y < at.top + max(at.height, old) ? p.y - at.top : nil
        // Where what was opened ends, which is before the end of the row when it was a turn further up in it.
        let end = on.map { min(at.height, $0 + 30 + max(0, at.height - old)) } ?? at.height
        following = false
        settle(.row(at, max(min(d, seen.height - end - Self.under), min(d, -max(0, (on ?? 0) - 20)))))
        following = gap <= 1
        tell()
        ease(from: before)
    }

    /// Shown again: from its end, as a chat always opens.
    func again() {
        following = true
        reading = false
        over = nil
        tools?.isHidden = true
        settle(held())
    }

    private func drop(_ l: ThreadLine) {
        (l.host as? PlainRow)?.letGo()
        l.host?.removeFromSuperview()
        l.host = nil
    }

    /// The rows in sight and close by are on the page; those far off are taken down, and forgotten further on.
    private func tile() {
        let s = seen, at = s.insetBy(dx: 0, dy: -160)
        let near = s.insetBy(dx: 0, dy: -s.height), far = s.insetBy(dx: 0, dy: -s.height * 6), by = s.insetBy(dx: 0, dy: -s.height * 1.6)
        for l in lines {
            let close = l.bottom > near.minY && l.top < near.maxY
            if l.plain {
                if let h = l.host {
                    if close { put(h, l); if h.isHidden { h.isHidden = false } }
                    // (What is selected stays selected out of sight.)
                    else if l.bottom > by.minY, l.top < by.maxY { if !h.isHidden { h.isHidden = true } } else if (h as? PlainRow)?.picked != true { drop(l) }
                } else if l.known, l.bottom > at.minY, l.top < at.maxY { stand(l) }
                continue
            }
            guard let h = l.host else { continue }
            if l.known, close {
                put(h, l)
                if h.isHidden { h.isHidden = false }
            } else if l.bottom < far.minY || l.top > far.maxY { drop(l); l.known = false } else if !h.isHidden { h.isHidden = true }
        }
        if let id = over, let l = byId[id], tools?.isHidden == false { beside(l) }
    }

    // ---------- made ahead ----------

    /// The next rows in the direction the thread is read are made between two refreshes of the screen, a few at a time.
    private func warm() {
        guard warming == nil, resting == nil, window != nil, !parked, nextCold() != nil else { return }
        let link = displayLink(target: self, selector: #selector(warmed))
        link.add(to: .main, forMode: .common)
        warming = link
    }

    private func nextCold() -> ThreadLine? {
        let s = seen, room = s.height
        let here = index(at: s.minY)
        // Words are measured far ahead (that is all it takes to know where everything is) and put up only close by.
        func cold(_ l: ThreadLine) -> Bool { !l.known || (l.host == nil && (!l.plain || (l.bottom > s.minY - room * 0.9 && l.top < s.maxY + room * 0.9))) }
        func up() -> ThreadLine? {
            var i = min(here, lines.count - 1)
            while i >= 0, lines[i].bottom > s.minY - room * 2 { if cold(lines[i]) { return lines[i] }; i -= 1 }
            return nil
        }
        func down() -> ThreadLine? {
            var i = here
            while i < lines.count, lines[i].top < s.maxY + room * 2 { if cold(lines[i]) { return lines[i] }; i += 1 }
            return nil
        }
        return (ahead < 0 ? up() ?? down() : down() ?? up()) ?? lines.last { $0.plain && !$0.known }
    }

    @objc private func warmed(_ link: CADisplayLink) {
        // (What would be made ahead now is another in a moment.)
        if resting != nil { link.invalidate(); warming = nil; return }
        let until = CACurrentMediaTime() + 0.0025
        let hold = held()
        var any = false, moved = false
        while let l = nextCold() {
            any = true
            if !l.known { let was = l.height; measure(l); if l.height != was { moved = true } } else { stand(l) }
            if CACurrentMediaTime() > until { break }
        }
        guard any else { link.invalidate(); warming = nil; return }
        if moved { lay(); back(to: hold) }
        tile()
    }

    // ---------- scrolling ----------

    /// The thread was moved, by the reader or by the page.
    func moved() {
        guard !moving, !parked, window != nil, seen.height > 1 else { return }
        let y = seen.minY, room = NSSize(width: content, height: seen.height)
        // (A plain mouse's wheel doesn't say when it starts and ends. What moves while all stays as tall as it was is the reader.)
        let read = abs(y - lastY) > 0.5 && room == lastRoom
        if abs(y - lastY) > 0.5 { ahead = y < lastY ? -1 : 1 }
        lastY = y
        lastRoom = room
        if reading || read || !following { following = gap <= 1 }
        let some = lines.isEmpty ? [] : lines[index(at: y)...].prefix { $0.top < seen.maxY }.filter { !$0.known }
        if !some.isEmpty { settle(held()) } else { tile(); tell(); warm() }
    }

    func reading(_ on: Bool) {
        reading = on
        if on { hover(nil) } else { following = gap <= 1; look() }
    }

    /// The room for it changed: wider, narrower, taller.
    func refit() {
        let hold = held()
        reach()
        settle(hold)
    }

    private func tell() {
        guard let place else { return }
        let end = gap <= ChatFit.near
        let top = content <= seen.height + 1 || (!following && gap > 1 && seen.minY < ChatFit.far)
        if place.atEnd != end || place.nearTop != top {
            // (Not in the middle of the page's own update.)
            DispatchQueue.main.async { if place.atEnd != end { place.atEnd = end }; if place.nearTop != top { place.nearTop = top } }
        }
    }

    /// To the newest. From far up only the last of the way is seen.
    func toEnd(eased: Bool) {
        let from = seen.minY
        following = true
        settle(.end)
        if eased { glide(seen.minY - from) }
    }

    func to(_ id: String) {
        guard let l = byId[id] else { return }
        let from = seen.minY
        following = false
        for _ in 0..<3 { go(l.top - max(0, (seen.height - l.height) / 2)); settle(held()) }
        following = gap <= 1
        glide(seen.minY - from)
    }

    // ---------- moving there ----------

    private var still: Bool { NSWorkspace.shared.accessibilityDisplayShouldReduceMotion }

    /// The page is already there; it is drawn on its way, by the system's compositor.
    private func glide(_ by: CGFloat) {
        guard abs(by) > 1, !still else { return }
        let most = seen.height * 0.9
        column.layer?.add(Slide.from(min(max(by, -most), most), "transform.translation.y", time: 0.34), forKey: nil)
    }

    /// Where each row in sight is drawn.
    private func spots() -> [String: NSPoint] {
        let s = seen
        var out: [String: NSPoint] = [:]
        for l in lines where l.host?.isHidden == false && l.bottom > s.minY && l.top < s.maxY { out[l.id] = NSPoint(x: column.frame.minX + (l.look.right ? column.frame.width : 0), y: l.top - s.minY) }
        return out
    }

    private func ease(from before: [String: NSPoint]) {
        guard !before.isEmpty, !still else { return }
        let now = spots()
        // What only now came in goes along with the row over it.
        var along: CGFloat = 0
        for l in lines {
            guard let at = now[l.id] else { continue }
            let was = before[l.id]
            if let was { along = was.y - at.y }
            let dy = was.map { $0.y - at.y } ?? max(0, along), dx = (was?.x ?? at.x) - at.x
            if abs(dy) > 0.5, abs(dy) < 2400 { l.host?.layer?.add(Slide.from(dy, "transform.translation.y", bounce: 0.12, time: 0.34), forKey: nil) }
            if abs(dx) > 0.5 { l.host?.layer?.add(Slide.from(dx), forKey: nil) }
        }
    }

    // ---------- the pointer ----------

    override func updateTrackingAreas() {
        super.updateTrackingAreas()
        trackingAreas.filter { $0.owner === self }.forEach(removeTrackingArea)
        addTrackingArea(NSTrackingArea(rect: .zero, options: [.mouseMoved, .mouseEnteredAndExited, .activeInActiveApp, .inVisibleRect], owner: self))
    }

    override func mouseMoved(with e: NSEvent) { if !reading { hover(line(at: e.locationInWindow)) } }
    override func mouseEntered(with e: NSEvent) { if !reading { hover(line(at: e.locationInWindow)) } }
    override func mouseExited(with e: NSEvent) { hover(nil) }

    private func look() { if let w = window { hover(line(at: w.mouseLocationOutsideOfEventStream)) } }

    private func line(at p: NSPoint) -> ThreadLine? {
        let q = convert(p, from: nil)
        guard seen.contains(q), q.x >= left, q.x < bounds.width - right else { return nil }
        let i = index(at: q.y)
        return i < lines.count && lines[i].top <= q.y ? lines[i] : nil
    }

    private func hover(_ l: ThreadLine?) {
        // (While its reactions or its menu are open a message keeps them.)
        if picking || BeetleMenu.isOpen { return }
        let id = l?.look.message == nil ? nil : l?.id
        guard id != over else { return }
        let old = over.flatMap { byId[$0] }
        over = id
        for l in [old, l].compactMap({ $0 }) where l.look.message != nil && !l.plain { dressUp(l); if let h = l.host { put(h, l) } }
        if let l, l.plain, let r = l.look.message, !r.selecting { offer(r); beside(l) } else { tools?.isHidden = true }
    }

    /// What the pointer on a message of words offers: one set for all of them, put beside the one it is on.
    private var tools: NSHostingView<AnyView>?
    private var picking = false { didSet { if !picking, oldValue { look() } } }

    private func offer(_ r: ChatMessageRow) {
        let all = AnyView(ChatTools(e: r.e, acts: r.acts, on: r.on, picking: Binding(get: { [weak self] in self?.picking ?? false }, set: { [weak self] in self?.picking = $0; self?.offerAgain() }))
            .fixedSize().id(r.e.id).environment(\.chatTheme, dress.theme).tint(dress.theme.tint))
        if let tools { tools.rootView = all } else {
            let h = NSHostingView(rootView: all)
            h.sizingOptions = [.intrinsicContentSize]
            h.safeAreaRegions = []
            tools = h
        }
    }
    private func offerAgain() { if let id = over, let l = byId[id], l.plain, let r = l.look.message { offer(r) } }

    /// In the middle of its bubble, as far as that is in sight.
    private func beside(_ l: ThreadLine) {
        guard let tools, let b = (l.host as? PlainRow)?.plan?.bubble, let r = l.look.message else { return }
        let s = tools.intrinsicContentSize, side = PlainRow.side, by = l.look.ride(from: l.made, to: dress.column)
        let x = r.e.mine ? max(side, by + b.minX - 6 - s.width) : min(dress.column - side - s.width, by + b.maxX + 6)
        let over = max(l.top + b.minY, min(seen.minY, l.bottom)), under = min(l.top + b.maxY, max(seen.maxY, l.top))
        let f = NSRect(x: x, y: Floating.middle(over, under, s.height, in: seen.minY...max(seen.minY, seen.maxY)), width: s.width, height: s.height).onPixels
        if tools.frame != f { tools.frame = f }
        if tools.superview == nil || column.subviews.last !== tools { column.addSubview(tools) }
        tools.isHidden = false
    }

    // ---------- a right click ----------

    /// Anywhere on a message it asks for that message's menu, whatever lies there.
    override func hitTest(_ p: NSPoint) -> NSView? {
        let v = super.hitTest(p)
        guard v != nil, let e = NSApp.currentEvent, e.asksMenu, e.window === window, line(at: e.locationInWindow)?.look.message != nil else { return v }
        return self
    }
    /// (With Control held too, as a right click: at once, though the window isn't in front.)
    override func acceptsFirstMouse(for e: NSEvent?) -> Bool { e?.asksMenu == true }
    override func rightMouseDown(with e: NSEvent) { if !offers(e) { super.rightMouseDown(with: e) } }
    override func mouseDown(with e: NSEvent) { if !e.asksMenu || !offers(e) { super.mouseDown(with: e) } }

    private func offers(_ e: NSEvent) -> Bool {
        guard let window, let up = superview, let r = line(at: e.locationInWindow)?.look.message else { return false }
        let words = (super.hitTest(up.convert(e.locationInWindow, from: nil)) as? BubbleText)?.pickedLines(e) ?? []
        guard let menu = menuOf(r, words) else { return false }
        menu.open(.pointer, over: window) { [weak self] in self?.look() }
        return true
    }

    // ---------- the window ----------

    override func viewDidMoveToWindow() {
        super.viewDidMoveToWindow()
        if window == nil { warming?.invalidate(); warming = nil } else { settle(held()) }
    }

    override func isAccessibilityElement() -> Bool { false }
}

final class ThreadScroll: NSScrollView {
    let page = ThreadPage()
    private var heard: [NSObjectProtocol] = []

    override init(frame: NSRect) {
        super.init(frame: frame)
        drawsBackground = false
        hasVerticalScroller = true
        autohidesScrollers = true
        horizontalScrollElasticity = .none
        automaticallyAdjustsContentInsets = false
        contentView.postsBoundsChangedNotifications = true
        documentView = page
        let hear = { [weak self] (n: Notification.Name, of: Any?, f: @escaping @MainActor (ThreadPage) -> Void) in
            guard let self else { return }
            self.heard.append(NotificationCenter.default.addObserver(forName: n, object: of, queue: nil) { [weak self] _ in MainActor.assumeIsolated { if let p = self?.page { f(p) } } })
        }
        hear(NSView.boundsDidChangeNotification, contentView) { $0.moved() }
        hear(NSScrollView.willStartLiveScrollNotification, self) { $0.reading(true) }
        hear(NSScrollView.didEndLiveScrollNotification, self) { $0.reading(false) }
    }
    required init?(coder: NSCoder) { nil }
    deinit { heard.forEach(NotificationCenter.default.removeObserver) }

    private var was = NSSize.zero
    override func tile() {
        super.tile()
        guard contentView.bounds.size != was else { return }
        was = contentView.bounds.size
        page.refit()
    }
}

/// The thread, as the page puts it among the rest.
struct ThreadView: NSViewRepresentable {
    var keep: (ThreadScroll) -> Void
    var looks: [(String, ThreadLook)]
    var dress: ThreadDress
    var right: CGFloat
    var place: ThreadPlace
    var jump: ChatJump
    /// Changes that are shown moving into place. Not while an answer is being written out.
    var eased: Bool
    var view: (ThreadLook) -> AnyView
    var menu: (ChatMessageRow, [BeetleMenu.Line]) -> BeetleMenu?

    /// One for each time the page says what is in it. (The system comes by with the same again at every step of a scroll.)
    private let turn = Turn()
    fileprivate final class Turn {}

    final class Coordinator { var jump = 0, filled = false; fileprivate var turn: Turn? }
    func makeCoordinator() -> Coordinator { Coordinator() }

    func makeNSView(context: Context) -> ThreadScroll {
        context.coordinator.jump = jump.n
        let s = ThreadScroll(frame: .zero)
        keep(s)
        return s
    }

    func updateNSView(_ s: ThreadScroll, context: Context) {
        let c = context.coordinator
        guard c.turn !== turn else { return }
        c.turn = turn
        s.page.place = place
        s.page.view = view
        s.page.menuOf = menu
        if s.scrollerInsets.right != right { s.scrollerInsets = NSEdgeInsets(top: 0, left: 0, bottom: 0, right: right) }
        s.page.show(looks, dress: dress, right: right, eased: eased && c.filled)
        c.filled = !looks.isEmpty
        guard c.jump != jump.n else { return }
        c.jump = jump.n
        if let id = jump.to { s.page.to(id) } else { s.page.toEnd(eased: jump.animation != nil) }
    }

    func sizeThatFits(_ p: ProposedViewSize, nsView: ThreadScroll, context: Context) -> CGSize? { p.replacingUnspecifiedDimensions(by: CGSize(width: 400, height: 300)) }
}
