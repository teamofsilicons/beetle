namespace Beetle.Core.Org;

/// <summary>
/// What the pages about an account's organization are drawn from (docs/organizations.md, section 9). What its addresses answered
/// is kept while the app runs, so a page that was seen before is there at once. Only in memory: other people's names and
/// numbers aren't left behind on this PC. Each account has its own, and nothing of one is ever shown in another.
/// </summary>
public sealed class OrgData
{
    private readonly Hub _hub;
    private readonly Dictionary<string, J> _kept = [];
    private (string? Role, Can? Can) _may;

    /// <summary>Something changed: "members", "teams", "invites", "silicons", "settings", "owners", "profile", or "me" when it is about this person.</summary>
    public event Action<string>? News;
    /// <summary>A silicon somebody wants to ask for, until it is sent.</summary>
    public SiliconWish Wish { get; private set; }
    /// <summary>What is looked for on the page of its people, and how far back on that of its activity.</summary>
    public MembersLook Members { get; private set; } = new();
    public ActivityLook Activity { get; private set; } = new();

    public OrgData(Hub hub)
    {
        _hub = hub;
        Wish = new(hub);
        hub.Repo.Fed += Heard;
        hub.Repo.MeChanged += Rights;
        hub.Repo.SignedOut += Forget;
    }

    public J? Known(string path) => _kept.GetValueOrDefault(path);
    public J Keep(string path, J said) => Keep(path, said, ++_turn);
    // Which of two answers is the newer one: by when it was asked for, as they can come in another order.
    private int _turn;
    private readonly Dictionary<string, int> _of = [];
    private J Keep(string path, J said, int turn)
    {
        if (turn < _of.GetValueOrDefault(path)) return said;
        (_of[path], _kept[path]) = (turn, said);
        // Somebody who owns nothing has the page about owners only while they are asked to be one.
        if (path == "/api/org/owners") _hub.Repo.Offers(Offer.All(said).Any(o => o.Mine));
        return said;
    }
    /// <summary>Somebody's name, or a team's, from what was read already.</summary>
    public string? PersonCalled(string uuid) => (Known("/api/org/members") is { } all ? Member.All(all).FirstOrDefault(m => m.Uuid == uuid)?.Name : null) ?? (Known($"/api/org/members/{uuid.Enc()}") is { } one ? new Member(one).Name : null)
        ?? _kept.Where(k => k.Key.StartsWith("/api/org/activity", StringComparison.Ordinal)).SelectMany(k => k.Value["people"].Items).FirstOrDefault(p => p.S("uuid") == uuid)?.Said("name");
    public string? TeamCalled(string id) => Known("/api/org/teams") is { } all ? Team.All(all).FirstOrDefault(t => t.Id == id)?.Name : null;
    public async Task<J> Read(string path)
    {
        var (who, turn) = (_hub.Session.Current, ++_turn);
        var said = await _hub.Api.Get(path);
        return who?.Is(_hub.Session.Current) == true ? Keep(path, said, turn) : said;
    }

    private void Heard(J ev)
    {
        if (ev.Type == "org") News?.Invoke(ev.S("change"));
        // The line was away, and with it what would have been said of changes.
        else if (ev.Type == "hello") News?.Invoke("hello");
    }
    // What an owner saw isn't a member's to see: with other rights everything is read anew.
    private void Rights()
    {
        var may = (_hub.Repo.Me?.Org?.Role, _hub.Repo.Me?.Can);
        if (may == _may) return;
        var first = _may.Can is null;
        _may = may;
        if (first) return;
        _kept.Clear();
        News?.Invoke("me");
    }
    private void Forget() { _kept.Clear(); _may = default; (Wish, Members, Activity) = (new(_hub), new(), new()); }
    internal void Wished() => Wish = new(_hub);
}

/// <summary>One thing a page is drawn from.</summary>
/// <param name="Name">What the page calls it.</param>
/// <param name="Path">Where it is read.</param>
/// <param name="Or">What is taken for it when it isn't theirs to read. Null: then the page isn't theirs either.</param>
public sealed record Need(string Name, string Path, J? Or = null);

