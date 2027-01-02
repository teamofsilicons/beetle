namespace Beetle.Core;

/// <summary>Where they were when Beetle put a newer one in its own place. Any other start opens the list and no chat.</summary>
public static class Stay
{
    /// <summary>Longer than an update takes, and short enough that it is still the same sitting.</summary>
    public static readonly TimeSpan For = TimeSpan.FromMinutes(5);

    public static J At(string chat, DateTimeOffset now) => J.Obj(("chat", chat), ("at", now.ToUnixTimeMilliseconds()));

    public static string? Where(J kept, DateTimeOffset now) =>
        kept.Said("chat") is { } chat && kept.D("at") is { } at && now.ToUnixTimeMilliseconds() - at is >= 0 and var ms && ms < For.TotalMilliseconds ? chat : null;
}
