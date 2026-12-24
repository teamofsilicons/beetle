namespace Beetle.Core.Computer;

/// <summary>
/// The rules silicons set (server/phone.js), looked at on this PC. A rule fires when what it waits for
/// starts to be so, not again and again while it stays so.
/// </summary>
public sealed class Rules
{
    private readonly Dictionary<string, bool> _was = [];
    private readonly Dictionary<string, long> _fired = [];

    /// <summary>What a rule waits for that this PC can not tell, in words; null when it can tell all of it.</summary>
    public static string? CannotTell(J when)
    {
        foreach (var k in new[] { "all", "any" }) if (when[k].IsArray) return when[k].Items.Select(CannotTell).FirstOrDefault(x => x is not null);
        if (when["not"].IsObject) return CannotTell(when["not"]);
        return when.S("kind") switch { "time" or "between" or "wifi" or "app" or "battery" or "charging" or "signal" => null, "place" or "near" => "where they are", "bluetooth" => "Bluetooth devices", var k => k };
    }

    private static readonly string[] Days = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
    private static int? Minute(string t) { var p = t.Split(':'); return p.Length == 2 && int.TryParse(p[0], out var h) && int.TryParse(p[1], out var m) && (h is >= 0 and < 24 && m is >= 0 and < 60 || h == 24 && m == 0) ? h * 60 + m : null; }

    /// <summary>Whether it is so now; null when this PC can not tell.</summary>
    public static bool? Is(J when, J signals, DateTimeOffset now)
    {
        if (when["all"].IsArray) { var all = when["all"].Items.Select(x => Is(x, signals, now)).ToList(); return all.Contains(false) ? false : all.Contains(null) || all.Count == 0 ? null : true; }
        if (when["any"].IsArray) { var any = when["any"].Items.Select(x => Is(x, signals, now)).ToList(); return any.Contains(true) ? true : any.Contains(null) || any.Count == 0 ? null : false; }
        if (when["not"].IsObject) return Is(when["not"], signals, now) is { } b ? !b : null;
        var local = now;
        if (when.Said("tz") is { } tz) try { local = TimeZoneInfo.ConvertTime(now, TimeZoneInfo.FindSystemTimeZoneById(tz)); } catch (Exception e) when (e is TimeZoneNotFoundException or InvalidTimeZoneException) { }
        var days = when.Strings("days");
        bool Day(DateTimeOffset t) => days.Count == 0 || days.Contains(Days[(int)t.DayOfWeek]);
        switch (when.S("kind"))
        {
            case "time" when when.Said("at") is { } at: return When.Parse(at) is { } t ? now >= t && now < t.AddMinutes(1) : null;
            case "time": return Minute(when.S("time")) is { } want ? Day(local) && local.Hour * 60 + local.Minute == want : null;
            case "between":
            {
                if (Minute(when.S("from")) is not { } from || Minute(when.S("to")) is not { } to) return null;
                var m = local.Hour * 60 + local.Minute;
                // One that goes past midnight belongs to the day it started on.
                return from <= to ? m >= from && m < to && Day(local) : m >= from && Day(local) || m < to && Day(local.AddDays(-1));
            }
            case "wifi":
                if (!signals.Has("wifi")) return null;
                var on = string.Equals(signals.S("wifi"), when.S("network"), StringComparison.OrdinalIgnoreCase);
                return when.S("event") == "disconnect" ? !on : on;
            case "app":
                if (!signals["apps"].IsArray) return null;
                return signals.Strings("apps").Any(a => a.Equals(when.S("name"), StringComparison.OrdinalIgnoreCase)) == (when["installed"].Flag ?? true);
            // Told as a part of one ("0.18"); a rule says percent ("20"), or a part of one as well.
            case "battery": return signals.D("battery") is { } b ? Between(Percent(b), when, Percent) : null;
            case "charging": return signals["charging"].Flag is { } c ? c == (when["on"].Flag ?? true) : null;
            case "signal":
            {
                var s = signals[when.S("name")];
                if (s.IsNull || s.IsArray) return null;
                if (when.Has("is")) return s.Text is { } x && x.Equals(when.S("is"), StringComparison.OrdinalIgnoreCase);
                return s.Number is { } n ? Between(n, when) : null;
            }
            default: return null;
        }
    }

