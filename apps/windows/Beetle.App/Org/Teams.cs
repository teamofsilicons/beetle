namespace Beetle.App.Org;

/// <summary>An organization's teams.</summary>
public sealed class TeamsPart : OrgPart
{
    private readonly OrgRead _read;

    public TeamsPart() : base("Teams") { _read = new(Hub, Teams, TheOrg, Members); Shows(_read, Draw); }
    public override void Dispose() { base.Dispose(); _read.Dispose(); }

    private FrameworkElement Draw()
    {
        var teams = Team.All(_read["teams"]);
        var may = OneTeam.MayAll(Hub.Repo.Me!, _read["org"]);
        return Col(0, OrgBits.Top(Words.Count(teams.Count, "team"), may ? OrgBits.Act("New team", () => { TeamSheet.New(Hub, Member.All(_read["members"]), t => Here.Shell.Go("org/teams/" + t.Id)); return Task.CompletedTask; }, "plus").Id("new-team") : null),
            teams.Count == 0 ? Small(OrgWords.NoTeams(Can.Teams)).Pad(4, 0) : Card([.. teams.Select(t => (UIElement)ListRow(t.Name, t.About, null, OrgBits.TeamFace(34), Row(10, OrgBits.End(OrgWords.People(t.Members.Count), t.AdminTeam ? "Admins" : null), Icon("caret-right", 14, Skin.Faint)), () => Here.Shell.Go("org/teams/" + t.Id))
                .Called($"{t.Name}, {OrgWords.People(t.Members.Count)}").Id("team:" + t.Id))]).Id("teams"),
            Org.Role != "owner" ? null : Section(""),
            Org.Role != "owner" ? null : Card(ListRow("Admins can manage teams", "Off: only owners make and change teams. Who looks after a team still decides who is in it.", null, null,
                Toggle(_read["org"]["admins_manage_teams"].Flag != false, on => Try(async () => { _read.Set("org", await OneTeam.ByAdmins(Hub, on)); return new("Saved."); }), "Admins can manage teams").Changes().Id("admins-teams"))));
    }
}

/// <summary>One of them: who is in it and who looks after it, the silicons it can use, and what it may do with the Home (Core/Org/OneTeam.cs).</summary>
public sealed class TeamPart : OrgPart
{
    private readonly OneTeam _m;

    public TeamPart(string id) : base("Teams") { _m = new(Hub, id); Shows(_m.Read, Draw); }
    public override void Dispose() { base.Dispose(); _m.Dispose(); }

    private FrameworkElement Draw()
    {
        if (_m.Team is not { } team) return OrgView.Shut("That team isn’t there any more.", "users-three");
        var (org, people) = (Org, _m.People);
        var top = Row(18, OrgBits.TeamFace(72).Top(), Col(2, Text(team.Name, 22, null, FontWeights.SemiBold).Id("team-name"), team.About.Length == 0 ? null : Small(team.About), team.AdminTeam ? Small($"Everyone in it is an admin of {org.Name}.") : null).Grow().At(v: VerticalAlignment.Center),
            _m.MayName ? Btn("Change", Kind.Second, null, () => TeamSheet.Change(_m, team)).Changes().Id("team-change") : null,
            _m.May && Can.Invite ? Btn("Invite", Kind.Second, "user-plus", () => Here.Do(async () => { if (await InviteBox.Ask(Hub, team.Id) > 0) await _m.Read.Again(); })).Changes().Id("team-invite") : null).Breaks(190).Pad(0, 14, 0, 0);
        var its = _m.Its;
        return Col(0, top,
            OrgBits.Top(OrgWords.People(team.Members.Count), _m.May ? OrgBits.Act("Add or remove", () => Who(team), "plus").Id("team-people") : null),
            people.Count == 0 ? Small("Nobody is in it yet.").Pad(4, 0) : Card([.. people.Select(p => One(team, p))]).Id("team-list"), _m.May ? OrgBits.Foot(OrgWords.AboutTeamAdmins) : null,
            OrgBits.Top("Silicons", _m.MaySilicons ? OrgBits.Act("Change", () => Uses(org, team), null, Kind.Second, "Change its silicons").Id("team-silicons") : null),
            its.Count == 0 ? null : Card([.. its.Select(s => (UIElement)ListRow(s.Name, s.Description, null, new Avatar(s.Who, 32), null, () => { if (s.Can.Manage) Here.Shell.Go($"silicon/{s.Handle}/who"); else Here.Shell.OpenChat("s:" + s.Handle); }).Id("team-uses:" + s.Handle))]),
            OrgBits.Foot(OrgWords.TeamsSilicons(org.Name, its.Count > 0)),
            _m.Rights || team.Rights.Count > 0 ? OrgBits.Top("Rights to the Home", _m.Rights ? OrgBits.More("All rights", "org/home") : null) : null,
            _m.Rights ? Card([.. HomeRight.All.Select(r => (UIElement)ListRow(r.Title, r.About, null, null, team.AdminTeam ? Small("As admins", Skin.Second, false) : Toggle(_m.Has(r), on => Try(() => _m.Give(r, on)), r.Title).Changes().Id("team-right:" + r.Id)))])
                : team.Rights.Count > 0 ? Small($"{Words.Listed([.. HomeRight.All.Where(_m.Has).Select(r => r.Title)])}.").Pad(4, 0) : null,
            _m.MayName ? Section("") : null, _m.MayName ? Card(OrgBits.Way("Delete team", "trash", () => Here.Do(() => Delete(org, team)), "team-delete", null, true)) : null);
    }

