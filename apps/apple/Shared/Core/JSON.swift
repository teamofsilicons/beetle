import Foundation

/// Beetle's answers and events, read loosely: a field that is missing or of another type is just
/// not there, so a newer Beetle that adds or drops one never breaks this app.
enum JSON: Hashable, Sendable {
    case null
    case bool(Bool)
    case number(Double)
    case string(String)
    case array([JSON])
    case object([String: JSON])

    // ---------- reading ----------

    subscript(key: String) -> JSON {
        if case .object(let o) = self { return o[key] ?? .null }
        return .null
    }

    subscript(index: Int) -> JSON {
        if case .array(let a) = self, a.indices.contains(index) { return a[index] }
        return .null
    }

    var isNull: Bool { if case .null = self { return true } else { return false } }

    /// Any primitive as text (as kotlinx's `contentOrNull` reads it); nil for null, lists and objects.
    var string: String? {
        switch self {
        case .string(let s): return s
        case .number(let n): return n == n.rounded() && abs(n) < 1e15 ? String(Int64(n)) : String(n)
        case .bool(let b): return b ? "true" : "false"
        default: return nil
        }
    }

    var double: Double? {
        switch self {
        case .number(let n): return n
        case .string(let s): return Double(s)
        default: return nil
        }
    }

    var int: Int? { double.flatMap { $0.isFinite ? Int($0) : nil } }

    var bool: Bool {
        switch self {
        case .bool(let b): return b
        case .string(let s): return s == "true"
        default: return false
        }
    }

    var boolOrNil: Bool? { if case .bool(let b) = self { return b } else { return nil } }
    var array: [JSON] { if case .array(let a) = self { return a } else { return [] } }
    var arrayOrNil: [JSON]? { if case .array(let a) = self { return a } else { return nil } }
    var object: [String: JSON]? { if case .object(let o) = self { return o } else { return nil } }
    var isObject: Bool { object != nil }

    func s(_ key: String) -> String { self[key].string ?? "" }
    func so(_ key: String) -> String? { self[key].string }
    func i(_ key: String) -> Int { self[key].int ?? 0 }
    func io(_ key: String) -> Int? { self[key].int }
    func d(_ key: String) -> Double? { self[key].double }
    func b(_ key: String) -> Bool { self[key].bool }
    func list<T>(_ key: String, _ make: (JSON) -> T) -> [T] { self[key].array.map(make) }
    func opt<T>(_ key: String, _ make: (JSON) -> T) -> T? { self[key].isObject ? make(self[key]) : nil }
    func strings(_ key: String) -> [String] { self[key].array.compactMap { $0.string } }
    var type: String { s("type") }

    // ---------- making ----------

    /// An object from pairs, leaving out the ones that are nil.
    static func of(_ pairs: KeyValuePairs<String, Any?>) -> JSON {
        var o: [String: JSON] = [:]
        for (k, v) in pairs { if let v { o[k] = JSON(any: v) } }
        return .object(o)
    }

    init(any v: Any?) {
        switch v {
        case nil: self = .null
        case let j as JSON: self = j
        case let s as String: self = .string(s)
        case let n as NSNumber:
            if CFGetTypeID(n) == CFBooleanGetTypeID() { self = .bool(n.boolValue) } else { self = .number(n.doubleValue) }
        case let a as [Any?]: self = .array(a.map { JSON(any: $0) })
        case let d as [String: Any?]: self = .object(d.mapValues { JSON(any: $0) })
        case is NSNull: self = .null
        default: self = .string(String(describing: v!))
        }
    }

    static func parse(_ data: Data) -> JSON? {
        guard !data.isEmpty, let v = try? JSONSerialization.jsonObject(with: data, options: [.fragmentsAllowed]) else { return nil }
        return JSON(any: v)
    }

    static func parse(_ text: String) -> JSON? { parse(Data(text.utf8)) }

    var any: Any {
        switch self {
        case .null: return NSNull()
        case .bool(let b): return b
        case .number(let n): return n == n.rounded() && abs(n) < 1e15 ? NSNumber(value: Int64(n)) : NSNumber(value: n)
        case .string(let s): return s
        case .array(let a): return a.map { $0.any }
        case .object(let o): return o.mapValues { $0.any }
        }
    }

    var data: Data { (try? JSONSerialization.data(withJSONObject: any, options: [.fragmentsAllowed])) ?? Data("null".utf8) }
    var text: String { String(decoding: data, as: UTF8.self) }

    /// This object with `more` laid over it.
    func merging(_ more: JSON) -> JSON {
        guard case .object(var o) = self, case .object(let m) = more else { return more }
        for (k, v) in m { o[k] = v }
        return .object(o)
    }
}

// Not by `nil`: `x.isEmpty ? nil : JSON.array(x)` in `of` would then be an explicit null, which Beetle refuses, and not left out.
extension JSON: ExpressibleByStringLiteral, ExpressibleByIntegerLiteral, ExpressibleByFloatLiteral, ExpressibleByBooleanLiteral, ExpressibleByArrayLiteral, ExpressibleByDictionaryLiteral {
    init(stringLiteral v: String) { self = .string(v) }
    init(integerLiteral v: Int) { self = .number(Double(v)) }
    init(floatLiteral v: Double) { self = .number(v) }
    init(booleanLiteral v: Bool) { self = .bool(v) }
    init(arrayLiteral v: JSON...) { self = .array(v) }
    init(dictionaryLiteral v: (String, JSON)...) { self = .object(Dictionary(v, uniquingKeysWith: { _, b in b })) }
}

extension JSON: Codable {
    init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if c.decodeNil() { self = .null }
        else if let b = try? c.decode(Bool.self) { self = .bool(b) }
        else if let n = try? c.decode(Double.self) { self = .number(n) }
        else if let s = try? c.decode(String.self) { self = .string(s) }
        else if let a = try? c.decode([JSON].self) { self = .array(a) }
        else { self = .object(try c.decode([String: JSON].self)) }
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        switch self {
        case .null: try c.encodeNil()
        case .bool(let b): try c.encode(b)
        case .number(let n): try c.encode(n)
        case .string(let s): try c.encode(s)
        case .array(let a): try c.encode(a)
        case .object(let o): try c.encode(o)
        }
    }
}
