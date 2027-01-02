namespace Beetle.Core.Org;

/// <summary>Who made a silicon, where that lets them use it in any case. Owners and admins can without it.</summary>
public sealed record Maker(string Uuid, string Name, bool Me)
{
    public static Maker? Of(string? uuid, IReadOnlyList<Member> people, string? me) => people.FirstOrDefault(p => p.Uuid == uuid) is { Runs: false } m ? new(m.Uuid, m.Name, m.Uuid == me) : null;
}

/// <summary>What is said about who can use a silicon (docs/organizations.md 4.14 and 11, docs/sensitive-words.md 7).</summary>
public static partial class OrgWords
{
    public static string People(int n) => n == 1 ? "1 person" : $"{n:N0} people";
    public static string Silicons(int n) => Words.Count(n, "silicon");

    public static string AlwaysCan(Maker? maker) => maker switch { null => "Owners and admins can always use it.", { Me: true } => "You, owners and admins can always use it.", _ => $"Owners, admins and {maker.Name}, who made it, can always use it." };
    /// <summary>Why somebody can use it whatever is chosen. Null: they can't.</summary>
    public static string? Always(Member m, Maker? maker) => m.Runs ? $"{MyOrg.Word(m.Role)}, always" : m.Uuid == maker?.Uuid ? maker.Me ? "You, always" : "Made it, always" : null;

    public static string LikeTheRest(string org) => $"Like the rest of {org}";
    /// <param name="now">What the organization has for new silicons. Null: that isn't said to them.</param>
    public static string Now(string? now) => now switch { null => "As its owners and admins decide for new silicons.", "everyone" => "Now: everyone.", _ => "Now: only who is chosen." };
    public static string EveryoneIn(string org) => $"Everyone in {org}";
    public const string OnlyWhoIChoose = "Only who I choose";
    public static string OnlyThese(string silicon, string org) => $"Only these people can talk to {silicon}. {org}’s other silicons can still read its files, so don’t keep secrets in it.";
    public static string NobodyYet(Maker? maker) => maker switch { null => "Nobody yet, so only owners and admins can use it.", { Me: true } => "Nobody yet, so only you, owners and admins can use it.", _ => $"Nobody yet, so only {maker.Name}, owners and admins can use it." };

    /// <summary>"Bea and 3 others can’t use Pebble any more."</summary>
    public static string Lost(IReadOnlyList<string> names, string silicon) => $"{(names.Count > 2 ? $"{names[0]} and {names.Count - 1} others" : Words.Listed(names))} can’t use {silicon} any more.";
    public static string Why(string? why, IReadOnlyList<Team> teams, string org) => why switch
    {
        "everyone" => EveryoneIn(org), "owner" => "Owner", "admin" => "Admin", "maker" => "Made it", "person" => "Chosen",
        not null when why.StartsWith("team:", StringComparison.Ordinal) => teams.FirstOrDefault(t => t.Id == why[5..])?.Name ?? "In a team", _ => "",
    };
    /// <summary>In a list of silicons: who each is for, in a few words.</summary>
    /// <param name="use">What is chosen for it.</param>
    /// <param name="names">"Design, Mila", as Beetle words it.</param>
    /// <param name="rest">What the organization has for new ones.</param>
    public static string For(Use use, string? names, string? rest) => use.Way == "everyone" || use.Way is null && rest != "chosen" ? "Everyone" : names.OrNull() ?? "Only owners and admins";

    public static string AnyoneCanWrite(bool on, string silicon, string org) => on ? $"Everybody with a Silicon Account can write to {silicon}." : $"Off: only who can use it, its guests and {org}’s other silicons. Anyone else is told so.";
    public static string NoGuests(string silicon, string org) => $"Nobody from outside {org} talks to {silicon}.";
    public static string TakeOut(string who, string silicon) => $"{who} can’t talk to {silicon} any more. To come back, {who} needs a new invitation.";

    /// <summary>Before a silicon's work log opens.</summary>
    public static string LogOpens(string silicon, string org) => $"What people wrote to {silicon} can be in here. That you opened it is noted in {org}’s activity.";

    /// <summary>A silicon that was theirs to use and isn't any more.</summary>
    public static (string Title, string Text) Taken(string silicon, string org) => ($"{silicon} isn’t available to you any more", $"Somebody at {org} changed who can use it. If you still need it, ask an owner or admin.");
    public const string NotYours = "This silicon isn’t available to you. If you need it, ask an owner or admin.";
}

/// <summary>Somebody who can use a silicon now, and why.</summary>
public sealed record UsedBy(string Uuid, string Id, string Name, string? Pfp, string? Why)
{
    public UsedBy(J j) : this(j.S("uuid"), j.S("id"), j.Said("name") ?? j.S("id"), j.Said("pfp"), j.Said("why")) { }
    public Who Who => new(Id, Name, Pfp, "carbon", Uuid);
}