    private UIElement One(Team team, Member p)
    {
        var runs = team.Admins.Contains(p.Uuid);
        var who = Tap(Row(12, new Avatar(p.Who, 32), Col(1, Text(p.Name, 14.5), Small(string.Join(" · ", new[] { AccountMenu.Bare(p.Id), p.Runs ? MyOrg.Word(p.Role) : null }.OfType<string>()))).Grow().At(v: VerticalAlignment.Center)).Pad(6, 4), () => Here.Shell.Go("org/members/" + p.Uuid)).Called(p.Name).Id("in-team:" + p.Uuid);
        return Row(8, who.Grow(), _m.May ? Choice([("", "Member"), ("admin", "Team admin")], runs ? "admin" : "", v => Try(() => _m.LooksAfter(p, v == "admin"))).Called($"What {p.Name} is in {team.Name}").Changes().Id("is:" + p.Uuid) : runs ? Small("Team admin", Skin.Second, false) : null,
            _m.May ? IconBtn("x", $"Take {p.Name} out of {team.Name}", () => Try(() => _m.TakeOut(p)), 30, Skin.Soft).Changes().Id("out-of-team:" + p.Uuid) : null).Pad(8, 4, 8, 4);
    }

    private async Task<Did> Who(Team team)
    {
        var had = new Chosen([], team.Members);
        return await PickSheet.Who($"Who is in {team.Name}?", [], _m.Everybody, had) is { } to ? await _m.Is(to.People) : Did.Nothing;
    }
    private async Task<Did> Uses(MyOrg org, Team team)
    {
        var all = _m.Mine.ToDictionary(s => s.Spec.Handle);
        return await PickSheet.Of($"What can {team.Name} use?", new Pick(Pick.Rows(_m.Mine.Select(s => s.Spec), s => _m.ForAll(all[s.Handle]) ? $"For everyone in {org.Name}" : null), team.Silicons), x => x.Of("silicons")) is { } some ? await _m.CanUse(some) : Did.Nothing;
    }
    private async Task Delete(MyOrg org, Team team)
    {
        if (!await OrgBits.Sure(OrgWords.DeleteTeam(team.Name, org.Name, _m.Alone), true)) return;
        OrgBits.Done(await _m.Delete());
        Here.Shell.Go("org/teams");
    }
}

/// <summary>A team's name, what it is for and, for a new one, who is in it.</summary>
public static class TeamSheet
{
    public static void New(Hub hub, List<Member> people, Action<Team> made)
    {
        var chosen = Chosen.Nobody;
        var who = Small("Nobody yet.").Read();
        var choose = OrgBits.Act("Choose people", async () =>
        {
            if (await PickSheet.Who("Who is in it?", [], people, chosen) is not { } to) return;
            chosen = to;
            who.Text = chosen.Empty ? "Nobody yet." : Words.Listed(chosen.Names([], people));
        }, "plus").Left().Id("team-choose");
        Ask("New team", "", "", "Make team", Col(6, Small("People"), who, choose), async (name, about) => made(await OneTeam.Make(hub, name, about, chosen.People)));
    }

    public static void Change(OneTeam m, Team team) => Ask($"Change {team.Name}", team.Name, team.About, "Save", null, async (name, about) => OrgBits.Done(await m.Call(name, about)));

    private static void Ask(string title, string name, string about, string yes, FrameworkElement? more, Func<string, string, Task> done)
    {
        var n = new Box { Hint = "Design", Text = name, MaxLength = 60 }.Called("Name").Id("team-called");
        var a = new Box { Hint = "How it looks and reads.", Text = about, MaxLength = 200 }.Called("What it is for").Id("team-about");
        ISheet s = null!;
        var go = Btn(yes, Kind.Primary).Id("team-save");
        go.IsEnabled = !name.IsBlank();
        n.Changes(v => go.IsEnabled = !v.IsBlank());
        go.Does(async () => { await done(n.Text, a.Text); s.Close(); });
        void Go(string _) { if (go.IsEnabled) go.RaiseEvent(new RoutedEventArgs(System.Windows.Controls.Primitives.ButtonBase.ClickEvent)); }
        n.Done(Go);
        a.Done(Go);
        s = Here.Shell.Sheet(title, Col(14, Col(5, Small("Name"), n), Col(5, Small("What it is for"), a, Small("You can leave this empty.")), more, Row(8, Btn("Cancel", Kind.Second, null, () => s.Close()), go).Right()), 440);
        n.Later(() => { n.Focus(); n.SelectAll(); }, DispatcherPriority.Input);
    }
}
