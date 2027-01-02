namespace Beetle.Core;

/// <summary>
/// Turns of a silicon that only worked, with nothing said between them, are one line of the chat: "Worked 6 min · 24 steps".
/// The same rule in every app (the web's: web/tab/tab.js, `runs`).
/// </summary>
public sealed record WorkRun(IReadOnlyList<Entry> Turns)
{
    public static WorkRun Of(Entry e) => new([e]);
    public WorkRun And(Entry e) => new([.. Turns, e]);

    /// <summary>It worked and said nothing. A turn that failed or was stopped is not one of these: it is seen on its own.</summary>
    public static bool Only(Entry e) => e.Role == "silicon" && !e.Bubbly && e.Steps.Count > 0 && !e.Failed && !e.Stopped;

    /// <summary>Whether a turn goes on this line, right after the last one on it.</summary>
    public bool Takes(Entry e) => Only(e) && Only(Turns[^1]) && (e.From?.Id ?? "") == (Turns[^1].From?.Id ?? "");

    public bool Same(WorkRun o) => Turns.Count == o.Turns.Count && Turns.Zip(o.Turns).All(x => ReferenceEquals(x.First, x.Second) || x.First.Json.Equals(x.Second.Json));

    /// <summary>The time and the steps of all of them.</summary>
    public string Words
    {
        get
        {
            var n = Turns.Sum(e => e.Steps.Count);
            return $"Worked{(Time(Turns.Select(e => e.Ms ?? 0)) is { } t ? " " + t : "")} · {n} step{(n == 1 ? "" : "s")}";
        }
    }

    /// <summary>"16s", "6 min", "1 h 5 min"; null when none of them kept it.</summary>
    public static string? Time(IEnumerable<int> ms)
    {
        var all = ms.Sum(x => (long)x);
        if (all <= 0) return null;
        var s = (long)Math.Round(all / 1000.0, MidpointRounding.AwayFromZero);
        if (s < 60) return $"{Math.Max(1, s)}s";
        var m = (long)Math.Round(s / 60.0, MidpointRounding.AwayFromZero);
        return m < 60 ? $"{m} min" : $"{m / 60} h{(m % 60 == 0 ? "" : $" {m % 60} min")}";
    }
}
