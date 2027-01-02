namespace Beetle.Core.Org;

/// <summary>A team, as it is offered where somebody is put in one.</summary>
public sealed record TeamPick(string Id, string Name) { public TeamPick(J j) : this(j.S("id"), j.Said("name") ?? j.S("id")) { } }

/// <summary>One person who is invited.</summary>
public sealed class InviteLine
{
    private bool _typed;
    public string To { get; private set; } = "";
    public string Handle { get; private set; } = "";
    public string? Team { get; set; }
    public bool Admin { get; set; }
    public string? Problem { get; internal set; }
    /// <summary>It went out. Its own link, where there is one, can be sent by hand too.</summary>
    public bool Sent { get; internal set; }
    public string? Url { get; internal set; }

    public void Is(string to) { To = to; Problem = null; if (!_typed) Handle = OrgId.HandleFrom(to); }
    public void Called(string handle) { _typed = true; Problem = null; Handle = OrgId.Clean(handle); }

    /// <summary>What is missing, if anything.</summary>
    public string? Lacks(bool needsTeam) => !OrgId.IsWho(To.Trim()) ? "Type an email address, or an id like c:bea."
        : !OrgId.Valid(Handle) ? $"{(Handle.Length > 0 ? "Their handle needs" : "Type a handle for them:")} 3 to 30 of a-z, 0-9, - and _." : needsTeam && Team is null ? "Choose a team." : null;
    internal J Json => J.Obj(("to", To.Trim()), ("handle", Handle), ("teams", Team is null ? null : J.Texts([Team])), ("admin", Admin ? true : null));
}

/// <summary>
/// Inviting people into an organization by email or id, line by line. Somebody who looks after a team invites only into their
/// own, and into one of them at least. Silicon Organizations sends the emails.
/// </summary>
public sealed class Inviting
{
    public const int Most = 20;
    public const string Foot = "Silicon Organizations sends the email. You can also copy the link and send it yourself.";
    private readonly Hub _hub;
    private readonly string? _team;
    private string _key = NewKey();

    public List<InviteLine> Lines { get; } = [];
    public List<TeamPick> Teams { get; private set; } = [];
    public MyOrg Org { get; }
    /// <summary>They see only their own teams: each one has to be put in one of them.</summary>
    public bool NeedsTeam { get; }
    public bool MayAdmin { get; }
    public int Went { get; private set; }
    public bool Busy { get; private set; }
    public ApiError? Problem { get; private set; }
    public event Action? Changed;

    public Inviting(Hub hub, string? team = null)
    {
        (_hub, _team) = (hub, team);
        var me = hub.Repo.Me!;
        (Org, NeedsTeam) = (me.Org!, me.Can.Members != "all");
        MayAdmin = Org.Role == "owner" || Org.Role == "admin" && Org.ManageAdmins;
        Add();
    }
    private static string NewKey() => $"invite-{Guid.NewGuid()}";

    public Hub Hub => _hub;
    public IEnumerable<InviteLine> Open => Lines.Where(l => !l.Sent);
    public List<InviteLine> Filled => [.. Open.Where(l => !l.To.IsBlank())];
    public string Button => Busy ? "Sending…" : Filled.Count > 1 ? $"Send {Filled.Count} invitations" : "Send";

    public async Task LoadTeams()
    {
        try { Teams = [.. (await _hub.Api.Get("/api/org/teams"))["teams"].Items.Where(t => !t.B("admin_team") && (!NeedsTeam || _hub.Repo.Me!.Can.TeamAdmin.Contains(t.S("id")))).Select(t => new TeamPick(t))]; } catch (ApiError) { return; }
        foreach (var l in Open) Settle(l);
        Changed?.Invoke();
    }
    private void Settle(InviteLine l) => l.Team ??= Teams.Any(t => t.Id == _team) ? _team : NeedsTeam && Teams.Count == 1 ? Teams[0].Id : null;

    public InviteLine? Add(string to = "")
    {
        if (Lines.Count >= Most) return null;
        var l = new InviteLine();
        if (to.Length > 0) l.Is(to);
        Settle(l);
        Lines.Add(l);
        Changed?.Invoke();
        return l;
    }
    public void Remove(InviteLine l) { Lines.Remove(l); Changed?.Invoke(); }

    /// <summary>A list pasted into one line becomes a line for each. False when it is no list.</summary>
    public bool Paste(InviteLine at, string text)
    {
        var all = OrgId.Everybody(text);
        if (all.Count < 2) return false;
        at.Is(all[0]);
        foreach (var to in all.Skip(1)) if (Lines.Count < Most) Add(to);
        Changed?.Invoke();
        return true;
    }

