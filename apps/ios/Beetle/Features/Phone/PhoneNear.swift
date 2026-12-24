import Foundation
import CoreLocation
import MapKit

// Rules on a kind of place ("near a flower shop"): no place is saved for them. The phone finds the
// ones around it on a map as it moves (Apple's first, Beetle's when Apple's has none), watches the
// nearest, and the rule fires as the phone comes within the rule's distance of any of them.

/// A place a rule on a kind of place waits for, and how far it was when it was found.
struct NearPlace: Hashable, Sendable {
    var name = ""
    var lat = 0.0
    var lng = 0.0
    var meters: Double?

    init(name: String, lat: Double, lng: Double, meters: Double? = nil) { self.name = name; self.lat = lat; self.lng = lng; self.meters = meters }
    init(_ j: JSON) { name = j.s("name"); lat = j.d("lat") ?? 0; lng = j.d("lng") ?? 0; meters = j.d("meters") }

    var json: JSON { .of(["name": name, "lat": lat, "lng": lng, "meters": meters.map { Int($0.rounded()) }]) }
    var spot: CLLocation { CLLocation(latitude: lat, longitude: lng) }
}

/// A place iOS is asked to watch for a rule: the region's id, whose rule it is, and how near counts.
struct NearFence: Hashable, Sendable {
    var id: String
    var rule: String
    var place: NearPlace
    var radius: Double
}

/// What the phone keeps of these rules: where it last looked the places up and what it `wanted`
/// then, what was `found` for each rule, the places it is `inside` of now (a rule fires on coming
/// near, not again while staying), and when each rule last `fired`.
struct NearKept: Equatable, Sendable {
    var lat = 0.0
    var lng = 0.0
    /// When it looked, in seconds; `ok` is whether every rule's places could be looked up then.
    var at = 0.0
    var ok = true
    var wanted = ""
    var found: [String: [NearPlace]] = [:]
    var inside: Set<String> = []
    var fired: [String: Double] = [:]

    init() {}

    init(_ j: JSON) {
        lat = j.d("lat") ?? 0; lng = j.d("lng") ?? 0; at = j.d("at") ?? 0; ok = j["ok"].boolOrNil ?? true; wanted = j.s("wanted")
        for (k, v) in j["found"].object ?? [:] { found[k] = v.array.map(NearPlace.init) }
        inside = Set(j.strings("inside"))
        for (k, v) in j["fired"].object ?? [:] { if let t = v.double { fired[k] = t } }
    }

    var json: JSON {
        .of([
            "lat": lat, "lng": lng, "at": at, "ok": ok, "wanted": wanted,
            "found": JSON.object(found.mapValues { .array($0.map(\.json)) }),
            "inside": JSON.array(inside.sorted().map { .string($0) }),
            "fired": JSON.object(fired.mapValues { .number($0) }),
        ])
    }
}

/// The part that can be tried without a phone.
enum Near {
    /// The places are looked up again once the phone is this far from where it last looked.
    static let moved = 500.0
    /// ... and after this long without moving: shops open and close.
    static let stale: TimeInterval = 24 * 3600
    /// A look that failed is tried again after this long.
    static let retry: TimeInterval = 15 * 60
    /// How far around the phone places are looked for, and how many a rule keeps.
    static let around = 2_000.0
    static let most = 12
    static let prefix = "beetle-near:"
    /// iOS watches this many regions for an app, at most.
    static let regions = 20

    /// How many of the twenty go to what: the places rules wait on first, then the places found for
    /// rules on a kind of place, then the carbon's other places with what is left.
    static func share(ruled: Int, near: Int, others: Int, most: Int = regions) -> (ruled: Int, near: Int, others: Int) {
        let r = min(max(ruled, 0), most)
        let n = min(max(near, 0), most - r)
        return (r, n, min(max(others, 0), most - r - n))
    }

    static func rules(_ rules: [Rule]) -> [Rule] { rules.filter { !$0.paused && $0.when.kind == "near" && !($0.when.what ?? "").isBlank } }

    /// What the rules look for, as words: when they change, the places are looked up again.
    static func wanted(_ all: [Rule]) -> String {
        rules(all).map { "\($0.id):\($0.when.what ?? ""):\(Int(within($0))):\($0.when.tags.joined(separator: ","))" }.sorted().joined(separator: "|")
    }

    static func within(_ r: Rule) -> Double { min(max(r.when.within ?? 400, 50), 3_000) }
    static func again(_ r: Rule) -> Double { min(max(r.when.again ?? 180, 1), 10_080) }

    /// A place as the phone remembers being near it, for one rule.
    static func key(_ rule: String, _ p: NearPlace) -> String { "\(rule) \(p.name)@\(String(format: "%.4f,%.4f", p.lat, p.lng))" }

