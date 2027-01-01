import SwiftUI
#if os(macOS)
import AppKit
#else
import UIKit
#endif

/// The icons of the Apple apps are the system's own (SF Symbols): sharp at every size and as heavy as the words
/// beside them. They are still called what the web, Android and silicons call them, by Phosphor's names (`Ph`);
/// one the system has no drawing for (the beetle, DNA, a sticker) is Phosphor's.
enum Symbols {
    /// What the system calls it.
    static let names: [String: String] = [
        Ph.x: "xmark", Ph.check: "checkmark", Ph.plus: "plus", Ph.minus: "minus", Ph.plusCircle: "plus.circle", Ph.minusCircle: "minus.circle", Ph.checkCircle: "checkmark.circle", Ph.xCircle: "xmark.circle", Ph.checkSquare: "checkmark.square", Ph.xSquare: "xmark.square", Ph.square: "square", Ph.circle: "circle", Ph.radioButton: "circle.inset.filled", Ph.prohibit: "nosign",
        Ph.magnifyingGlass: "magnifyingglass", Ph.dotsThree: "ellipsis", Ph.dotsThreeCircle: "ellipsis.circle", Ph.dotsThreeVertical: "ellipsis", Ph.squaresFour: "square.grid.2x2", Ph.gridFour: "square.grid.2x2", Ph.list: "list.bullet", Ph.listBullets: "list.bullet", Ph.listNumbers: "list.number", Ph.listChecks: "checklist", Ph.slidersHorizontal: "slider.horizontal.3", Ph.funnel: "line.3.horizontal.decrease", Ph.gearSix: "gearshape", Ph.gear: "gearshape", Ph.sidebarSimple: "sidebar.right", Ph.sidebar: "sidebar.left",
        Ph.caretDown: "chevron.down", Ph.caretUp: "chevron.up", Ph.caretLeft: "chevron.left", Ph.caretRight: "chevron.right", Ph.caretUpDown: "chevron.up.chevron.down",
        Ph.arrowUp: "arrow.up", Ph.arrowDown: "arrow.down", Ph.arrowLeft: "arrow.left", Ph.arrowRight: "arrow.right", Ph.arrowUpRight: "arrow.up.right", Ph.arrowCircleDown: "arrow.down.circle", Ph.arrowCircleUp: "arrow.up.circle", Ph.arrowClockwise: "arrow.clockwise", Ph.arrowCounterClockwise: "arrow.counterclockwise", Ph.arrowsClockwise: "arrow.triangle.2.circlepath", Ph.arrowBendUpLeft: "arrowshape.turn.up.left", Ph.arrowBendUpRight: "arrowshape.turn.up.right", Ph.arrowUUpLeft: "arrow.uturn.backward", Ph.arrowUUpRight: "arrow.uturn.forward", Ph.arrowSquareOut: "arrow.up.right.square", Ph.arrowsOut: "arrow.up.left.and.arrow.down.right", Ph.arrowsOutSimple: "arrow.up.left.and.arrow.down.right", Ph.arrowsInSimple: "arrow.down.right.and.arrow.up.left", Ph.arrowsSplit: "arrow.triangle.branch", Ph.gitBranch: "arrow.triangle.branch", Ph.shuffle: "shuffle",
        Ph.downloadSimple: "arrow.down.to.line", Ph.download: "square.and.arrow.down", Ph.uploadSimple: "arrow.up.to.line", Ph.upload: "square.and.arrow.up", Ph.export: "square.and.arrow.up", Ph.shareNetwork: "square.and.arrow.up", Ph.share: "arrowshape.turn.up.right", Ph.paperPlaneTilt: "paperplane", Ph.paperPlaneRight: "paperplane",
        Ph.warning: "exclamationmark.triangle", Ph.warningCircle: "exclamationmark.circle", Ph.info: "info.circle", Ph.question: "questionmark.circle", Ph.sparkle: "sparkles", Ph.magicWand: "wand.and.stars", Ph.lightning: "bolt", Ph.lightningSlash: "bolt.slash", Ph.power: "power", Ph.plugs: "powerplug", Ph.plug: "powerplug",
        Ph.phone: "phone", Ph.phoneCall: "phone", Ph.phoneDisconnect: "phone.down", Ph.phoneX: "phone.down", Ph.phoneOutgoing: "phone.arrow.up.right", Ph.phoneIncoming: "phone.arrow.down.left", Ph.videoCamera: "video", Ph.videoCameraSlash: "video.slash", Ph.microphone: "mic", Ph.microphoneSlash: "mic.slash", Ph.speakerHigh: "speaker.wave.2", Ph.speakerLow: "speaker.wave.1", Ph.speakerSlash: "speaker.slash", Ph.headphones: "headphones", Ph.screencast: "rectangle.inset.filled.and.person.filled", Ph.waveform: "waveform", Ph.pulse: "waveform.path.ecg",
        Ph.camera: "camera", Ph.cameraRotate: "arrow.triangle.2.circlepath.camera", Ph.image: "photo", Ph.images: "photo.on.rectangle", Ph.filmStrip: "film", Ph.filmSlate: "movieclapper", Ph.musicNotes: "music.note", Ph.musicNote: "music.note", Ph.play: "play", Ph.pause: "pause", Ph.stop: "stop", Ph.record: "record.circle", Ph.skipForward: "forward.end", Ph.skipBack: "backward.end",
        Ph.chatCircle: "message", Ph.chat: "message", Ph.chatText: "text.bubble", Ph.chatCircleText: "text.bubble", Ph.chatsCircle: "bubble.left.and.bubble.right", Ph.chats: "bubble.left.and.bubble.right", Ph.envelopeSimple: "envelope", Ph.envelope: "envelope", Ph.bell: "bell", Ph.bellSlash: "bell.slash", Ph.bellRinging: "bell.and.waves.left.and.right", Ph.smiley: "face.smiling", Ph.heart: "heart", Ph.star: "star", Ph.thumbsUp: "hand.thumbsup", Ph.thumbsDown: "hand.thumbsdown", Ph.quotes: "quote.opening", Ph.paperclip: "paperclip", Ph.link: "link", Ph.at: "at", Ph.hash: "number",
        Ph.user: "person", Ph.userCircle: "person.crop.circle", Ph.userPlus: "person.badge.plus", Ph.userMinus: "person.badge.minus", Ph.users: "person.2", Ph.usersThree: "person.2", Ph.addressBook: "person.crop.rectangle", Ph.identificationCard: "person.text.rectangle", Ph.personSimpleWalk: "figure.walk", Ph.personSimpleRun: "figure.run", Ph.personSimpleBike: "figure.outdoor.cycle", Ph.hand: "hand.raised", Ph.handPalm: "hand.raised", Ph.handTap: "hand.tap", Ph.handArrowUp: "hand.point.up.left",
        Ph.file: "doc", Ph.fileText: "doc.text", Ph.filePdf: "doc.richtext", Ph.fileZip: "doc.zipper", Ph.files: "doc.on.doc", Ph.copy: "doc.on.doc", Ph.clipboardText: "list.clipboard", Ph.clipboard: "clipboard", Ph.folder: "folder", Ph.folderOpen: "folder", Ph.notePencil: "square.and.pencil", Ph.pencilSimple: "pencil", Ph.pencil: "pencil", Ph.penNib: "pencil.tip", Ph.scribbleLoop: "scribble.variable", Ph.eraser: "eraser", Ph.textAa: "textformat.size", Ph.article: "doc.plaintext", Ph.note: "note.text", Ph.notebook: "book.closed", Ph.book: "book.closed", Ph.bookOpen: "book", Ph.books: "books.vertical", Ph.bookmarkSimple: "bookmark", Ph.bookmark: "bookmark", Ph.briefcase: "briefcase", Ph.trash: "trash", Ph.archive: "archivebox", Ph.stack: "square.stack.3d.up", Ph.cube: "cube", Ph.package: "shippingbox",
        Ph.pushPin: "pin", Ph.pushPinSimple: "pin", Ph.pushPinSlash: "pin.slash", Ph.eye: "eye", Ph.eyeSlash: "eye.slash", Ph.lockSimple: "lock", Ph.lock: "lock", Ph.lockOpen: "lock.open", Ph.key: "key", Ph.signIn: "person.badge.key", Ph.signOut: "rectangle.portrait.and.arrow.right", Ph.shield: "shield", Ph.shieldCheck: "checkmark.shield", Ph.fingerprint: "touchid",
        Ph.desktop: "desktopcomputer", Ph.monitor: "display", Ph.laptop: "laptopcomputer", Ph.deviceMobile: "iphone", Ph.deviceTablet: "ipad", Ph.devices: "macbook.and.iphone", Ph.terminal: "terminal", Ph.terminalWindow: "terminal", Ph.appWindow: "macwindow", Ph.browser: "macwindow", Ph.code: "chevron.left.forwardslash.chevron.right", Ph.keyboard: "keyboard", Ph.cursorClick: "cursorarrow.click", Ph.hardDrive: "internaldrive", Ph.hardDrives: "server.rack", Ph.database: "cylinder.split.1x2", Ph.wifiHigh: "wifi", Ph.wifiSlash: "wifi.slash", Ph.cloud: "cloud", Ph.cloudSlash: "icloud.slash", Ph.batteryHigh: "battery.75percent", Ph.batteryFull: "battery.100percent", Ph.batteryLow: "battery.25percent", Ph.brain: "brain", Ph.gauge: "gauge.with.dots.needle.50percent", Ph.cpu: "cpu", Ph.printer: "printer", Ph.gameController: "gamecontroller",
        Ph.clock: "clock", Ph.clockCounterClockwise: "clock.arrow.circlepath", Ph.timer: "timer", Ph.alarm: "alarm", Ph.calendarBlank: "calendar", Ph.calendar: "calendar", Ph.calendarCheck: "calendar.badge.checkmark", Ph.calendarPlus: "calendar.badge.plus", Ph.hourglass: "hourglass", Ph.sun: "sun.max", Ph.moon: "moon", Ph.cloudSun: "cloud.sun", Ph.cloudRain: "cloud.rain", Ph.cloudSnow: "cloud.snow", Ph.cloudLightning: "cloud.bolt", Ph.cloudFog: "cloud.fog", Ph.wind: "wind", Ph.snowflake: "snowflake", Ph.umbrella: "umbrella", Ph.thermometer: "thermometer.medium", Ph.thermometerSimple: "thermometer.medium", Ph.drop: "drop", Ph.fire: "flame", Ph.leaf: "leaf", Ph.tree: "tree", Ph.plant: "leaf", Ph.mountains: "mountain.2", Ph.pawPrint: "pawprint",
        Ph.mapPin: "mappin.and.ellipse", Ph.mapPinSimpleLine: "mappin.and.ellipse", Ph.mapTrifold: "map", Ph.compass: "safari", Ph.navigationArrow: "location", Ph.crosshair: "scope", Ph.globe: "globe", Ph.globeSimple: "globe", Ph.house: "house", Ph.houseSimple: "house", Ph.houseLine: "house", Ph.buildings: "building.2", Ph.building: "building", Ph.storefront: "storefront", Ph.car: "car", Ph.bus: "bus", Ph.train: "tram", Ph.airplane: "airplane", Ph.airplaneTilt: "airplane", Ph.airplaneTakeoff: "airplane.departure", Ph.airplaneLanding: "airplane.arrival", Ph.bicycle: "bicycle", Ph.boat: "ferry", Ph.truck: "truck.box", Ph.suitcase: "suitcase", Ph.suitcaseRolling: "suitcase.rolling", Ph.bed: "bed.double", Ph.coffee: "cup.and.saucer", Ph.forkKnife: "fork.knife", Ph.wine: "wineglass", Ph.cake: "birthday.cake",
        Ph.shoppingCart: "cart", Ph.shoppingBag: "bag", Ph.shoppingBagOpen: "bag", Ph.creditCard: "creditcard", Ph.wallet: "wallet.pass", Ph.receipt: "scroll", Ph.coins: "dollarsign.circle", Ph.currencyDollar: "dollarsign", Ph.currencyEur: "eurosign", Ph.currencyGbp: "sterlingsign", Ph.currencyInr: "indianrupeesign", Ph.tag: "tag", Ph.gift: "gift", Ph.percent: "percent", Ph.chartLine: "chart.xyaxis.line", Ph.chartLineUp: "chart.line.uptrend.xyaxis", Ph.chartBar: "chart.bar", Ph.chartPie: "chart.pie", Ph.trendUp: "chart.line.uptrend.xyaxis", Ph.trendDown: "chart.line.downtrend.xyaxis", Ph.calculator: "plus.forwardslash.minus", Ph.scales: "scalemass", Ph.target: "target", Ph.flag: "flag", Ph.trophy: "trophy", Ph.medal: "medal", Ph.lightbulb: "lightbulb", Ph.graduationCap: "graduationcap", Ph.paintBrush: "paintbrush", Ph.palette: "paintpalette", Ph.wrench: "wrench.adjustable", Ph.hammer: "hammer", Ph.scissors: "scissors", Ph.barbell: "dumbbell", Ph.heartbeat: "waveform.path.ecg", Ph.pill: "pills", Ph.firstAid: "cross.case", Ph.stethoscope: "stethoscope", Ph.megaphone: "megaphone", Ph.broadcast: "antenna.radiowaves.left.and.right", Ph.newspaper: "newspaper", Ph.ticket: "ticket", Ph.qrCode: "qrcode", Ph.barcode: "barcode", Ph.translate: "character.bubble", Ph.toggleLeft: "switch.2", Ph.textT: "textformat", Ph.table: "tablecells", Ph.kanban: "rectangle.split.3x1", Ph.treeStructure: "point.3.connected.trianglepath.dotted", Ph.graph: "point.3.connected.trianglepath.dotted",
    ]

