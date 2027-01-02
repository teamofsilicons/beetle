namespace Beetle.Core.Org;

/// <summary>Somebody in an organization. Only people: its silicons aren't members.</summary>
/// <param name="Seen">When they were last in Beetle. Only for who may see that.</param>
/// <param name="SeenSaid">Whether that was said at all: without a time it means they weren't here yet.</param>
public sealed record Member(string Uuid, string Id, string Handle, string Name, string? Pfp, string Role, bool ManageAdmins, List<MyTeam> Teams, DateTimeOffset? Joined, DateTimeOffset? Seen, bool SeenSaid, bool Here)
{
    public Member(J j) : this(j.S("uuid"), j.S("id"), j.S("handle"), j.Said("name") ?? AccountMenu.Bare(j.S("id")), j.Said("pfp"), j.Said("role") ?? "member", j.B("manage_admins"), j.List("teams", x => new MyTeam(x)),
        When.Parse(j.Said("joined_at")), When.Parse(j.Said("last_seen")), j.Has("last_seen"), j.B("here")) { }
    public Who Who => new(Id, Name, Pfp, "carbon", Uuid);
    public bool Runs => Role is "owner" or "admin";
    /// <summary>"Owner", "Admin", or the teams of a member.</summary>
    public string About => Runs ? MyOrg.Word(Role)! : string.Join(", ", Teams.Select(t => t.Name));
    /// <summary>"Here now", "Last here 14:20", "Not here yet". Empty when that isn't theirs to see.</summary>
    public string Last => OrgWords.LastHere(Here, Seen, SeenSaid);
    /// <summary>The same in a list, where the time is enough.</summary>
    public string LastShort => !Here && Seen is { } t ? When.Ago(When.Iso(t)) : Last;
    public static List<Member> All(J answer) => answer.List("members", x => new Member(x));
}

/// <summary>A team, with who is in it by their uuid.</summary>
/// <param name="AdminTeam">Everyone in it is an admin.</param>
/// <param name="Silicons">Those it was let in to, by their handle.</param>
public sealed record Team(string Id, string Name, string About, List<string> Members, List<string> Admins, bool AdminTeam, List<string> Silicons, List<string> Rights)
{
    public Team(J j) : this(j.S("id"), j.Said("name") ?? j.S("id"), j.S("description"), j.Strings("members"), j.Strings("admins"), j.B("admin_team"), j.Strings("silicons"), j.Strings("rights")) { }
    public static List<Team> All(J answer) => answer.List("teams", x => new Team(x));
}

/// <summary>Teams and single people, as they were chosen together: for a silicon, or for a right to the Home.</summary>
public sealed record Chosen(IReadOnlyList<string> Teams, IReadOnlyList<string> People)
{
    public static readonly Chosen Nobody = new([], []);
    public Chosen(J j) : this(j.Strings("teams"), j.Strings("people")) { }
    public bool Empty => Teams.Count + People.Count == 0;
    public J Json => J.Obj(("teams", J.Texts(Teams)), ("people", J.Texts(People)));
    public Chosen Without(string id) => new([.. Teams.Where(x => x != id)], [.. People.Where(x => x != id)]);
    /// <summary>Their names, those that are known: "Design", "Bea".</summary>
    public List<string> Names(IReadOnlyList<Team> teams, IReadOnlyList<Member> people) => [.. Teams.Select(id => teams.FirstOrDefault(t => t.Id == id)?.Name).Concat(People.Select(id => people.FirstOrDefault(p => p.Uuid == id)?.Name)).OfType<string>()];
    public bool Equals(Chosen? o) => o is not null && Teams.SequenceEqual(o.Teams) && People.SequenceEqual(o.People);
    public override int GetHashCode() => HashCode.Combine(Teams.Count, People.Count);
}

/// <summary>Who can use a silicon.</summary>
/// <param name="Way">Null: like the rest of the organization. Else "everyone" or "chosen".</param>
public sealed record Use(string? Way, Chosen Who)
{
    public static readonly Use Rest = new(null, Chosen.Nobody), Everyone = new("everyone", Chosen.Nobody);
    public static Use Only(Chosen who) => new("chosen", who);
    public Use(J j) : this(j.Said("who"), new Chosen(j)) { }
    public J Json => Who.Json.With("who", (J?)Way ?? J.Null);
}

/// <summary>One line in a choice of people, teams or silicons.</summary>
/// <param name="Kind">"teams", "people" or "silicons".</param>
/// <param name="Words">What else finds it.</param>
/// <param name="Fixed">It is in whatever is chosen: an owner can use every silicon.</param>
public sealed record PickRow(string Kind, string Id, string Name, string About, Who? Face, string Words = "", bool Fixed = false);

