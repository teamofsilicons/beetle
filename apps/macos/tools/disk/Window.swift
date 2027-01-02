import AppKit

/// How Finder shows the disk: the file it reads that from (.DS_Store), written here. Asking Finder itself to do it, with a
/// script, opens windows on the screen of whoever makes a release, needs a permission, and now and then forgets a part.
enum Window {
    static let picture = ".background/Beetle.tiff"

    static func lay(on volume: URL) throws {
        // Finder finds the picture by a bookmark (and, on older ones, an alias), so it has to be on the disk already.
        let file = volume.appendingPathComponent(picture)
        let bookmark = try file.bookmarkData(options: [], includingResourceValuesForKeys: nil, relativeTo: nil)
        let bar: CGFloat = 28
        let plist = { (d: [String: Any]) in try PropertyListSerialization.data(fromPropertyList: d, format: .binary, options: 0) }
        let window = try plist([
            "WindowBounds": "{{240, 260}, {\(Int(Scene.window.width)), \(Int(Scene.window.height + bar))}}",
            "ShowStatusBar": false, "ShowToolbar": false, "ShowTabView": false, "ShowPathbar": false, "ShowSidebar": false, "ContainerShowSidebar": false, "PreviewPaneVisibility": false, "SidebarWidth": 0,
        ])
        var view: [String: Any] = [
            "viewOptionsVersion": 1, "backgroundType": 2, "backgroundColorRed": 1.0, "backgroundColorGreen": 1.0, "backgroundColorBlue": 1.0,
            "iconSize": Double(Scene.icon), "textSize": 14.0, "gridSpacing": 100.0, "gridOffsetX": 0.0, "gridOffsetY": 0.0, "arrangeBy": "none",
            "labelOnBottom": true, "showIconPreview": true, "showItemInfo": false, "scrollPositionX": 0.0, "scrollPositionY": 0.0,
        ]
        if let alias = Alias.of(file) { view["backgroundImageAlias"] = alias }
        let icons = try plist(view)
        // What is hidden lies below the window, for those who have Finder show it.
        func at(_ p: CGPoint) -> Data { [UInt32(p.x), UInt32(p.y), 0xFFFF_FFFF, 0xFFFF_0000].reduce(into: Data()) { $0.append(big: $1) } }
        let below = CGPoint(x: 120, y: 900)
        try Store.write([
            (".", "bwsp", .blob(window)), (".", "icvp", .blob(icons)), (".", "icvl", .type("icnv")), (".", "pBBk", .blob(bookmark)), (".", "vSrn", .long(1)),
            ("Beetle.app", "Iloc", .blob(at(Scene.beetle))), ("Applications", "Iloc", .blob(at(Scene.applications))),
            (".background", "Iloc", .blob(at(below))), (".VolumeIcon.icns", "Iloc", .blob(at(below))), (".DS_Store", "Iloc", .blob(at(below))), (".fseventsd", "Iloc", .blob(at(below))),
        ], to: volume.appendingPathComponent(".DS_Store"))
        // "This disk has an icon of its own": a mark on the disk itself; the icon is .VolumeIcon.icns on it.
        var info = [UInt8](repeating: 0, count: 32)
        info[8] = 0x04
        guard setxattr(volume.path, "com.apple.FinderInfo", info, info.count, 0, 0) == 0 else { throw CocoaError(.fileWriteUnknown) }
    }
}

extension Data {
    mutating func append(big v: UInt32) { Swift.withUnsafeBytes(of: v.bigEndian) { append(contentsOf: $0) } }
}

