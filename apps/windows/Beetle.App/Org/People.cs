namespace Beetle.App.Org;

/// <summary>Everybody in an organization whom this person may see, found by name, role and team. Each leads to their own page.</summary>
public sealed class MembersPart : OrgPart
{
    private readonly OrgRead _read;
    private readonly Border _team = new();
    private string _teams = "";
    private MembersLook Look => Hub.Org.Members;

    public MembersPart() : base("Members")
    {
        _read = new(Hub, Members, Teams);
        var find = new Box { Hint = "Find somebody", Text = Look.Find, Tag = "find" }.Id("members-find");
        find.Changes(v => { Look.Find = v; Anew(); });
        Shows(_read, Draw, top: Fill(new Wrap { Gap = 8 }, [find.Wide(220), Choice(MembersLook.Roles, Look.Role, v => { Look.Role = v; Anew(); }).Called("Role").Id("members-role"), _team,
            Can.Invite ? Btn("Invite", Kind.Primary, "user-plus", () => Here.Do(async () => { if (await InviteBox.Ask(Hub, Look.Team.OrNull()) > 0) await _read.Again(); })).Changes().Id("org-invite") : null]).Pad(0, 14, 0, 0));
    }
    public override void Dispose() { base.Dispose(); _read.Dispose(); }

    private void Anew() { Look.Shown = MembersLook.More; Show(); }

    private FrameworkElement Draw()
    {
        var teams = Team.All(_read["teams"]);
        // The choice of a team stays as it is under somebody's hand, unless there are others now.
        if (string.Join('\n', teams.Select(t => t.Id + t.Name)) is var now && now != _teams)
        {
            _teams = now;
            if (teams.All(t => t.Id != Look.Team)) Look.Team = "";
            _team.Child = teams.Count == 0 ? null : Choice([("", "All teams"), .. teams.Select(t => (t.Id, t.Name))], Look.Team, v => { Look.Team = v; Anew(); }).AtMost(210).Called("Team").Id("members-team");
            _team.Show(teams.Count > 0);
        }
        var (all, every) = (Member.All(_read["members"]), _read["members"]["all"].Flag != false);
        var found = Look.Of(all);
        List<UIElement> rows = [.. found.Take(Look.Shown).Select(One)];
        if (found.Count > Look.Shown) rows.Add(ListRow($"{found.Count - Look.Shown} more", null, null, null, Icon("caret-down", 14, Skin.Faint), () => { Look.Shown += MembersLook.More; Show(); }).Id("members-more"));
        return Col(0, OrgBits.Top(Look.Head(found.Count, all.Count, every)).Id("members-head").Read(), rows.Count == 0 ? Small("Nobody like that.").Pad(4, 0).Id("members-none") : Card([.. rows]).Id("members"), every ? null : OrgBits.Foot(OrgWords.YouSee(Org.Name)));
    }

    private UIElement One(Member m)
    {
        var (me, about) = (m.Uuid == Hub.Repo.Me?.Account?.Uuid, string.Join(" · ", new[] { AccountMenu.Bare(m.Id), string.Join(", ", m.Teams.Select(t => t.Name)) }.Where(x => x.Length > 0)));
        var end = m.Runs ? OrgBits.End(MyOrg.Word(m.Role)!, m.LastShort) : m.LastShort.Length == 0 ? null : Tiny(m.LastShort);
        return ListRow(me ? $"{m.Name} (you)" : m.Name, about, null, new Avatar(m.Who, 34) { Dot = m.Here ? Skin.Good : null }, Row(10, end, Icon("caret-right", 14, Skin.Faint)), () => Here.Shell.Go("org/members/" + m.Uuid))
            .Called(string.Join(", ", new[] { m.Name, me ? "you" : null, m.Runs ? MyOrg.Word(m.Role) : null, about, m.Last.OrNull() }.OfType<string>())).Id("member:" + m.Uuid);
    }
}

/// <summary>A place somebody is signed in to Beetle: the same row on their own page and where all of them are.</summary>
public static class SignedInRow
{
    public static UIElement Of(Hub hub, Who who, SignedIn i, bool mayEnd, Func<Task> then) => ListRow(i.Name, i.About, i.Icon, null, !mayEnd ? null : OrgBits.Act("Sign out", async () =>
    {
        var did = await SignOuts.One(hub, who, i);
        await then();
        return did;
    }, null, Kind.Second, $"Sign {who.Name} out there").Id("out:" + i.Id)).Id("signed-in:" + i.Id);

    /// <summary>On all of their devices at once. It is asked first.</summary>
    public static Press Everywhere(Hub hub, string org, Who who, Func<Task> then) => OrgBits.Act("Sign out everywhere", async () =>
    {
        if (!await OrgBits.Sure(OrgWords.SignOutAll(who.Name, org), true)) return Did.Nothing;
        var did = await SignOuts.All(hub, who);
        await then();
        return did;
    }, null, Kind.Quiet, $"Sign {who.Name} out everywhere").Id("out-all:" + who.Uuid);
}

