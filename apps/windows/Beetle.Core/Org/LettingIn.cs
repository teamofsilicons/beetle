namespace Beetle.Core.Org;

public static partial class OrgWords
{
    public static string Ended(string? why) => why switch { "off" => "Switched off", "ended" => "Ended", "used_up" => "Used by as many as it was for", "maker" => "Off: who made it can’t invite any more", _ => "Over" };
    public static string ByHand(string? maker, string gives) => $"{maker ?? "Who made it"} is signed out. People who open the link to {gives} have to be let in by hand.";
    public static readonly (string Title, string Text, string Yes) Renew = ("Renew the link?", "It gets a new address, and ends 7 days from now. The address it has now stops working.", "Renew");
    public static string LinksOver(int n) => $"{Words.Count(n, "link")} that {(n == 1 ? "doesn’t" : "don’t")} work any more";

    /// <summary>What is said of an invitation to those who send them: "lee.acme · Design · by Ana · until 15 Jan".</summary>
    public static string About(OrgInvite i) => string.Join(" · ", new[]
    {
        i.Account, i.Teams.Count == 0 ? null : Words.Listed(i.Teams), i.Admin ? "as an admin" : null,
        i.Status switch { "expired" => "It ended.", "declined" => "They said no.", _ => i.By is null ? null : $"by {i.By}" },
        i.Status == "pending" && i.Ends is { } at ? $"until {at.ToLocalTime():d MMM}" : null,
    }.OfType<string>());
    public static string Wants(AsksIn a, string org) => string.Join(" · ", new[] { $"wants to be {a.Handle}.{org}", a.Teams.Count == 0 ? null : Words.Listed(a.Teams) }.OfType<string>());
}

/// <summary>Who asks to come in, who was invited, and the links: a page in the settings of an organization.</summary>
public sealed class LettingIn : IDisposable
{
    private readonly Hub _hub;
    public OrgRead Read { get; }

    public LettingIn(Hub hub) => (_hub, Read) = (hub, new(hub, new("all", "/api/org/invites"), new("teams", "/api/org/teams")));
    public void Dispose() => Read.Dispose();

    private MyOrg Org => _hub.Repo.Me!.Org!;
    private Can Can => _hub.Repo.Me!.Can;
    public List<AsksIn> Asked => AsksIn.All(Read["all"]);
    /// <summary>Those that wait, and those that came to nothing. What was taken back, or taken up, is off the list.</summary>
    public List<OrgInvite> Invites => [.. Read["all"].List("invites", x => new OrgInvite(x)).Where(i => i.Status is not ("cancelled" or "accepted"))];
    private List<OrgLink> Links => Read["all"].List("links", x => new OrgLink(x));
    public List<OrgLink> Live => [.. Links.Where(l => l.On)];
    public List<OrgLink> Over => [.. Links.Where(l => !l.On)];
    /// <summary>The teams this person can put somebody in.</summary>
    public List<TeamPick> Teams => [.. Team.All(Read["teams"]).Where(t => !t.AdminTeam && (!NeedsTeam || Can.TeamAdmin.Contains(t.Id))).Select(t => new TeamPick(t.Id, t.Name))];
    public bool NeedsTeam => Can.Members != "all";

    public bool May(OrgLink l) => Can.Settings || l.ById is not null && l.ById == _hub.Repo.Me?.Account?.Uuid;
    /// <summary>"Acme, Design and Support"</summary>
    public string Gives(OrgLink l) => l.Teams.Count == 0 ? Org.Name : $"{Org.Name}, {Words.Listed([.. l.Teams.Select(t => t.Name)])}";
    public string About(OrgLink l, DateTimeOffset now) => string.Join(" · ", new[] { l.On ? l.About(now, false) : OrgWords.Ended(l.Why), l.By is null ? null : $"by {l.By}" }.OfType<string>());

    public async Task<Did> Answer(AsksIn a, bool yes)
    {
        var got = await _hub.Api.Post($"/api/org/asked/{a.Id.Enc()}", J.Obj(("answer", yes ? "yes" : "no")));
        await Read.Again();
        return new(!yes ? $"{a.Who.Name} wasn’t let in." : got.B("joined") ? $"{a.Who.Name} is in {Org.Name}." : $"{a.Who.Name} isn’t signed in right now. An invitation waits for them.");
    }
    public async Task<Did> Again(OrgInvite i) { await _hub.Api.Post($"/api/org/invites/{i.Id.Enc()}/again", J.Obj()); await Read.Again(); return new($"Sent to {i.To} again."); }
    public async Task<Did> TakeBack(OrgInvite i) { await _hub.Api.Delete($"/api/org/invites/{i.Id.Enc()}", J.Obj()); await Read.Again(); return new($"The invitation for {i.To} is taken back."); }

    private async Task<OrgLink> Put(OrgLink l, J body) { var got = new OrgLink(await _hub.Api.Patch($"/api/org/links/{l.Id.Enc()}", body)); await Read.Again(); return got; }
    public async Task<Did> Change(OrgLink l, LinkChoices to) { await Put(l, to.Json(DateTimeOffset.UtcNow)); return new("Saved."); }
    public async Task<Did> Off(OrgLink l) { await Put(l, J.Obj(("off", true))); return new("The link is off."); }
    /// <summary>Answers it as it is now: with a new address.</summary>
    public Task<OrgLink> Renew(OrgLink l) => Put(l, J.Obj(("renew", true)));
}

/// <summary>Somebody from outside, with the silicon they were let in to.</summary>
public sealed record GuestOf(Guest Guest, Who Silicon, string Handle, DateTimeOffset? Since)
{
    public GuestOf(J j) : this(new Guest(j), new Who("si:" + j["silicon"].S("handle"), j["silicon"].Said("name") ?? j["silicon"].S("handle"), j["silicon"].Said("pfp"), "silicon", null, j["silicon"].Said("seed")), j["silicon"].S("handle"), When.Parse(j.Said("since"))) { }
    public string About => string.Join(" · ", new[] { AccountMenu.Bare(Guest.Id), Guest.By is null ? null : $"let in by {Guest.By}", Since is { } t ? $"{t.ToLocalTime():d MMM}" : null }.OfType<string>());
    public static List<GuestOf> All(J answer) => answer.List("guests", x => new GuestOf(x));

    public static readonly IReadOnlyList<(string Value, string Words)> Ways = [("admins", "Owners and admins"), ("managers", "Whoever looks after the silicon"), ("everyone", "Everyone who can use it")];
    public static string AboutWays(string org) => $"A guest talks to one silicon from their own account. They aren’t in {org}, and see only its name and that silicon.";
    public static string None(string org) => $"Nobody from outside {org} talks to its silicons. You let somebody in from the silicon itself, under “Who can use it”.";
    public async Task<Did> TakeOut(Hub hub)
    {
        await hub.Api.Delete($"/api/silicons/{Handle.Enc()}/share/guests/{Guest.Id.Enc()}", J.Obj());
        return new(OrgWords.Lost([Guest.Name], Silicon.Name));
    }
}