/// An alias as Finder kept them before bookmarks. macOS still makes one, but no longer tells Swift how to ask.
enum Alias {
    static func of(_ file: URL) -> Data? {
        typealias MakeRef = @convention(c) (UnsafePointer<CChar>, UnsafeMutableRawPointer, UnsafeMutablePointer<UInt8>?) -> Int32
        typealias MakeAlias = @convention(c) (UnsafeRawPointer?, UnsafeRawPointer, UnsafeMutablePointer<UnsafeMutablePointer<UnsafeMutableRawPointer?>?>) -> Int16
        typealias Size = @convention(c) (UnsafeMutablePointer<UnsafeMutableRawPointer?>) -> Int
        guard let lib = dlopen("/System/Library/Frameworks/CoreServices.framework/CoreServices", RTLD_NOW),
              let a = dlsym(lib, "FSPathMakeRef"), let b = dlsym(lib, "FSNewAlias"), let c = dlsym(lib, "GetAliasSize") else { return nil }
        var ref = [UInt8](repeating: 0, count: 80)
        guard unsafeBitCast(a, to: MakeRef.self)(file.path, &ref, nil) == 0 else { return nil }
        var alias: UnsafeMutablePointer<UnsafeMutableRawPointer?>?
        guard unsafeBitCast(b, to: MakeAlias.self)(nil, ref, &alias) == 0, let alias, let bytes = alias.pointee else { return nil }
        return Data(bytes: bytes, count: unsafeBitCast(c, to: Size.self)(alias))
    }
}

/// Writes a .DS_Store: what Finder remembers of a folder, by file name and a code of four letters. One page holds all of it here.
enum Store {
    enum Value { case blob(Data), type(String), long(UInt32) }

    static func write(_ rows: [(name: String, code: String, value: Value)], to file: URL) throws {
        // In the order Finder looks them up: by name, whatever the case, then by code.
        let sorted = rows.sorted { a, b in let (x, y) = (a.name.lowercased(), b.name.lowercased()); return x == y ? a.code < b.code : x < y }
        var page = Data()
        page.append(big: 0); page.append(big: UInt32(sorted.count))
        for r in sorted {
            page.append(big: UInt32(r.name.utf16.count))
            for u in r.name.utf16 { page.append(contentsOf: [UInt8(u >> 8), UInt8(u & 255)]) }
            page.append(Data(r.code.utf8))
            switch r.value {
            case .blob(let d): page.append(Data("blob".utf8)); page.append(big: UInt32(d.count)); page.append(d)
            case .type(let t): page.append(Data("type".utf8)); page.append(Data(t.utf8))
            case .long(let v): page.append(Data("long".utf8)); page.append(big: v)
            }
        }
        // Three blocks, each at a multiple of its own size, a power of two: the list of blocks, the tree's head, and the page.
        var order: UInt32 = 12
        while 1 << order < page.count { order += 1 }
        let list = (at: UInt32(0x800), order: UInt32(11)), head = (at: UInt32(0x20), order: UInt32(5)), leaf = (at: UInt32(1) << max(order, 12), order: order)
        var tree = Data()
        for v in [2, 0, UInt32(sorted.count), 1, 0x1000] as [UInt32] { tree.append(big: v) }
        var blocks = Data()
        blocks.append(big: 3); blocks.append(big: 0)
        for v in [list.at | list.order, head.at | head.order, leaf.at | leaf.order] { blocks.append(big: v) }
        blocks.append(Data(count: (256 - 3) * 4))
        blocks.append(big: 1); blocks.append(4); blocks.append(Data("DSDB".utf8)); blocks.append(big: 1)
        // The free places, by size: nothing but what halving the whole leaves over.
        var free: [[UInt32]] = Array(repeating: [], count: 32)
        for n in 6..<11 { free[n].append(1 << UInt32(n)) }
        for n in 12..<max(Int(order), 12) { free[n].append(1 << UInt32(n)) }
        for n in (max(Int(order), 12) + 1)..<31 { free[n].append(1 << UInt32(n)) }
        for l in free { blocks.append(big: UInt32(l.count)); l.forEach { blocks.append(big: $0) } }

        // Addresses count from the fourth byte on.
        var out = Data(count: 4 + Int(leaf.at) + (1 << Int(leaf.order)))
        func put(_ d: Data, _ at: Int) { out.replaceSubrange(at..<at + d.count, with: d) }
        var start = Data()
        start.append(big: 1); start.append(Data("Bud1".utf8))
        for v in [list.at, UInt32(1) << list.order, list.at] { start.append(big: v) }
        start.append(contentsOf: [0, 0, 0x10, 0x0C, 0, 0, 0, 0x87, 0, 0, 0x20, 0x0B, 0, 0, 0, 0])
        put(start, 0); put(tree, 4 + Int(head.at)); put(blocks, 4 + Int(list.at)); put(page, 4 + Int(leaf.at))
        try out.write(to: file)
    }
}
