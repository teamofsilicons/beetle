using System.Globalization;

namespace Beetle.Core;

/// <summary>An account says nothing for a while. <paramref name="Until"/> null: until they turn it on again. <paramref name="Calls"/>: calls ring all the same.</summary>
public sealed record Mute(DateTimeOffset? Until, bool Calls)
{
    public bool Holds(DateTimeOffset now) => Until is not { } u || u > now;
    public J Json => J.Obj(("until", Until is { } u ? When.Iso(u) : J.Null), ("calls", Calls));
    public static Mute? Of(J j) => j.IsObject ? new(When.Parse(j.Said("until")), j["calls"].Flag != false) : null;
}

/// <summary>The hours in which messages of an account show without a sound. 1 is Monday; a night belongs to the day it begins on.</summary>
public sealed record QuietHours(IReadOnlyList<int> Days, string From, string To, string Zone, bool Calls)
{
    public static readonly IReadOnlyList<int> Every = [1, 2, 3, 4, 5, 6, 7];
    /// <summary>What they begin with: every night, by the clock of this PC.</summary>
    public static QuietHours Usual(string zone) => new(Every, "22:00", "07:00", zone, false);
    public static QuietHours? Of(J j) => j.IsObject ? new([.. j["days"].Items.Select(d => (int)(d.Number ?? 0)).Where(d => d is >= 1 and <= 7)], j.S("from"), j.S("to"), j.S("tz"), j.B("calls")) : null;
    public J Json => J.Obj(("days", J.Arr(Days.Select(d => (J)d))), ("from", From), ("to", To), ("tz", Zone), ("calls", Calls));
    public bool Night => string.CompareOrdinal(From, To) > 0;
    public bool Equals(QuietHours? o) => o is not null && Days.SequenceEqual(o.Days) && (From, To, Zone, Calls) == (o.From, o.To, o.Zone, o.Calls);
    public override int GetHashCode() => HashCode.Combine(From, To, Zone, Calls);

    /// <summary>With that day, or without it. Null: none would be left.</summary>
    public QuietHours? With(int day) => Days.Contains(day) ? Days.Count == 1 ? null : this with { Days = [.. Days.Where(d => d != day)] } : this with { Days = [.. Days.Append(day).Order()] };
}

/// <summary>
/// How loud one account is: mute and quiet hours (docs/organizations.md, "Notifications, for each account"). They belong to the
/// account and hold on all its devices; Beetle goes by them in what it says of each message and each ring. What this PC is set
/// to stays on top of them.
/// </summary>
public sealed class Loudness(Hub hub)
{
    public Mute? Mute { get; private set; }
    public QuietHours? Hours { get; private set; }
    /// <summary>Beetle has said how it is. Until then nothing is shown as if it were set.</summary>
    public bool Known { get; private set; }
    public event Action? Changed;

    private int _turn;

    public async Task Read()
    {
        var turn = ++_turn;
        try { var got = await hub.Api.Get("/api/notify"); if (turn == _turn) Took(got); } catch (ApiError) { }
    }

    /// <summary>As Beetle says it: asked, or changed here or on another device.</summary>
    internal void Took(J j)
    {
        (Mute, Hours, Known) = (Mute.Of(j["mute"]), QuietHours.Of(j["quiet"]), true);
        hub.Repo.Took(new Quiet(j));
        Changed?.Invoke();
    }
    internal void Forget() { _turn++; (Mute, Hours, Known) = (null, null, false); Changed?.Invoke(); }

    public Task Set(Mute? mute) => Put(mute, Hours, J.Obj(("mute", mute?.Json ?? J.Null)));
    public Task Set(QuietHours? hours) => Put(Mute, hours, J.Obj(("quiet", hours?.Json ?? J.Null)));

    /// <summary>Shown at once, and taken back if Beetle didn't keep it.</summary>
    private async Task Put(Mute? mute, QuietHours? hours, J body)
    {
        var (was, known, turn) = (J.Obj(("mute", Mute?.Json ?? J.Null), ("quiet", Hours?.Json ?? J.Null)), Known, ++_turn);
        Took(J.Obj(("mute", mute?.Json ?? J.Null), ("quiet", hours?.Json ?? J.Null)));
        try { var got = await hub.Api.Put("/api/notify", body); if (turn == _turn && got.Has("mute") && got.Has("quiet")) Took(got); }
        catch (ApiError) { if (turn == _turn) { Took(was); Known = known; } throw; }
    }

    // ---------- in words ----------

    private static readonly string[] Short = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"], Long = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
    public static (string Short, string Long) Day(int d) => (Short[d - 1], Long[d - 1]);
    public static string Clock(string at) => TimeOnly.TryParseExact(at, "HH:mm", CultureInfo.InvariantCulture, DateTimeStyles.None, out var t) ? t.ToString("t", CultureInfo.CurrentCulture) : at;
    public static string OnDays(IReadOnlyList<int> days) => days.Count == 7 ? "every day" : days.SequenceEqual([1, 2, 3, 4, 5]) ? "on weekdays" : days.SequenceEqual([6, 7]) ? "on weekends" : $"on {string.Join(", ", days.Select(d => Short[d - 1]))}";

    /// <summary>"Muted until tomorrow, 08:00", "Quiet from 22:00 to 07:00, every day", "Tells you everything".</summary>
    public string Says(DateTimeOffset now) => !Known ? "" : Mute is { } m && m.Holds(now) ? string.Join(' ', new[] { "Muted", AccountMenu.Until(m.Until, now) }.Where(w => w.Length > 0))
        : Hours is { } q ? $"Quiet from {Clock(q.From)} to {Clock(q.To)}, {OnDays(q.Days)}" : "Tells you everything";
}