    /// <summary>Sends those that are filled in. A line that misses something says what, and then none is sent.</summary>
    public async Task Send()
    {
        var some = Filled;
        if (Busy || some.Count == 0) return;
        foreach (var l in some) l.Problem = l.Lacks(NeedsTeam);
        if (some.Any(l => l.Problem is not null)) { Changed?.Invoke(); return; }
        (Busy, Problem) = (true, null);
        Changed?.Invoke();
        try
        {
            var got = (await _hub.Api.Request("POST", "/api/org/invites", J.Obj(("key", _key), ("people", J.Arr(some.Select(l => l.Json)))), default, 120))["results"].Items;
            _key = NewKey();
            for (var i = 0; i < some.Count; i++)
            {
                var r = got.FirstOrDefault(x => x.S("to") == some[i].To.Trim()) ?? got.ElementAtOrDefault(i) ?? J.Null;
                (some[i].Sent, some[i].Url) = (r.B("ok"), r["invite"].Said("url"));
                if (r.B("ok")) Went++; else some[i].Problem = string.Join(' ', new[] { r["error"].Said("message") ?? "It wasn’t sent.", r["error"].Said("hint") }.OfType<string>());
            }
            if (!Open.Any()) Add();
        }
        catch (ApiError e) { Problem = e; }
        Busy = false;
        Changed?.Invoke();
    }
}

/// <summary>A link that lets people in, or into one silicon (docs/organizations.md, 4.13).</summary>
public sealed record OrgLink(string Id, string Url, List<TeamPick> Teams, string? By, string? ById, bool Ask, int? Max, int Used, DateTimeOffset? Ends, string State, string? Why)
{
    public OrgLink(J j) : this(j.S("id"), j.S("url"), j.List("teams", x => x.IsText ? new TeamPick(x.Text!, x.Text!) : new TeamPick(x)), j["by"].Said("name"), j["by"].Said("uuid"), j.B("ask"), j.Io("max"), j.I("used"), When.Parse(j.Said("ends_at")), j.Said("state") ?? "on", j.Said("why")) { }
    public bool On => State is "on" or "by_hand";

    /// <summary>"Into Design · Used 3 of 10 · Ends in 4 days · Asks first"</summary>
    public string About(DateTimeOffset now, bool gives = true) => string.Join(" · ", new[]
    {
        gives && Teams.Count > 0 ? $"Into {Words.Listed(Teams.Select(t => t.Name).ToList())}" : null,
        Max is { } m ? $"Used {Used} of {m}" : Used > 0 ? $"Used {Words.Count(Used, "time")}" : null,
        Ends is not { } at ? "Doesn’t end" : at > now ? $"Ends {OrgWords.In(at, now)}" : "Ended", Ask ? "Asks first" : null,
    }.OfType<string>());
}

/// <summary>What a link gives, for how long and for how many: as it is chosen, for a new one or to change one.</summary>
public sealed class LinkChoices
{
    /// <summary>Days from now, or "date", or "keep" for one that is changed.</summary>
    public string Ends { get; set; }
    public DateTime Date { get; set; }
    public bool Limited { get; set; }
    public int Max { get; set; } = 10;
    public bool Ask { get; set; }
    public HashSet<string> Teams { get; } = [];
    private readonly bool _needsTeam;

    public LinkChoices(OrgLink? link = null, bool needsTeam = false, IReadOnlyList<TeamPick>? teams = null, string? team = null, DateTime? today = null)
    {
        (_needsTeam, Ends, Date) = (needsTeam, link is null ? "7" : "keep", (today ?? DateTime.Today).AddDays(14));
        if (link is not null) { (Limited, Max, Ask) = (link.Max is not null, link.Max ?? 10, link.Ask); Teams.UnionWith(link.Teams.Select(t => t.Id)); }
        else if ((team ?? (needsTeam && teams?.Count == 1 ? teams[0].Id : null)) is { } one) Teams.Add(one);
    }

    public static IReadOnlyList<(string Value, string Words)> Lengths(OrgLink? link) =>
        [.. link is null ? [] : new[] { ("keep", link.Ends is { } at ? at.ToLocalTime().ToString("d MMMM") : "Never") }, ("1", "1 day"), ("7", "7 days"), ("30", "30 days"), ("date", "On a date…")];

    public bool Ok => !(_needsTeam && Teams.Count == 0) && (!Limited || Max is >= 1 and <= 10_000);

    /// <param name="now">From when the days count.</param>
    /// <param name="teams">Whether it gives teams at all: one for a single silicon doesn't.</param>
    public J Json(DateTimeOffset now, bool teams = true)
    {
        var o = J.Obj(("max", Limited ? Max : J.Null), ("ask", Ask));
        if (teams) o = o.With("teams", J.Texts(Teams));
        // At its day's end, where they are.
        if (Ends == "date") { var d = Date.Date.AddHours(23).AddMinutes(59); o = o.With("ends_at", When.Iso(new(d, TimeZoneInfo.Local.GetUtcOffset(d)))); }
        else if (int.TryParse(Ends, out var days)) o = o.With("ends_at", When.Iso(now.AddDays(days)));
        return o;
    }
}