/// <summary>Somebody from outside who was let in to one silicon.</summary>
public sealed record Guest(string Id, string Name, string? Pfp, string? By)
{
    public Guest(J j) : this(j.S("id"), j.Said("name") ?? j.S("id"), j.Said("pfp"), j["by"].Said("name")) { }
    public Who Who => new(Id, Name, Pfp, "carbon");
    public string About => string.Join(" · ", new[] { Id == Name ? null : Id, By is null ? null : $"let in by {By}" }.OfType<string>());
}

/// <summary>
/// The page "Who can use it" of one silicon. A change shows at once and is saved one after the other, with a way back for ten
/// seconds; one that couldn't be saved goes back by itself.
/// </summary>
public sealed class WhoUses : IDisposable
{
    private readonly Hub _hub;
    private readonly string _handle, _at;
    private readonly List<J> _saving = [];
    private Task _last = Task.CompletedTask;
    public OrgRead Read { get; }
    public MyOrg Org { get; }
    /// <summary>What came of a change, with the way back where there is one.</summary>
    public event Action<string, Func<Task>?>? Said;
    public event Action? Changed;

    public WhoUses(Hub hub, string handle)
    {
        (_hub, _handle, Org, _at) = (hub, handle, hub.Repo.Me!.Org!, $"/api/silicons/{handle.Enc()}/who");
        Read = new(hub, new("who", _at), new("teams", "/api/org/teams"), new("members", "/api/org/members"));
        Read.Changed += Tell;
    }
    private void Tell() => Changed?.Invoke();

    private J Now => _saving.Aggregate(Read["who"], (w, b) => w.Merge(b));
    public string Name => _hub.Repo.Silicon(_handle)?.Name ?? _handle;
    public Use Use => new(Now["use"]);
    public string? Rest => Now.Said("org_use");
    /// <summary>Everybody with a Silicon Account can write to it.</summary>
    public bool Open => Now.B("open");
    public List<UsedBy> People => Now.List("people", x => new UsedBy(x));
    /// <summary>False: there may be others, whom this person doesn't see.</summary>
    public bool All => Now["all"].Flag ?? true;
    public List<Guest> Guests => Now.List("guests", x => new Guest(x));
    public List<Team> Teams => Team.All(Read["teams"]);
    public List<Member> Members => Member.All(Read["members"]);
    /// <summary>Who made it, while they may make silicons: then it is among the people who can use it.</summary>
    public Maker? Maker => Maker.Of(People.FirstOrDefault(p => p.Why == "maker")?.Uuid, Members, _hub.Repo.Me?.Account?.Uuid);

    public Task Save(Use use) { var was = Use; return Put(J.Obj(("use", use.Json)), () => Save(was, false)); }
    private Task Save(Use use, bool back) => Put(J.Obj(("use", use.Json)), null);
    /// <summary>One person more, whatever it was. Everybody who could use it still can.</summary>
    public Task LetUse(Member m) => Use.Way == "everyone" || Use.Way is null && Rest != "chosen" ? Already(m) : Save(Use.Only(new([.. Use.Who.Teams], [.. Use.Who.People.Where(p => p != m.Uuid), m.Uuid])));
    private Task Already(Member m) { Said?.Invoke($"{m.Name} can use {Name} already.", null); return Task.CompletedTask; }
    public Task Anyone(bool on) { var was = Open; return Put(J.Obj(("open", on)), () => Put(J.Obj(("open", was)), null)); }

    private Task Put(J body, Func<Task>? back)
    {
        _saving.Add(body);
        Tell();
        return _last = After(_last);
        async Task After(Task before)
        {
            await before;
            J got;
            try { got = await _hub.Api.Put(_at, body); }
            catch (ApiError e) { _saving.Remove(body); Tell(); Said?.Invoke(e.Saying, null); return; }
            _saving.Remove(body);
            Read.Set("who", got);
            if (_hub.Repo.Silicon(_handle) is { } s) _hub.Repo.Took(new SiliconSpec(s.Raw.With("use", got["use"]).With("open", got["open"])));
            var lost = got.Strings("lost");
            Said?.Invoke(lost.Count > 0 ? OrgWords.Lost(lost, Name) : "Saved.", back);
        }
    }

    /// <summary>A guest can't be put back with a press: they would have to be asked again.</summary>
    public async Task TakeOut(Guest g)
    {
        await _hub.Api.Delete($"/api/silicons/{_handle.Enc()}/share/guests/{g.Id.Enc()}", J.Obj());
        await Read.Again();
    }

    public void Dispose() { Read.Changed -= Tell; Read.Dispose(); }
}