    /// The places to watch: around each one found for each rule, the nearest first, `most` at most.
    static func fences(_ all: [Rule], _ found: [String: [NearPlace]], most: Int) -> [NearFence] {
        let list = rules(all).flatMap { r in
            (found[r.id] ?? []).enumerated().map { i, p in NearFence(id: "\(prefix)\(r.id):\(i)", rule: r.id, place: p, radius: within(r)) }
        }
        return Array(list.sorted { ($0.place.meters ?? .greatestFiniteMagnitude) < ($1.place.meters ?? .greatestFiniteMagnitude) }.prefix(max(0, most)))
    }

    /// A region's id back into its rule and which of its places; nil for any other region.
    static func parse(_ id: String) -> (rule: String, index: Int)? {
        guard id.hasPrefix(prefix) else { return nil }
        let rest = id.dropFirst(prefix.count)
        guard let cut = rest.lastIndex(of: ":"), let i = Int(rest[rest.index(after: cut)...]) else { return nil }
        return (String(rest[..<cut]), i)
    }

    /// Whether what was found is still what is around: looked up for the same rules, not long ago, and not far from here.
    static func fresh(_ k: NearKept?, wanted: String, here: CLLocation?, now: Date = Date()) -> Bool {
        guard let k, k.wanted == wanted else { return false }
        let age = now.timeIntervalSince1970 - k.at
        guard age >= 0, age < (k.ok ? stale : retry) else { return false }
        guard let here else { return true }
        return here.distance(from: CLLocation(latitude: k.lat, longitude: k.lng)) < moved
    }

    /// Whether a rule may fire now: not until its `again` minutes have passed since it last did.
    static func mayFire(_ r: Rule, last: Double?, now: Date = Date()) -> Bool {
        guard !r.paused else { return false }
        guard let last else { return true }
        return now.timeIntervalSince1970 - last >= again(r) * 60
    }

    /// The phone is near a place (within the rule's distance), has left it (a good way past it), or neither is sure.
    static func isNear(_ meters: Double, within: Double) -> Bool? {
        if meters <= within { return true }
        if meters > within * 1.25 + 100 { return false }
        return nil
    }

    // ---------- Apple's map ----------

    /// The kinds Apple's map knows that say the same as OpenStreetMap's tags; a rule without tags is
    /// looked up by its words alone.
    private static let kinds: [String: MKPointOfInterestCategory] = [
        "amenity=pharmacy": .pharmacy, "amenity=atm": .atm, "amenity=bank": .bank, "amenity=cafe": .cafe,
        "amenity=restaurant": .restaurant, "shop=bakery": .bakery, "amenity=fuel": .gasStation,
        "amenity=charging_station": .evCharger, "amenity=hospital": .hospital, "leisure=fitness_centre": .fitnessCenter,
        "leisure=park": .park, "amenity=post_office": .postOffice, "amenity=parking": .parking, "tourism=hotel": .hotel,
        "shop=supermarket": .foodMarket, "shop=convenience": .foodMarket, "shop=laundry": .laundry, "amenity=library": .library,
    ]

    /// The kinds to keep Apple's answer to, when every one of the rule's tags maps to one.
    static func categories(_ tags: [String]) -> [MKPointOfInterestCategory] {
        let got = tags.compactMap { kinds[$0.lowercased()] }
        guard !tags.isEmpty, got.count == tags.count else { return [] }
        return got.reduce(into: []) { if !$0.contains($1) { $0.append($1) } }
    }

    /// What Apple's map finds for a rule around `here`: the nearest first. Empty when it finds
    /// nothing, cannot be reached, or does not know the words.
    @MainActor static func search(_ when: RuleWhen, around here: CLLocation) async -> [NearPlace] {
        guard let what = when.what, !what.isBlank else { return [] }
        let reach = max(around, within(when) + 200)
        let request = MKLocalSearch.Request()
        request.naturalLanguageQuery = what
        request.region = MKCoordinateRegion(center: here.coordinate, latitudinalMeters: reach * 2, longitudinalMeters: reach * 2)
        request.resultTypes = .pointOfInterest
        let only = categories(when.tags)
        if !only.isEmpty { request.pointOfInterestFilter = MKPointOfInterestFilter(including: only) }
        guard let answer = try? await MKLocalSearch(request: request).start() else { return [] }
        return pick(answer.mapItems.compactMap { item in
            guard let name = item.name, !name.isBlank else { return nil }
            let c = item.placemark.coordinate
            return NearPlace(name: name, lat: c.latitude, lng: c.longitude)
        }, around: here, reach: reach)
    }

    private static func within(_ w: RuleWhen) -> Double { min(max(w.within ?? 400, 50), 3_000) }

    /// The places within reach of `here`, each with how far it is, the nearest first, `most` at most.
    static func pick(_ places: [NearPlace], around here: CLLocation, reach: Double) -> [NearPlace] {
        var seen = Set<String>()
        let near: [NearPlace] = places.compactMap { p in
            var p = p
            let m = here.distance(from: p.spot)
            guard m <= reach, seen.insert(String(format: "%@@%.4f,%.4f", p.name, p.lat, p.lng)).inserted else { return nil }
            p.meters = m.rounded()
            return p
        }
        return Array(near.sorted { ($0.meters ?? 0) < ($1.meters ?? 0) }.prefix(most))
    }
}
