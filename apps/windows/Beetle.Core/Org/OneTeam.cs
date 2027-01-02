namespace Beetle.Core.Org;

public static partial class OrgWords
{
    public const string AboutTeamAdmins = "A team admin decides who is in the team, can invite people into it and make silicons, and sees when its people were here.";
    public static string NoTeams(bool may) => may ? "No teams yet. With a team you can give a silicon, or a right, to several people at once." : "You’re in no team.";
    /// <param name="alone">The silicons that are for this team and nobody else.</param>
    public static (string Title, string Text, string Yes) DeleteTeam(string team, string org, IReadOnlyList<string> alone) => ($"Delete {team}?",
        $"Its people stay in {org}, and lose what they had only by this team.{(alone.Count == 0 ? "" : $"\n\n{(alone.Count == 1 ? $"{alone[0]} is" : $"{alone.Count} silicons are")} only for this team. After this, only owners and admins can use {(alone.Count == 1 ? "it" : "them")}.")}", "Delete team");
    public static string TeamsSilicons(string org, bool some) => some ? $"And every silicon that is for everyone in {org}." : $"The silicons that are for everyone in {org}, and no others.";
}

/// <summary>
/// A team's page in the settings of an organization: who is in it and who looks after it, the silicons it can use, and what it
/// may do with the Home. Who looks after a team changes who is in it, and nothing else.
/// </summary>
public sealed class OneTeam : IDisposable
{
    private readonly Hub _hub;
    private readonly string _id, _at;
    public OrgRead Read { get; }

    public OneTeam(Hub hub, string id)
    {
        (_hub, _id, _at) = (hub, id, $"/api/org/teams/{id.Enc()}");
        Read = new(hub, new("teams", "/api/org/teams"), new("org", "/api/org"), new("members", "/api/org/members"), new("own", "/api/org/silicons"));
    }
    public void Dispose() => Read.Dispose();

    /// <summary>Whether somebody makes, names and deletes teams. Owners can keep that to themselves.</summary>
    /// <param name="me">This person.</param>
    /// <param name="org">What <c>/api/org</c> said.</param>
    public static bool MayAll(Me me, J org) => me.Can.Teams && (me.Org?.Role == "owner" || org["admins_manage_teams"].Flag != false);
    public static async Task<Team> Make(Hub hub, string name, string about, IReadOnlyList<string> people) =>
        new(await hub.Api.Post("/api/org/teams", J.Obj(("name", name.Trim()), ("description", about.Trim()), ("members", J.Texts(people)))));

    /// <summary>Whether admins manage teams too: for owners to say. Answers what <c>/api/org</c> says then.</summary>
    public static Task<J> ByAdmins(Hub hub, bool on) => hub.Api.Patch("/api/org", J.Obj(("admins_manage_teams", on)));

    private Me Me => _hub.Repo.Me!;
    private MyOrg Org => Me.Org!;
    /// <summary>Null: it isn't there any more.</summary>
    public Team? Team => Team.All(Read["teams"]).FirstOrDefault(t => t.Id == _id);
    public bool May => MayAll(Me, Read["org"]) || Me.Can.TeamAdmin.Contains(_id);
    public bool MayName => MayAll(Me, Read["org"]);
    public List<Member> Everybody => Member.All(Read["members"]);
    /// <summary>Who is in it, those who look after it first.</summary>
    public List<Member> People => Team is not { } t ? [] : [.. Everybody.Where(m => t.Members.Contains(m.Uuid)).OrderBy(m => !t.Admins.Contains(m.Uuid)).ThenBy(m => m.Name, StringComparer.CurrentCultureIgnoreCase)];