/// <summary>A choice out of teams, people or silicons, with a search. The same for who can use a silicon, who may see the Home and who is in a team.</summary>
public sealed class Pick
{
    private readonly List<PickRow> _all;
    private readonly HashSet<string> _in;
    /// <summary>Only one can be chosen.</summary>
    public bool One { get; init; }
    /// <summary>How many have to be.</summary>
    public int Min { get; init; }
    /// <summary>What was typed to find somebody.</summary>
    public string Find { get; set; } = "";

    public Pick(IEnumerable<PickRow> all, IEnumerable<string> chosen) => (_all, _in) = ([.. all], [.. chosen]);

    /// <summary>Teams first, then people: those who are in whatever is chosen, then the others by name.</summary>
    /// <param name="always">Why somebody is in it in any case ("Owner, always"). Null: they aren't.</param>
    public static List<PickRow> Rows(IReadOnlyList<Team> teams, IReadOnlyList<Member> people, Func<Member, string?>? always = null) =>
    [
        .. teams.Where(t => !t.AdminTeam).Select(t => new PickRow("teams", t.Id, t.Name, OrgWords.People(t.Members.Count), null)),
        .. people.Select(p => (p, why: always?.Invoke(p))).OrderBy(x => x.why is null).ThenBy(x => x.p.Name, StringComparer.CurrentCultureIgnoreCase)
            .Select(x => new PickRow("people", x.p.Uuid, x.p.Name, x.why ?? string.Join(", ", x.p.Teams.Select(t => t.Name)), x.p.Who, $"{x.p.Handle} {string.Join(' ', x.p.Teams.Select(t => t.Name))}", x.why is not null)),
    ];
    public static List<PickRow> Rows(IEnumerable<SiliconSpec> silicons, Func<SiliconSpec, string?>? always = null) =>
        [.. silicons.Select(s => (s, why: always?.Invoke(s))).Select(x => new PickRow("silicons", x.s.Handle, x.s.Name, x.why ?? x.s.Description, x.s.Who, x.s.Handle, x.why is not null))];

    /// <summary>A search is worth its room from eight on.</summary>
    public bool Many => _all.Count > 7;
    public string FindWords => _all.Any(r => r.Kind == "silicons") ? "Find a silicon" : !_all.Any(r => r.Kind == "teams") ? "Find a person" : _all.Any(r => r.Kind == "people") ? "Find a team or person" : "Find a team";
    public string NoneWords => _all.Any(r => r.Kind == "silicons") ? "No silicon by that name." : _all.Any(r => r.Kind == "people") ? "Nobody by that name." : "No team by that name.";
    /// <summary>What a group of them is headed with, where there are two.</summary>
    public string? Heading(string kind) => _all.Select(r => r.Kind).Distinct().Count() < 2 ? null : kind == "teams" ? "Teams" : "People";

    public List<PickRow> Shown
    {
        get
        {
            var q = Find.Trim();
            return q.Length == 0 ? _all : [.. _all.Where(r => Has(r.Name, q) || Has(r.Words, q))];
        }
    }
    internal static bool Has(string text, string q) => System.Globalization.CultureInfo.InvariantCulture.CompareInfo.IndexOf(text, q, System.Globalization.CompareOptions.IgnoreCase | System.Globalization.CompareOptions.IgnoreNonSpace) >= 0;
    public bool In(PickRow r) => r.Fixed || _in.Contains(r.Id);

    public void Press(PickRow r)
    {
        if (r.Fixed) return;
        var was = _in.Contains(r.Id);
        if (One) _in.Clear();
        if (was && !One) _in.Remove(r.Id); else _in.Add(r.Id);
    }
    /// <summary>Enter in the search takes the first that was found. False when there is none.</summary>
    public bool First()
    {
        if (Find.IsBlank() || Shown.FirstOrDefault(r => !r.Fixed) is not { } r) return false;
        Press(r);
        Find = "";
        return true;
    }

    /// <summary>What keeps it from being done. Null: nothing.</summary>
    public string? Lacks => _all.Count(r => _in.Contains(r.Id)) >= (One ? 1 : Min) ? null : One ? "Choose one." : "Choose at least one.";
    /// <summary>Somebody who was chosen and isn't in the list stays chosen: who chooses may not see everybody.</summary>
    public IReadOnlyList<string> Of(string kind) => [.. _all.Where(r => r.Kind == kind && _in.Contains(r.Id)).Select(r => r.Id)];
    public Chosen Chosen(Chosen had) => new([.. had.Teams.Where(Unseen), .. Of("teams")], [.. had.People.Where(Unseen), .. Of("people")]);
    private bool Unseen(string id) => _all.All(r => r.Id != id);
}
