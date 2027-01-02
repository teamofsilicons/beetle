namespace Beetle.Core.Org;

/// <summary>A silicon of an organization, as its page lists it.</summary>
/// <param name="Spec">The silicon.</param>
/// <param name="For">Who it is for, as Beetle words it: "Design, Mila". Null when that isn't a choice of its own.</param>
/// <param name="Guests">How many people from outside were let in.</param>
public sealed record OrgSilicon(SiliconSpec Spec, string? For, int Guests)
{
    public OrgSilicon(J j) : this(new SiliconSpec(j), j.Said("for"), j.Io("guests_count") ?? j["guests"].Items.Count) { }
    public Use Use => new(Spec.Raw["use"]);
    public static List<OrgSilicon> All(J answer) => answer.List("silicons", x => new OrgSilicon(x));
    /// <summary>Who can use it, in a few words.</summary>
    /// <param name="rest">What the organization has for new ones.</param>
    public string Who(string? rest) => OrgWords.For(Use, For, rest);
    /// <summary>"1 guest · by Mila"</summary>
    public string From => string.Join(" · ", new[] { Guests > 0 ? Words.Count(Guests, "guest") : null, Spec.Maker is { } m ? $"by {m}" : null }.OfType<string>());
    /// <summary>What it is at where that isn't the usual, and what it is for.</summary>
    public string About(string? state) => string.Join(" · ", new[] { !Spec.Deployed ? "Not finished" : state is "running" or "starting" ? null : OrgWords.State(state), Spec.Description.OrNull() }.OfType<string>()).OrNull() ?? Spec.Id;
}

/// <summary>One the organization has that lives somewhere else.</summary>
public sealed record Elsewhere(string Uuid, string Id, string Name, string? Pfp)
{
    public Elsewhere(J j) : this(j.S("uuid"), j.S("id"), j.Said("name") ?? j.S("id"), j.Said("pfp")) { }
    public Who Who => new(Id, Name, Pfp, "silicon", Uuid);
    public static List<Elsewhere> All(J answer) => answer.List("elsewhere", x => new Elsewhere(x));
}

/// <summary>Somebody who opened a link that asks first.</summary>
public sealed record AsksIn(string Id, Who Who, string Handle, string? Note, string? At, List<string> Teams)
{
    public AsksIn(J j) : this(j.S("id"), new Who(j["who"]) with { Kind = "carbon" }, j.S("handle"), j.Said("note"), j.So("at"), OrgInvite.Names(j["teams"])) { }
    public static List<AsksIn> All(J answer) => answer.List("asked", x => new AsksIn(x));
}

/// <summary>An owner who wants to hand on, or share, what they own.</summary>
public sealed record Offer(string Id, Who By, bool Mine)
{
    public Offer(J j) : this(j.S("id"), new Who(j["by"]) with { Kind = "carbon" }, j.B("mine")) { }
    public static List<Offer> All(J answer) => answer.List("offers", x => new Offer(x));
}

/// <summary>An organization's last 30 days in three numbers.</summary>
public sealed record OrgNumbers(int People, int Sent, int Calls)
{
    public OrgNumbers(J j) : this(j["people"].Items.Count, j["by_day"].Items.Sum(d => d.I("sent")), j["by_day"].Items.Sum(d => d.I("calls"))) { }
    public IEnumerable<(int N, string Words)> Each => [(People, People == 1 ? "person was here" : "people were here"), (Sent, Sent == 1 ? "message to silicons" : "messages to silicons"), (Calls, Calls == 1 ? "call" : "calls")];
}

public static partial class OrgWords
{
    public static string State(string? state) => state switch { "running" => "Running", "starting" => "Starting", "paused" => "Paused", "crashed" => "Stopped unexpectedly", _ => "Stopped" };

    /// <summary>"acme · 7 people · 4 silicons"</summary>
    public static string Facts(MyOrg org, J counts) => string.Join(" · ", new[] { org.Id, counts.I("members") is > 0 and var m ? People(m) : null, counts.I("silicons") is > 0 and var s ? Silicons(s) : null }.OfType<string>());
    /// <summary>"You’re an owner, as dev.acme."</summary>
    public static string YouAre(MyOrg org, string id) => $"You’re {org.Role switch { "owner" => "an owner", "admin" => "an admin", _ => "a member" }}, as {AccountMenu.Bare(id)}.";
    public static string NoneYet(string org, bool make) => make ? $"{org} has none yet. What you make here belongs to {org}." : $"{org} has no silicons for you yet.";

    /// <summary>Before one is brought here.</summary>
    public static (string Title, string Text, string Yes) Bring(string silicon, string org) => ($"Bring {silicon} to Beetle?", $"It stops where it runs now, because it gets a new key. Then it lives in {org}’s Home.", $"Bring {silicon}");
    public const string Closed = "Only owners and admins can see this.";
    /// <summary>Who could let somebody in, where this person can't.</summary>
    public static string AskToLetIn(IReadOnlyList<string> names) => names.Count == 0 ? "Ask an owner or admin to let someone in." : $"Ask an owner or admin to let someone in: {(names.Count > 3 ? $"{names[0]}, {names[1]} or {names.Count - 2} more" : names.Count == 1 ? names[0] : $"{string.Join(", ", names.Take(names.Count - 1))} or {names[^1]}")}.";

    // Who is invited to what (docs/organizations.md, 4.11).
    public const string WhoComesIn = "Who should be let in?";
    public static (string Title, string Text) OnlyOne(string silicon, string org) => ($"Only {silicon}", $"They talk to {silicon} from their own account. They see nothing else of {org}.");
    public static (string Title, string Text) AllOfIt(string org) => ($"All of {org}", $"They become a member, with an {org} account. They get every silicon that is for everyone and can write to everyone they know in {org}.");
    public static string TheyAreIn(string who, string org, string silicon) => $"{who} is in {org}. Let them use {silicon}?";
}

/// <summary>What the page about an organization's silicons does with them.</summary>
public static class OrgSiliconActs
{
    /// <summary>Starts or pauses all of them, each by itself: one that can't doesn't keep the others from it. Answers the first thing that went wrong.</summary>
    /// <param name="hub">The account.</param>
    /// <param name="handles">Which.</param>
    /// <param name="what">"resume" or "pause".</param>
    public static async Task<ApiError?> Every(Hub hub, IEnumerable<string> handles, string what)
    {
        var all = await Task.WhenAll(handles.Select(async h =>
        {
            try { hub.Repo.Took(new SiliconSpec(await hub.Api.Request("POST", $"/api/silicons/{h.Enc()}/action", J.Obj(("action", what)), default, 120))); return null; }
            catch (ApiError e) { return e; }
        }));
        await hub.Repo.LoadRail();
        return all.FirstOrDefault(e => e is not null);
    }

    /// <summary>One that lives somewhere else comes to Beetle. Answers its handle here.</summary>
    public static async Task<string> Bring(Hub hub, Elsewhere s)
    {
        var got = new SiliconSpec(await hub.Api.Request("POST", "/api/org/silicons/bring", J.Obj(("uuid", s.Uuid)), default, 120));
        hub.Repo.Took(got);
        await hub.Repo.LoadRail();
        return got.Handle;
    }
}