    private async Task Change(J body)
    {
        var got = await _hub.Api.Patch(_at, body);
        Read.Set("teams", Read["teams"].With("teams", J.Arr(Read["teams"]["teams"].Items.Select(t => t.S("id") == _id ? got : t))));
    }
    public async Task<Did> Call(string name, string about) { await Change(J.Obj(("name", name.Trim()), ("description", about.Trim()))); return new("Saved."); }
    /// <summary>Who is in it from now on. Somebody who was in it and isn't seen by this person stays.</summary>
    public async Task<Did> Is(IReadOnlyList<string> people)
    {
        var had = Team?.Members ?? [];
        var seen = Everybody.Select(m => m.Uuid).ToHashSet();
        List<string> plus = [.. people.Where(p => !had.Contains(p))], minus = [.. had.Where(p => seen.Contains(p) && !people.Contains(p))];
        if (plus.Count + minus.Count == 0) return Did.Nothing;
        await Change(J.Obj(("add", J.Texts(plus)), ("remove", J.Texts(minus))));
        return new("Saved.");
    }
    public async Task<Did> TakeOut(Member m)
    {
        var (team, ran) = (Team!.Name, Team.Admins.Contains(m.Uuid));
        await Change(J.Obj(("remove", J.Texts([m.Uuid]))));
        return new($"{m.Name} isn’t in {team} any more.", async () => { await Change(J.Obj(("add", J.Texts([m.Uuid])))); if (ran) await LooksAfter(m, true); });
    }
    public async Task<Did> LooksAfter(Member m, bool on)
    {
        var t = Team!;
        await Change(J.Obj(("admins", J.Texts(on ? [.. t.Admins.Where(a => a != m.Uuid), m.Uuid] : t.Admins.Where(a => a != m.Uuid)))));
        return new(on ? $"{m.Name} looks after {t.Name} now." : "Saved.");
    }

    // ---------- its silicons ----------

    private List<OrgSilicon> Silicons => OrgSilicon.All(Read["own"]);
    /// <summary>One that is for everyone needs no team.</summary>
    public bool ForAll(OrgSilicon s) => s.Use.Way == "everyone" || s.Use.Way is null && Read["org"]["settings"].Said("use") == "everyone";
    /// <summary>The ones it was chosen for.</summary>
    public List<SiliconSpec> Its => [.. Silicons.Where(s => Team?.Silicons.Contains(s.Spec.Handle) == true).Select(s => s.Spec)];
    /// <summary>Those whose use this person decides.</summary>
    public List<OrgSilicon> Mine => [.. Silicons.Where(s => s.Spec.Can.Manage)];
    public bool MaySilicons => Mine.Any(s => !ForAll(s));
    public async Task<Did> CanUse(IReadOnlyList<string> handles)
    {
        var had = Team!.Silicons;
        var some = Mine.Where(s => !ForAll(s) && handles.Contains(s.Spec.Handle) != had.Contains(s.Spec.Handle)).Select(s => s.Spec.Handle).ToList();
        foreach (var h in some)
        {
            // Read just before: somebody else may have chosen something meanwhile, and that stays.
            var at = $"/api/silicons/{h.Enc()}/who";
            var who = new Use((await _hub.Api.Get(at))["use"]).Who;
            _hub.Org.Keep(at, await _hub.Api.Put(at, J.Obj(("use", Use.Only(new([.. who.Teams.Where(t => t != _id), .. handles.Contains(h) ? new[] { _id } : []], who.People)).Json))));
        }
        await Read.Again();
        return some.Count == 0 ? Did.Nothing : new("Saved.");
    }

    // ---------- its rights ----------

    /// <summary>They see and give the rights to the Home.</summary>
    public bool Rights => Read["org"]["settings"]["rights"].IsObject;
    public bool Has(HomeRight r) => Rights ? new Chosen(Read["org"]["settings"]["rights"][r.Id]).Teams.Contains(_id) : Team?.Rights.Contains(r.Id) == true;
    public async Task<Did> Give(HomeRight r, bool on)
    {
        var was = new Chosen(Read["org"]["settings"]["rights"][r.Id]);
        var to = new Chosen([.. was.Teams.Where(t => t != _id), .. on ? new[] { _id } : []], was.People);
        var got = await _hub.Api.Patch("/api/org/settings", J.Obj(("rights", J.Obj((r.Id, to.Json)))));
        Read.Set("org", Read["org"].With("settings", got["settings"]));
        return new("Saved.");
    }

    // ---------- the end of it ----------

    /// <summary>The silicons that only this team can use.</summary>
    public List<string> Alone => [.. Silicons.Where(s => s.Use.Way == "chosen" && s.Use.Who is { People.Count: 0, Teams: [var one] } && one == _id).Select(s => s.Spec.Name)];
    public async Task<Did> Delete()
    {
        var name = Team!.Name;
        await _hub.Api.Delete(_at, J.Obj());
        return new($"{name} is gone.");
    }
}
