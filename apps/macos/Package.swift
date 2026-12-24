// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "BeetleMac",
    platforms: [.macOS(.v14)],
    products: [.executable(name: "Beetle", targets: ["Beetle"])],
    targets: [.executableTarget(name: "Beetle", path: "Sources/Beetle")]
)