/// <summary>
/// A page about an organization while it is open: what it needs, read as it opens and again whenever something changed. What was
/// known stays on it meanwhile, and also when Beetle can't be reached; then it is asked again by itself.
/// </summary>
public sealed class OrgRead : IDisposable
{
    /// <summary><c>Reads</c>: nothing is known yet. <c>Missed</c>: nor could it be read. <c>Closed</c>: it isn't theirs to see. <c>Gone</c>: what it is about isn't there any more.</summary>
    public enum At { Reads, Here, Missed, Closed, Gone }

    /// <summary>Several changes at once are read once.</summary>
    internal static TimeSpan Soon = TimeSpan.FromMilliseconds(150);
    /// <summary>When it asks again by itself while there is no answer.</summary>
    internal static TimeSpan[] Waits = [TimeSpan.FromSeconds(5), TimeSpan.FromSeconds(15), TimeSpan.FromSeconds(60)];

    private readonly Hub _hub;
    private Need[] _needs;
    private CancellationTokenSource _wait = new();
    private int _asked, _misses;
    private bool _over;

    public ApiError? Problem { get; private set; }
    public event Action? Changed;

    public OrgRead(Hub hub, params Need?[] needs)
    {
        (_hub, _needs) = (hub, [.. needs.OfType<Need>()]);
        hub.Org.News += Heard;
    }

    /// <summary>The page shows something else now: another month, another person.</summary>
    public Task Of(params Need?[] needs) { _needs = [.. needs.OfType<Need>()]; Problem = null; Changed?.Invoke(); return Again(); }

    public J this[string name] => _needs.FirstOrDefault(n => n.Name == name) is { } n ? _hub.Org.Known(n.Path) ?? J.Null : J.Null;
    public bool Has(string name) => !this[name].IsNull;
    private bool All => _needs.All(n => _hub.Org.Known(n.Path) is not null);
    public At State => Problem is { Code: "no_right" or "organization_only" } ? At.Closed : Problem is { Status: 404 } ? At.Gone : All ? At.Here : Problem is null ? At.Reads : At.Missed;
    /// <summary>What is on the page is from before: this is why there is nothing newer.</summary>
    public ApiError? Old => State == At.Here ? Problem : null;
    /// <summary>Silicon Organizations doesn't answer: what is here is as it was last said, and nothing of it can be changed now.</summary>
    public bool Away => State == At.Here && ((_hub.Repo.Me?.Org?.State ?? "ok") == "old" || _needs.Any(n => this[n.Name].S("state") == "old"));

    /// <summary>What a change answered, or what it will be.</summary>
    public void Set(string name, J said) { if (_needs.FirstOrDefault(n => n.Name == name) is not { } n) return; _hub.Org.Keep(n.Path, said); Changed?.Invoke(); }

    private string Is => string.Join('\n', _needs.Select(n => _hub.Org.Known(n.Path)?.ToString()).Append(Problem?.Saying));

    public async Task Again()
    {
        var mine = ++_asked;
        _wait.Cancel();
        var was = Is;
        ApiError? wrong = null;
        await Task.WhenAll(_needs.Select(async n =>
        {
            try { await _hub.Org.Read(n.Path); }
            catch (ApiError e) when (e.Status == 403 && n.Or is not null) { _hub.Org.Keep(n.Path, n.Or); }
            catch (ApiError e) { if (wrong is null || wrong.Soft) wrong = e; }
        }));
        // Something else was asked for meanwhile: its answer is the one that counts.
        if (mine != _asked || _over) return;
        Problem = wrong;
        // Most of what is read again is as it was: the page isn't drawn anew for that, under somebody's hand.
        if (was != Is) Changed?.Invoke();
        if (wrong is not { Soft: true }) { _misses = 0; return; }
        After(Waits[Math.Min(_misses++, Waits.Length - 1)]);
    }

    private async void After(TimeSpan time)
    {
        _wait.Cancel();
        var wait = _wait = new();
        try { await Task.Delay(time, wait.Token); } catch (OperationCanceledException) { return; }
        if (!_over) await Again();
    }
    private void Heard(string what) => After(Soon);

    public void Dispose() { _over = true; _wait.Cancel(); _hub.Org.News -= Heard; }
}