    struct Cut: Sendable { var name: String; var size: CGFloat }
    private final class Made: @unchecked Sendable {
        private let lock = NSLock()
        private var all: [String: Cut?] = [:]
        func get(_ key: String, _ make: () -> Cut?) -> Cut? {
            lock.lock(); defer { lock.unlock() }
            if let hit = all[key] { return hit }
            let c = make()
            all[key] = c
            return c
        }
    }
    private static let made = Made()

    /// The system's drawing of an icon, and how large its font is for it to fill a square of this size as the
    /// others do: a wide one is set smaller.
    static func cut(_ icon: String, size: CGFloat, fill: Bool) -> Cut? {
        guard let plain = names[icon] else { return nil }
        return made.get("\(plain)|\(size)|\(fill)") {
            let filled = fill ? natural("\(plain).fill").map { ("\(plain).fill", $0) } : nil
            guard let (name, s) = filled ?? natural(plain).map({ (plain, $0) }) else { return nil }
            let most = max(s.width, s.height * 1.06) / 100
            return Cut(name: name, size: min(size * 0.84, size * 1.02 / most))
        }
    }

    /// How large it is at 100 points.
    private static func natural(_ name: String) -> CGSize? {
        #if os(macOS)
        NSImage(systemSymbolName: name, accessibilityDescription: nil)?.withSymbolConfiguration(.init(pointSize: 100, weight: .regular))?.size
        #else
        UIImage(systemName: name, withConfiguration: UIImage.SymbolConfiguration(pointSize: 100, weight: .regular))?.size
        #endif
    }

    /// As a picture in one colour.
    static func picture(_ icon: String, size: CGFloat, fill: Bool = false) -> NativeImage? {
        guard let c = cut(icon, size: size, fill: fill) else { return nil }
        #if os(macOS)
        return NSImage(systemSymbolName: c.name, accessibilityDescription: nil)?.withSymbolConfiguration(.init(pointSize: c.size, weight: .regular))
        #else
        return UIImage(systemName: c.name, withConfiguration: UIImage.SymbolConfiguration(pointSize: c.size, weight: .regular))
        #endif
    }
}

/// One icon by its Phosphor name, in the colour around it. Widgets use it as it is; the apps through `PhIcon`.
struct Glyph: View {
    var icon: String
    var size: CGFloat
    var fill = false

    init(_ icon: String, _ size: CGFloat, fill: Bool = false) { self.icon = icon; self.size = size; self.fill = fill }

    var body: some View {
        Group {
            if let c = Symbols.cut(icon, size: size, fill: fill) { Image(systemName: c.name).font(.system(size: c.size)) } else {
                Text(verbatim: icon).font(Font(Fonts.phosphor(size, fill: fill, for: icon)))
            }
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }
}
