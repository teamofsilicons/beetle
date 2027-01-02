namespace Beetle.Core.Org;

/// <summary>An owner who wants somebody else to own the organization too. Nothing changes until they say yes.</summary>
/// <param name="Mine">It is offered to this person.</param>
public sealed record Offer(string Id, Who By, bool Mine)
{
    public Who? To { get; init; }
    public DateTimeOffset? At { get; init; }
    public Offer(J j) : this(j.S("id"), new Who(j["by"]) with { Kind = "carbon" }, j.B("mine")) =>
        (To, At) = (j["to"].IsObject ? new Who(j["to"]) with { Kind = "carbon" } : null, When.Parse(j.Said("at")));
    public static List<Offer> All(J answer) => answer.List("offers", x => new Offer(x));
}

/// <summary>A vote of the owners on whether one of them stops being one.</summary>
/// <param name="Mine">This person started it.</param>
/// <param name="AlsoRemove">They would leave the organization too.</param>
public sealed record Vote(string Id, Who About, Who By, List<string> Yes, List<string> No, int Needed, int Of, bool AlsoRemove, DateTimeOffset? Ends, bool Mine)
{
    public Vote(J j) : this(j.S("id"), new Who(j["about"]) with { Kind = "carbon" }, new Who(j["by"]) with { Kind = "carbon" }, j.Strings("yes"), j.Strings("no"), j.I("needed"), j.I("of"), j.B("also_remove"), When.Parse(j.Said("ends_at")), j.B("mine")) { }
    public static List<Vote> All(J answer) => answer.List("votes", x => new Vote(x));
}

public static partial class OrgWords
{
    private static string Day(DateTimeOffset? at) => at is { } t ? $"{t.ToLocalTime():dddd d MMMM}" : "its end";
    public static (string Title, string Text) Offered(string by, string org) => ($"{by} offers you ownership of {org}", $"An owner can do everything in {org}, and can’t be taken out without a vote of the owners.");
    public static (string Title, string Text, string Yes) OfferTo(string org) => ($"Who else should own {org}?", "They can do everything you can, and can’t be taken out without a vote. Nothing changes until they say yes in Beetle.", "Offer ownership");
    public static string OfferWaits(Offer o) => $"{o.By.Label} asked{(o.At is { } t ? $" {t.ToLocalTime():d MMM}" : "")}. Nothing changes until they say yes.";
    public static (string Title, string Text, string Yes) StepDown(string org) => ($"Step down as an owner of {org}?", "You stay in it. Only another owner can make you an owner again.", "Step down");
    /// <summary>Before one owner asks the others to end somebody's ownership.</summary>
    /// <param name="name">Whose.</param>
    /// <param name="others">How many owners there are besides them.</param>
    /// <param name="now">From when the week counts.</param>
    public static (string Title, string Text, string Yes) AskVote(string name, int others, DateTimeOffset now) => others <= 1
        // With two owners there is nobody else to ask: the one yes is enough.
        ? ($"Remove {name} as an owner?", $"You’re the only other owner, so your yes is enough. {name} stops being an owner at once.", "Remove as an owner")
        : ($"Ask the owners to remove {name} as an owner?", $"They vote until {Day(now.AddDays(7))}, and {(others * 3 + 3) / 4} of {others} have to say yes, you among them. Nothing changes before that.", "Ask them");
    public static string AlsoRemove(string name, string org) => $"Remove {name} from {org} as well";

    /// <summary>A vote as it stands, to who it is about and to the owners who vote.</summary>
    public static (string Title, string Text) VoteOn(Vote v, string? me, string org) => v.About.Uuid == me
        ? ("A vote about your ownership", $"{v.By.Label} asked the owners to end your ownership of {org}. They vote until {Day(v.Ends)}. Until then nothing changes.")
        : ($"A vote about {v.About.Label}", $"{(v.Mine ? "You" : v.By.Label)} asked to remove {v.About.Label} as an owner{(v.AlsoRemove ? $", and from {org}" : "")}. {v.Yes.Count} of {v.Of} said yes, {v.Needed} have to. It ends on {Day(v.Ends)}.");
    public static string AboutOwners(int n, string org) => n == 1 ? $"{org} always needs an owner. With a second one, nobody is stuck when you’re away." : "An owner is taken out only by a vote: three out of four of the others have to say yes.";

