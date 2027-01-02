namespace Beetle.Core.Org;

/// <summary>A right to the shared Home that can be given to teams and to single people.</summary>
public sealed record HomeRight(string Id, string Title, string About, string Icon)
{
    public static readonly IReadOnlyList<HomeRight> All =
    [
        new("home", "See the Home", "Its model accounts by name, its silicons and its models. Not how much is used.", "eye"),
        new("usage", "See usage", "Limits, and how much is used.", "gauge"),
        new("configure", "Change the Home", "Connect and remove model accounts, and choose models. Includes the two above.", "sliders-horizontal"),
        new("make", "Make silicons", "And look after the ones they made.", "sparkle"),
    ];
    public const string AlwaysCan = "Owners and admins always can. Give a right to teams or to single people.";
    /// <summary>Silicon Organizations lets only admins make silicons, so the one who gives the right stands for them there.</summary>
    public const string InYourName = "At Silicon Organizations it’ll say that you made them. Beetle notes who asked.";
    /// <summary>"Who can see the Home?"</summary>
    public string Asks => $"Who can {char.ToLowerInvariant(Title[0])}{Title[1..]}?";
}

/// <summary>What the owners and admins decide for an organization in Beetle: whom new silicons are for, and who has a right to its Home. Saved as it is chosen, with a way back.</summary>
public sealed class OrgSettings : IDisposable
{
    private readonly Hub _hub;
    private readonly List<J> _saving = [];
    private Task _last = Task.CompletedTask;
    public OrgRead Read { get; }
    public event Action<string, Func<Task>?>? Said;
    public event Action? Changed;

    /// <param name="hub">The account.</param>
    /// <param name="more">What else the page needs.</param>
    public OrgSettings(Hub hub, params Need?[] more)
    {
        _hub = hub;
        var may = hub.Repo.Me?.Can.Settings == true;
        Read = new(hub, [new("org", "/api/org"), may ? new("teams", "/api/org/teams") : null, may ? new("members", "/api/org/members") : null, .. more]);
        Read.Changed += Tell;
    }
    private void Tell() => Changed?.Invoke();

    private J Now
    {
        get
        {
            var s = Read["org"]["settings"];
            foreach (var b in _saving) s = s.Merge(b.Has("rights") ? b.With("rights", s["rights"].Merge(b["rights"])) : b);
            return s;
        }
    }
    public List<Team> Teams => Team.All(Read["teams"]);
    public List<Member> Members => Member.All(Read["members"]);
    /// <summary>Whom new silicons are for. Null: that isn't said to them.</summary>
    public string? Use => Now.Said("use");
    public Chosen Of(HomeRight r) => new(Now["rights"][r.Id]);

    public Task NewAreFor(string use) => Put(J.Obj(("use", use)), null);
    public Task Give(HomeRight r, Chosen to) { var was = Of(r); return Put(Body(r, to), () => Put(Body(r, was), null)); }
    private static J Body(HomeRight r, Chosen to) => J.Obj(("rights", J.Obj((r.Id, to.Json))));

    private Task Put(J body, Func<Task>? back)
    {
        _saving.Add(body);
        Tell();
        return _last = After(_last);
        async Task After(Task before)
        {
            await before;
            J got;
            try { got = await _hub.Api.Patch("/api/org/settings", body); }
            catch (ApiError e) { _saving.Remove(body); Tell(); Said?.Invoke(e.Saying, null); return; }
            _saving.Remove(body);
            Read.Set("org", Read["org"].With("settings", got["settings"]));
            Said?.Invoke("Saved.", back);
        }
    }

    public void Dispose() { Read.Changed -= Tell; Read.Dispose(); }
}