/// <summary>One of them: what they are, the silicons and rights they have and where those come from, when they were here, and where they are signed in (Core/Org/OnePerson.cs).</summary>
public sealed class PersonPart : OrgPart
{
    private readonly OnePerson _m;

    public PersonPart(string uuid) : base("Members") { _m = new(Hub, uuid); Shows(_m.Read, Draw, OrgWords.NotIn(Org.Name)); }
    public override void Dispose() { base.Dispose(); _m.Dispose(); }

    private FrameworkElement Draw()
    {
        var (org, p, teams) = (Org, _m.Who, _m.Teams);
        var m = p.Member;
        var top = Row(18, new Avatar(m.Who, 72) { Dot = m.Here ? Skin.Good : null }.Top(), Col(2, Text(m.Name, 22, null, FontWeights.SemiBold).Id("person-name"), Small(string.Join(" · ", new[] { AccountMenu.Bare(m.Id), m.Joined is { } t ? $"joined {t.ToLocalTime():d MMMM yyyy}" : null }.OfType<string>())), m.Last.Length == 0 ? null : Small(m.Last)).Grow().At(v: VerticalAlignment.Center),
            p.Me ? null : Btn("Message", Kind.Second, "chat-circle").Does(() => Write(m)).Id("write")).Pad(0, 14, 0, 0);
        var free = _m.Free;
        return Col(0, [top, Section("Role and teams"), Roles(org, p, teams),
            OrgBits.Top("Silicons", free.Count == 0 ? null : OrgBits.Act("Let them use another…", () => LetUse(free), "plus").Id("let-use")),
            p.Silicons.Count == 0 ? Small($"{(p.Me ? "You" : p.Name)} can’t use any yet.").Pad(4, 0) : Card([.. p.Silicons.Select(s => Uses(p, s, teams))]).Id("person-silicons"),
            p.HasRights ? OrgBits.Top("Rights to the Home", Can.Settings ? OrgBits.More("Change", "org/home") : null) : null,
            p.HasRights ? Card([.. HomeRight.All.Select(r => (UIElement)ListRow(r.Title, null, null, null, Small(OrgWords.RightBy(p.Right(r), teams), p.Right(r) is null ? Skin.Faint : Skin.Second, false).AtMost(210)).Id("has:" + r.Id))]) : null,
            .. Days(p), .. SignedIn(org, p), .. End(org, p)]);
    }

    private Border Roles(MyOrg org, Person p, List<Team> teams)
    {
        var m = p.Member;
        var role = _m.MayRole ? Choice([("member", "Member"), ("admin", "Admin")], m.Role, v => Try(() => Role(p, org, v == "admin"))).Called("Role").Changes().Id("person-role") : (UIElement)Small(MyOrg.Word(m.Role), Skin.Second, false).Id("person-is");
        return Card(ListRow("Role", _m.ByTeam is { } by ? $"By the team {by.Name}, where everyone is an admin." : m.Role == "owner" && org.Role == "owner" ? "Changed under Ownership." : null, null, null, role),
            _m.MayLetManage ? ListRow("Manages admins", "Can make others admins, and take it back.", null, null, Toggle(m.ManageAdmins, on => Try(() => _m.LetManage(on)), "Manages admins").Changes().Id("manage-admins")) : null,
            ListRow("Teams", m.Teams.Count == 0 ? "In no team." : string.Join(", ", m.Teams.Select(t => t.Admin ? $"{t.Name} (team admin)" : t.Name)), null, null, _m.MayTeams ? OrgBits.Act("Change", () => InTeams(p, teams), null, Kind.Second, "Change teams").Id("person-teams") : null));
    }

    private async Task<Did> Role(Person p, MyOrg org, bool admin)
    {
        if (admin == (p.Member.Role == "admin")) return Did.Nothing;
        return await OrgBits.Sure(admin ? OrgWords.MakeAdmin(p.Name, org.Name) : OrgWords.MakeMember(p.Name)) ? await _m.Role(admin) : Did.Nothing;
    }
    private async Task<Did> InTeams(Person p, List<Team> teams)
    {
        var had = new Chosen([.. p.Member.Teams.Select(t => t.Id)], []);
        return await PickSheet.Who($"{p.Name}’s teams", teams, [], had) is { } to && !to.Equals(had) ? await _m.InTeams(to.Teams) : Did.Nothing;
    }
    private async Task<Did> LetUse(List<SiliconSpec> free) =>
        await PickSheet.Of($"What else can {_m.Who.Name} use?", new Pick(Pick.Rows(free), []) { Min = 1 }, x => x.Of("silicons")) is { } some ? await _m.LetUse(some) : Did.Nothing;

