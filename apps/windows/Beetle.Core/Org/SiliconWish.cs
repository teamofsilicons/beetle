namespace Beetle.Core.Org;

/// <summary>Asking for a silicon, for who can't make one: a name and what it should do. Its owners and admins see it among their requests (SiliconAsks.cs).</summary>
public sealed class SiliconWish(Hub hub)
{
    public const int MostName = 60, MostAbout = 400;
    public string Name { get; set; } = "";
    public string About { get; set; } = "";
    public string Seed { get; private set; } = Creature.NewSeed();
    public ApiError? Problem { get; private set; }
    public bool Ready => Name.Trim().Length >= 2 && !About.IsBlank();
    public void Shuffle() => Seed = Creature.NewSeed();

    /// <summary>True when they were asked. What was typed stays until then.</summary>
    public async Task<bool> Send()
    {
        if (!Ready) return false;
        Problem = null;
        try { await hub.Api.Post("/api/org/silicon-requests", J.Obj(("name", Name.Trim()), ("about", About.Trim()), ("pfpSeed", Seed))); }
        catch (ApiError e) { Problem = e; return false; }
        hub.Org.Wished();
        _ = hub.Asks.Load();
        return true;
    }

    public static string Lead(string org) => $"{org}’s owners and admins make it, or say why not.";
    public static string Asked(string org) => $"We’ve asked {org}’s owners and admins. You’ll hear here, and when it’s made it’s in your list.";
}
