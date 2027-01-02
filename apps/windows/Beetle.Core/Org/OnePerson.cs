namespace Beetle.Core.Org;

/// <summary>What a change came to, in words, with the way back where there is one.</summary>
public sealed record Did(string Words, Func<Task>? Back = null)
{
    /// <summary>It was so already.</summary>
    public static readonly Did Nothing = new("");
}

/// <summary>A place where somebody is signed in to Beetle. Its id isn't the sign-in itself.</summary>
/// <param name="Kind">"mac", "windows", "iphone", "ipad", "android" or "web".</param>
/// <param name="Called">What it calls itself: "Chrome on Mac". Most don't.</param>
/// <param name="This">The very one that asks: this account on this PC.</param>
public sealed record SignedIn(string Id, string Kind, string? App, string? Called, DateTimeOffset? Since, DateTimeOffset? Seen, bool SeenSaid, bool Here, bool This)
{
    public SignedIn(J j) : this(j.S("id"), j["device"].S("kind"), j["device"].Said("app"), j["device"].Said("name") ?? j["device"]["name"].Said("name"), When.Parse(j.Said("since")), When.Parse(j.Said("last_seen")), j.Has("last_seen"), j.B("here"), j.B("this")) { }
    public string Name => Called ?? KindName(Kind);
    public string Icon => Kind switch { "mac" => "laptop", "windows" => "desktop", "iphone" or "android" => "device-mobile", "ipad" => "device-tablet", _ => "globe" };
    public string About => string.Join(" · ", new[] { App is null ? null : $"Beetle {App}", This ? "This PC" : OrgWords.LastHere(Here, Seen, SeenSaid).OrNull(), Since is { } t ? $"signed in {t.ToLocalTime():d MMM}" : null }.OfType<string>());
    public static string KindName(string? kind) => kind switch { "mac" => "Mac", "windows" => "Windows computer", "iphone" => "iPhone", "ipad" => "iPad", "android" => "Android phone", "web" => "Browser", _ => "Device" };
}

/// <summary>Somebody with the places they are signed in on.</summary>
public sealed record SignedInPerson(Who Who, string Role, bool MaySignOut, List<SignedIn> Items)
{
    public SignedInPerson(J j) : this(new Who(j.S("id"), j.Said("name") ?? AccountMenu.Bare(j.S("id")), j.Said("pfp"), "carbon", j.S("uuid")), j.Said("role") ?? "member", j.B("may_sign_out"), j.List("items", x => new SignedIn(x))) { }
    public static List<SignedInPerson> All(J answer) => answer.List("people", x => new SignedInPerson(x));
    /// <summary>The one on this PC is ended from the account menu, where it is said what goes with it.</summary>
    public bool MayEnd(SignedIn i) => MaySignOut && !i.This;
}

/// <summary>A silicon somebody can use, and why.</summary>
public sealed record UsesOne(string Handle, string Name, string? Pfp, string? Seed, string? Why)
{
    public UsesOne(J j) : this(j.S("handle"), j.Said("name") ?? j.S("handle"), j.Said("pfp"), j.Said("seed"), j.Said("why")) { }
    public Who Who => new("si:" + Handle, Name, Pfp, "silicon", null, Seed);
}

/// <summary>One member with everything that is theirs, as far as this person may see it.</summary>
public sealed record Person(J Raw)
{
    public Member Member { get; } = new(Raw);
    public string Name => Member.Name;
    public bool Me => Raw.B("me");
    public List<UsesOne> Silicons => Raw.List("silicons", x => new UsesOne(x));
    public bool HasRights => Raw["rights"].IsObject;
    public string? Right(HomeRight r) => Raw["rights"].Said(r.Id);
    /// <summary>Null: that isn't theirs to see.</summary>
    public List<SignedIn>? SignIns => Raw["sign_ins"].IsArray ? Raw.List("sign_ins", x => new SignedIn(x)) : null;
    public bool MaySignOut => Raw.B("may_sign_out");
    /// <summary>The last 30 days. Null: that isn't theirs to see, or there was nothing.</summary>
    public ActiveOne? Last30 => Raw["activity"]["people"].Items.FirstOrDefault() is { IsObject: true } p ? new(p) : null;
}

/// <summary>Everybody in an organization, as they are looked for: by words, a role and a team. It stays while one is at somebody's own page and comes back.</summary>
public sealed class MembersLook
{
    public const int More = 100;
    public string Find { get; set; } = "";
    public string Role { get; set; } = "";
    public string Team { get; set; } = "";
    public int Shown { get; set; } = More;
    public bool Sieves => !Find.IsBlank() || Role.Length + Team.Length > 0;
    public static readonly IReadOnlyList<(string Value, string Words)> Roles = [("", "All roles"), ("owner", "Owners"), ("admin", "Admins"), ("member", "Members")];