    private UIElement Uses(Person p, UsesOne s, List<Team> teams) => ListRow(s.Name, OrgWords.Because(s.Why, teams), null, new Avatar(s.Who, 32),
        _m.MayTakeBack(s) ? OrgBits.Act("Take back", () => _m.TakeBack(s), null, Kind.Second, $"Take {s.Name} back from {p.Name}").Id("take-back:" + s.Handle)
        : _m.MayLook(s) ? OrgBits.Act("Change", () => { Here.Shell.Go($"silicon/{s.Handle}/who"); return Task.CompletedTask; }, null, Kind.Quiet, $"Change who can use {s.Name}").Id("who-uses:" + s.Handle) : null).Id("uses:" + s.Handle);

    private static IEnumerable<FrameworkElement?> Days(Person p) => p.Last30 is not { } a ? [] :
        [OrgBits.Top("Last 30 days", OrgBits.More("All", p.Me ? "settings/privacy" : "org/activity/" + p.Member.Uuid)), OrgBits.Numbers([($"{a.Days}", a.Days == 1 ? "day here" : "days here"), ($"{a.Much.Sent:N0}", a.Much.Sent == 1 ? "message to silicons" : "messages to silicons"), ($"{a.Much.Calls:N0}", a.Much.Calls == 1 ? "call" : "calls")])];

    private IEnumerable<FrameworkElement?> SignedIn(MyOrg org, Person p)
    {
        if (p.SignIns is not { } all) return [];
        var may = new SignedInPerson(p.Member.Who, p.Member.Role, p.MaySignOut, all);
        return [OrgBits.Top("Signed in on", p.MaySignOut && all.Count > 1 && !p.Me ? SignedInRow.Everywhere(Hub, org.Name, p.Member.Who, _m.Read.Again) : null),
            all.Count == 0 ? Small("Nowhere now.").Pad(4, 0) : Card([.. all.Select(i => SignedInRow.Of(Hub, p.Member.Who, i, may.MayEnd(i, Hub.Repo.Me?.Account?.Uuid), _m.Read.Again))]).Id("person-signed-in")];
    }

    private IEnumerable<FrameworkElement?> End(MyOrg org, Person p) =>
        p.Me ? [Section(""), Card(OrgBits.Way($"Leave {org.Name}", "sign-out", () => Here.Shell.Go("org/leave"), "person-leave"))]
        : !_m.MayChange ? [] : [Section(""), Card(OrgBits.Way("Change handle", "identification-card", () => Rename(org, p), "person-handle", $"Now {AccountMenu.Bare(p.Member.Id)}"), OrgBits.Way($"Remove from {org.Name}", "user-minus", () => Here.Do(() => Remove(org, p)), "person-remove", null, true))];

    private async Task Remove(MyOrg org, Person p)
    {
        if (!await OrgBits.Sure(OrgWords.Remove(p.Name, org.Name), true)) return;
        OrgBits.Done(await _m.Remove());
        Here.Shell.Go("org/members");
    }

    private void Rename(MyOrg org, Person p)
    {
        var was = p.Member.Handle;
        var (id, say) = (new IdAsk(), Small("").Read());
        id.Put(was);
        void Says() => say.Text = OrgWords.Rehandled(p.Name, was, id.Value, org.Id);
        id.Changed += Says;
        Says();
        var field = new IdField(id, "Handle", was, "new-handle", $".{org.Id}");
        ISheet s = null!;
        var go = Btn("Change", Kind.Primary).Id("rehandle");
        go.Does(async () =>
        {
            if (id.Value == was) { s.Close(); return; }
            if (!id.Ok) { field.Box.Focus(); return; }
            try { OrgBits.Done(await _m.Rehandle(id.Value)); s.Close(); } catch (ApiError e) when (e.Code == "handle_taken") { id.Refuse(e.Saying); field.Box.Focus(); }
        });
        field.Box.Done(_ => go.RaiseEvent(new RoutedEventArgs(System.Windows.Controls.Primitives.ButtonBase.ClickEvent)));
        s = Here.Shell.Sheet($"Change {p.Name}’s handle", Col(14, field, say, Row(8, Btn("Cancel", Kind.Second, null, () => s.Close()), go).Right()), 420);
        this.Later(() => { field.Box.Focus(); field.Box.SelectAll(); }, DispatcherPriority.Input);
    }

    private async Task Write(Member m)
    {
        var hub = Hub;
        var key = hub.Repo.Items.FirstOrDefault(i => !i.IsGroup && (i.AccountId == m.Id || i.Uuid == m.Uuid))?.Key ?? await hub.Repo.StartChat([m.Id], null);
        if (Here.Hub == hub) Here.Shell.OpenChat(key);
    }
}
