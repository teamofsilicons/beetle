import Foundation

/// Turns words into numbers that are close to each other when the words mean much the same. It runs on this device.
protocol Embedder: Sendable {
    /// Its name and version: what was made by another one can't be compared with what it makes.
    var id: String { get }
    /// How many numbers it makes of a text. They have length 1.
    var size: Int { get }
    /// What can be found. At most 32 at a time; each up to about 250 words (what is longer is cut off).
    func passages(_ texts: [String]) async throws -> [[Float]]
    /// What is looked for.
    func query(_ text: String) async throws -> [Float]
}