    public List<Member> Of(IEnumerable<Member> all)
    {
        var q = Find.Trim();
        return [.. all.Where(m => (q.Length == 0 || Pick.Has(m.Name, q) || Pick.Has(AccountMenu.Bare(m.Id), q)) && (Role.Length == 0 || m.Role == Role) && (Team.Length == 0 || m.Teams.Any(t => t.Id == Team)))];
    }
    /// <summary>"8 people", "2 of 8 people"; who sees only some isn't told how many there are.</summary>
    public string Head(int found, int all, bool everybody) => Sieves ? $"{found} of {OrgWords.People(all)}" : everybody ? OrgWords.People(all) : "People you see";
}

public static partial class OrgWords
{
    /// <summary>"Here now", "Last here 14:20", "Not here yet". Empty when that isn't theirs to see.</summary>
    public static string LastHere(bool here, DateTimeOffset? seen, bool said) => here ? "Here now" : seen is { } t ? $"Last here {When.Ago(When.Iso(t))}" : said ? "Not here yet" : "";
    /// <summary>Why somebody can use a silicon, on their own page.</summary>
    public static string Because(string? why, IReadOnlyList<Team> teams) => why switch
    {
        "owner" => "as an owner", "admin" => "as an admin", "maker" => "made it", "everyone" => "for everyone", "person" => "let in",
        not null when why.StartsWith("team:", StringComparison.Ordinal) => $"by the team {TeamOf(why, teams)}".Trim(), _ => "",
    };
    public static string RightBy(string? why, IReadOnlyList<Team> teams) => why switch { null => "No", "person" => "Given to them", "admin" => "As an admin", _ => $"By the team {TeamOf(why, teams)}".Trim() };
    private static string TeamOf(string why, IReadOnlyList<Team> teams) => teams.FirstOrDefault(t => why == "team:" + t.Id)?.Name ?? "";

    public static (string Title, string Text, string Yes) MakeAdmin(string name, string org) => ($"Make {name} an admin?", $"Admins change {org}’s settings, invite and remove members, see everybody’s activity, and can use every silicon.", "Make admin");
    public static (string Title, string Text, string Yes) MakeMember(string name) => ($"Make {name} a member again?", $"{name} keeps their teams, and the silicons and rights that are given to them or to everyone.", "Make member");
    public static (string Title, string Text, string Yes) SignOutAll(string name, string org) => ($"Sign {name} out everywhere?", $"{name} stays a member and can sign in again right away. To keep {name} out, remove {name} from {org}.", $"Sign {name} out");
    public static (string Title, string Text, string Yes) SignOutEveryone(string org) => ($"Sign everyone out of {org}?", "Everybody but you has to sign in again. What they wrote but didn’t send may be lost.", "Sign everyone out");
    public static (string Title, string Text, string Yes) Remove(string name, string org) => ($"Remove {name} from {org}?", $"{name} is signed out everywhere and loses {org}’s chats and silicons. What {name} made stays. Beetle tells {name} that they’re no longer in {org}, but not why, so a word from you helps.", $"Remove {name}");
    public static string NotIn(string org) => $"This person isn’t in {org} any more.";
    public static string YouSee(string org) => $"You see the people in your teams, and who runs {org}.";
    /// <summary>Under the field for another handle.</summary>
    public static string Rehandled(string name, string was, string now, string org) => now == was ? $"Now c:{was}.{org}. People who know it have to be told of a new one." : $"{name}’s id becomes c:{(now.Length == 0 ? "…" : now)}.{org}. People who know the old one have to be told.";
}

/// <summary>Ending sign-ins: on somebody's own page, and where all of them are.</summary>
public static class SignOuts
{
    private static string At(string uuid) => $"/api/org/members/{uuid.Enc()}/sign-ins";
    public static async Task<Did> One(Hub hub, Who who, SignedIn i) { await hub.Api.Delete($"{At(who.Uuid!)}/{i.Id.Enc()}", J.Obj()); return new($"{who.Name} is signed out there."); }
    public static async Task<Did> All(Hub hub, Who who) { await hub.Api.Delete(At(who.Uuid!), J.Obj()); return new($"{who.Name} is signed out everywhere."); }
    public static async Task<Did> Everyone(Hub hub) { await hub.Api.Delete("/api/org/sign-ins", J.Obj()); return new("Everybody else is signed out."); }
}