    public static (string Title, string Text) Leave(string org, string id) => ($"Leave {org}?", $"You lose {org}’s chats and silicons, and the silicons you made stay with {org}. {id} can’t come back: if you join again, you get a new id. Your individual account stays as it is.");
    public static (string Title, string Text) LastOwner(string org) => ($"{org} needs an owner", "Hand it on first, then you can leave.");
    /// <summary>Whether what was typed is their own id, with or without what stands around its handle.</summary>
    public static bool Typed(string typed, string id)
    {
        var v = AccountMenu.Bare(typed.Trim().ToLowerInvariant());
        return v.Length > 0 && (v == id || v == id.Split('.')[0]);
    }
}

/// <summary>The owners of an organization, what is offered and what is voted on.</summary>
public sealed class Owners : IDisposable
{
    private readonly Hub _hub;
    public OrgRead Read { get; }

    public Owners(Hub hub) => (_hub, Read) = (hub, new(hub, new("all", "/api/org/owners"), hub.Repo.Me!.Can.Owners ? new("members", "/api/org/members") : null));
    public void Dispose() => Read.Dispose();

    private string OrgName => _hub.Repo.Me!.Org!.Name;
    private string? Me => _hub.Repo.Me?.Account?.Uuid;
    public List<Member> All => Read["all"].List("owners", x => new Member(x));
    public List<Offer> Offers => Offer.All(Read["all"]);
    public List<Vote> Votes => Vote.All(Read["all"]);
    /// <summary>Who could own it too: nobody who does, or was asked already.</summary>
    public List<Member> Others { get { var asked = Offers.Select(o => o.To?.Uuid).Concat(All.Select(o => o.Uuid)).ToHashSet(); return [.. Member.All(Read["members"]).Where(m => m.Role != "owner" && !asked.Contains(m.Uuid))]; } }
    public int But(Member m) => All.Count(o => o.Uuid != m.Uuid);

    private async Task<Did> Do(J body, string said) { var got = await _hub.Api.Post("/api/org/owners", body); Read.Set("all", got); return new(said); }
    public Task<Did> Offer_(Member m) => Do(J.Obj(("do", "offer"), ("person", m.Uuid)), $"{m.Name} was asked.");
    public Task<Did> Accept(Offer o) => Do(J.Obj(("do", "accept"), ("id", o.Id)), $"You’re an owner of {OrgName} now.");
    public Task<Did> Decline(Offer o) => Do(J.Obj(("do", "decline"), ("id", o.Id)), "You said no.");
    public Task<Did> StepDown() => Do(J.Obj(("do", "step_down")), $"You’re not an owner of {OrgName} any more.");
    public async Task<Did> Ask(Member m, bool alsoRemove)
    {
        await Do(J.Obj(("do", "vote"), ("person", m.Uuid), ("also_remove", alsoRemove)), "");
        return new(Votes.Any(v => v.About.Uuid == m.Uuid) ? "The owners were asked." : $"{m.Name} isn’t an owner any more.");
    }
    public Task<Did> Say(Vote v, bool yes) => Do(J.Obj(("do", yes ? "yes" : "no"), ("id", v.Id)), yes ? "You said yes." : "You said no.");
    public Task<Did> Stop(Vote v) => Do(J.Obj(("do", "cancel"), ("id", v.Id)), "The vote is over. Nothing changed.");
    /// <summary>"yes", "no", or null while this person didn't vote.</summary>
    public string? Said(Vote v) => Me is not { } me ? null : v.Yes.Contains(me) ? "yes" : v.No.Contains(me) ? "no" : null;
}
