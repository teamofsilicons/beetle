import AppKit
import UniformTypeIdentifiers

// Dresses Beetle's disk image. `make` beside this compiles and runs it:
//
//   disk picture OUT.tiff          the window's picture, for a plain screen and for a Retina one
//   disk icon OUT.iconset          the disk's icon in every size, for iconutil
//   disk lay /Volumes/Beetle       on the mounted, writable image: which picture, which icon where, how large a window
//
// It runs in the repository's top folder, where the font and the drawing of the beetle are.

func stop(_ why: String) -> Never { FileHandle.standardError.write(Data((why + "\n").utf8)); exit(1) }
func save(_ images: [(CGImage, Double)], _ to: URL, _ type: UTType) {
    guard let d = CGImageDestinationCreateWithURL(to as CFURL, type.identifier as CFString, images.count, nil) else { stop("Can't write \(to.path)") }
    for (image, scale) in images {
        CGImageDestinationAddImage(d, image, [kCGImagePropertyDPIWidth: 72 * scale, kCGImagePropertyDPIHeight: 72 * scale, kCGImagePropertyTIFFDictionary: [kCGImagePropertyTIFFCompression: 5, kCGImagePropertyTIFFXResolution: 72 * scale, kCGImagePropertyTIFFYResolution: 72 * scale]] as [CFString: Any] as CFDictionary)
    }
    guard CGImageDestinationFinalize(d) else { stop("Can't write \(to.path)") }
}

let args = CommandLine.arguments
guard args.count == 3 else { stop("disk picture OUT.tiff | icon OUT.iconset | lay VOLUME") }
let to = URL(fileURLWithPath: args[2])
switch args[1] {
case "picture":
    CTFontManagerRegisterFontsForURL(URL(fileURLWithPath: "apps/ios/Resources/Fonts/allo.ttf") as CFURL, .process, nil)
    guard let one = Scene.draw(1), let two = Scene.draw(2) else { stop("The picture could not be drawn.") }
    save([(one, 1), (two, 2)], to, .tiff)
case "icon":
    guard let drawing = NSImage(contentsOfFile: "apps/macos/Resources/Assets.xcassets/BeetleMark.imageset/beetle.png")?.cgImage(forProposedRect: nil, context: nil, hints: nil) else { stop("The drawing of the beetle is not here.") }
    try? FileManager.default.createDirectory(at: to, withIntermediateDirectories: true)
    for side in [16, 32, 128, 256, 512] {
        for scale in [1, 2] {
            guard let image = DiskIcon.draw(side * scale, drawing: drawing) else { stop("The icon could not be drawn.") }
            save([(image, 1)], to.appendingPathComponent("icon_\(side)x\(side)\(scale == 2 ? "@2x" : "").png"), .png)
        }
    }
case "lay": do { try Window.lay(on: to) } catch { stop("The window could not be laid out: \(error.localizedDescription)") }
default: stop("I don't know \(args[1]).")
}