/// <summary>
/// Somebody's page in the settings of an organization: what they are, which silicons and rights they have and where those come
/// from, and where they are signed in. What can't be put back with a press, or gives much, is asked about first; that is the page's.
/// </summary>
public sealed class OnePerson : IDisposable
{
    private readonly Hub _hub;
    private readonly string _at;
    public OrgRead Read { get; }

    public OnePerson(Hub hub, string uuid)
    {
        (_hub, _at) = (hub, $"/api/org/members/{uuid.Enc()}");
        Read = new(hub, new("who", _at), new("org", "/api/org"), new("teams", "/api/org/teams"), new("own", "/api/org/silicons"));
    }
    public void Dispose() => Read.Dispose();

    private MyOrg Org => _hub.Repo.Me!.Org!;
    private Can Can => _hub.Repo.Me!.Can;
    private bool Owner => Org.Role == "owner";
    public Person Who => new(Read["who"]);
    public List<Team> Teams => Team.All(Read["teams"]);

    /// <summary>An admin looks after members, and after other admins only with "manages admins". Nobody changes an owner here.</summary>
    public bool MayRole => Who is { Me: false, Member.Role: not "owner" } && (Owner || Org.ManageAdmins) && ByTeam is null;
    private bool MayRun => Who is { Me: false, Member.Role: not "owner" } w && Can.Settings && (w.Member.Role == "member" || Owner || Org.ManageAdmins);
    /// <summary>Another handle, or out of the organization.</summary>
    public bool MayChange => MayRun;
    public bool MayTeams => OneTeam.MayAll(_hub.Repo.Me!, Read["org"]) && Teams.Any(t => !t.AdminTeam);
    /// <summary>Whether they can make others admins is for owners to say.</summary>
    public bool MayLetManage => Owner && Who.Member.Role == "admin" && ByTeam is null;
    /// <summary>They are an admin by a team in which everyone is: that isn't changed here.</summary>
    public Team? ByTeam => Who.Member.Role != "admin" ? null : Teams.FirstOrDefault(t => t.AdminTeam && Who.Member.Teams.Any(x => x.Id == t.Id));

    private List<OrgSilicon> Mine => [.. OrgSilicon.All(Read["own"]).Where(s => s.Spec.Can.Manage)];
    /// <summary>Those this person could let them use.</summary>
    public List<SiliconSpec> Free { get { var has = Who.Silicons.Select(s => s.Handle).ToHashSet(); return [.. Mine.Select(s => s.Spec).Where(s => !has.Contains(s.Handle))]; } }
    public bool MayTakeBack(UsesOne s) => s.Why == "person" && Mine.Any(m => m.Spec.Handle == s.Handle);
    /// <summary>It comes to them by everyone or a team: that is changed for all of those.</summary>
    public bool MayLook(UsesOne s) => (s.Why == "everyone" || s.Why?.StartsWith("team:", StringComparison.Ordinal) == true) && Mine.Any(m => m.Spec.Handle == s.Handle);

    private async Task<Did> Change(J body, string said = "Saved.") { Read.Set("who", Read["who"].Merge(await _hub.Api.Patch(_at, body))); return new(said); }
    public Task<Did> Role(bool admin) => Change(J.Obj(("admin", admin)), $"{Who.Name} is {(admin ? "an admin" : "a member")} now.");
    public Task<Did> LetManage(bool on) => Change(J.Obj(("manage_admins", on)));
    public Task<Did> InTeams(IReadOnlyList<string> teams) => Change(J.Obj(("teams", J.Texts(teams))));
    public Task<Did> Rehandle(string handle) => Change(J.Obj(("handle", handle)), $"{Who.Name} is {handle}.{Org.Id} now.");

    private void Took(J got) => Read.Set("who", Read["who"].With("silicons", got["silicons"]));
    public async Task<Did> LetUse(IReadOnlyList<string> handles)
    {
        var names = Mine.Where(s => handles.Contains(s.Spec.Handle)).Select(s => s.Spec.Name).ToList();
        foreach (var h in handles) Took(await _hub.Api.Put($"{_at}/silicons/{h.Enc()}", J.Obj()));
        return new($"{Who.Name} can use {Words.Listed(names)} now.");
    }
    public async Task<Did> TakeBack(UsesOne s)
    {
        Took(await _hub.Api.Delete($"{_at}/silicons/{s.Handle.Enc()}", J.Obj()));
        return new($"{Who.Name} can’t use {s.Name} any more.", async () => Took(await _hub.Api.Put($"{_at}/silicons/{s.Handle.Enc()}", J.Obj())));
    }
    public async Task<Did> Remove()
    {
        var name = Who.Name;
        await _hub.Api.Delete(_at, J.Obj());
        return new($"{name} isn’t in {Org.Name} any more.");
    }
}