    private static bool? Between(double v, J when, Func<double, double>? by = null)
    {
        by ??= x => x;
        return when.D("above") is null && when.D("below") is null ? null : (when.D("above") is not { } hi || v > by(hi)) && (when.D("below") is not { } lo || v < by(lo));
    }
    private static double Percent(double v) => v <= 1 ? v * 100 : v;

    /// <summary>The events to send for the rules that just came true.</summary>
    public List<(J Rule, J Event)> Look(IEnumerable<J> rules, J signals, DateTimeOffset now)
    {
        var fired = new List<(J, J)>();
        var here = new HashSet<string>();
        foreach (var r in rules)
        {
            var id = r.S("id");
            here.Add(id);
            if (r.B("paused")) { _was.Remove(id); continue; }
            var w = r["when"];
            if (Is(w, signals, now) is not { } so) continue;
            var time = w.S("kind") == "time";
            var minute = now.ToUnixTimeSeconds() / 60;
            var first = !_was.TryGetValue(id, out var was);
            _was[id] = so;
            // The first look only learns how it is, but a time that is now is now.
            if (!so || (first ? !time : was)) continue;
            if (_fired.TryGetValue(id, out var last) && minute - last < Math.Max(1, w.Io("again") ?? 1)) continue;
            _fired[id] = minute;
            // The same name for the same minute on every device: they hear of a time once.
            var e = J.Obj(("id", time ? $"ru-{id}-{minute}" : $"ru-{id}-{Guid.NewGuid():N}"), ("kind", "rule"), ("rule", id), ("at", When.Iso(now)));
            if (w.S("kind") == "wifi") e = e.With("network", w.S("network")).With("event", w.S("event") == "disconnect" ? "disconnect" : "connect");
            // One of the newer conditions, or several put together: it began to hold.
            else if (!time) e = e.With("event", "began");
            fired.Add((r, e));
        }
        foreach (var gone in _was.Keys.Where(k => !here.Contains(k)).ToList()) { _was.Remove(gone); _fired.Remove(gone); }
        return fired;
    }

    /// <summary>A rule's condition in plain words, for its row on the page.</summary>
    public static string InWords(J w)
    {
        if (w["all"].IsArray) return string.Join(", and ", w["all"].Items.Select(InWords));
        if (w["any"].IsArray) return string.Join(", or ", w["any"].Items.Select(InWords));
        if (w["not"].IsObject) return $"not {InWords(w["not"])}";
        var days = w.Strings("days") is { Count: > 0 and < 7 } d ? d.SequenceEqual(["mon", "tue", "wed", "thu", "fri"]) ? " on weekdays" : $" on {Words.Listed(d.Select(x => char.ToUpperInvariant(x[0]) + x[1..]).ToList())}" : "";
        return w.S("kind") switch
        {
            "time" when w.Said("at") is { } at => When.Exact(at) ?? "at a time", "time" => $"at {w.S("time")}{(days.Length > 0 ? days : " every day")}", "between" => $"between {w.S("from")} and {w.S("to")}{days}",
            "wifi" => $"{(w.S("event") == "disconnect" ? "leaving" : "joining")} the Wi-Fi network “{w.S("network")}”", "app" => $"{w.S("name")} {(w["installed"].Flag == false ? "is not" : "is")} installed",
            "battery" => w.D("below") is { } b ? $"battery below {Percent(b):0}%" : $"battery above {Percent(w.D("above") ?? 0):0}%", "charging" => w["on"].Flag == false ? "not charging" : "charging",
            "signal" => $"{w.S("name").Replace('_', ' ')} {(w.Has("is") ? "is " + w.S("is") : w.Has("above") ? "above " + w.S("above") : "below " + w.S("below"))}",
            "place" => $"{(w.S("event") == "exit" ? "leaving" : "reaching")} {w.S("place")}", "near" => $"near {w.S("what")}{(w["beside"].Said("what") is { } x ? $" beside {x}" : "")}", "bluetooth" => $"{(w.S("event") == "disconnect" ? "disconnecting from" : "connecting to")} {w.S("device")}",
            var k => k,
        };
    }
}
