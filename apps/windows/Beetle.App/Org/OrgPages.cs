namespace Beetle.App.Org;

/// <summary>The first of an organization's parts in Settings: what it is, what waits for this person, its silicons, its Home, its last 30 days and its people, each with the way to all of it.</summary>
public sealed class OverviewPart : OrgPart
{
    private readonly OrgRead _read;
    private readonly HomeModel _home;

    public OverviewPart() : base("Overview")
    {
        var can = Can;
        _home = FootPanel.Of(Hub);
        _read = new(Hub, TheOrg, Members, can.Invite ? new("invites", "/api/org/invites") : null, can.Activity is "all" or "teams" ? new("activity", "/api/org/activity") : null, new("owners", "/api/org/owners", J.Obj()));
        Shows(_read, Draw);
        While(Hub.Repo, r => r.RailChanged += Redraw, r => r.RailChanged -= Redraw);
        While(Hub.Asks, a => a.Changed += Redraw, a => a.Changed -= Redraw);
        While(_home, h => h.Changed += Redraw, h => h.Changed -= Redraw);
        if (can.Home && _home.View is null) _ = _home.Load();
    }
    public override void Dispose() { base.Dispose(); _read.Dispose(); }

    private FrameworkElement Draw()
    {
        var (org, can) = (Org, Can);
        var me = Hub.Repo.Me!.Account!;
        var silicons = Hub.Repo.Items.Where(i => i.IsSilicon && Hub.Repo.Silicon(i.Handle ?? "")?.OrgId == org.Id).ToList();
        var people = Member.All(_read["members"]);
        var waits = Waits();
        var top = Row(18, AccountsHere.Mark(Hub.Repo.Space, 72).Top(), Col(3, Text(org.Name, 24, null, FontWeights.SemiBold), Small(OrgWords.Facts(org, _read["org"]["counts"])).Id("org-facts"), Small(OrgWords.YouAre(org, me.Id)).Id("org-you"),
            Fill(new Wrap { Gap = 8 }, [can.Invite ? Btn("Invite people", Kind.Second, "user-plus", () => Here.Do(async () => { if (await InviteBox.Ask(Hub) > 0) await _read.Again(); })).Changes().Id("org-invite") : null,
                can.Make || can.Ask ? Btn(can.Make ? "New silicon" : "Ask for a silicon", Kind.Primary, "sparkle", () => Here.Shell.Go("new")).Changes().Id("org-new") : null]).Pad(0, 11, 0, 0)).Grow()).Pad(0, 14, 0, 0);
        return Col(0, top,
            waits.Count == 0 ? null : Section("Waiting for you"), waits.Count == 0 ? null : Card([.. waits]).Id("org-waits"),
            OrgBits.Top("Silicons", OrgBits.More("All silicons", "org/silicons")),
            silicons.Count == 0 ? Small(OrgWords.NoneYet(org.Name, can.Make)).Pad(4, 0) : OrgBits.Faces(silicons.Take(8).Select(i => (i.Who, i.Name, i.Unfinished ? "Not finished" : OrgWords.State(i.State), (Brush?)null, (Action)(() => Here.Shell.OpenChat(i.Key)), "face:" + i.Key))),
            can.Home ? OrgBits.Top("Home", can.Settings ? OrgBits.More("Who can see it", "org/home") : null) : null, can.Home ? Home(can) : null, can.Home ? OrgBits.Foot(OrgWords.OneHome(org.Name)) : null,
            _read.Has("activity") ? Section(can.Activity == "teams" ? "Last 30 days, in the teams you look after" : "Last 30 days") : null, _read.Has("activity") ? Numbers(new OrgNumbers(_read["activity"])) : null,
            OrgBits.Top(_read["members"]["all"].Flag == false ? "People you see" : "People"),
            OrgBits.Faces(people.Take(8).Select(p => (p.Who, p.Uuid == me.Uuid ? "You" : p.Name, p.About, p.Here ? Skin.Good : (Brush?)null, (Action)(() => Here.Shell.Go("org/members/" + p.Uuid)), "face:" + p.Uuid))));
    }

    /// <summary>Who asks to come in, silicons that are asked for, an ownership that is offered.</summary>
    private List<UIElement> Waits()
    {
        var org = Org.Name;
        return [
            .. AsksIn.All(_read["invites"]).Select(a => (UIElement)ListRow($"{a.Who.Label} asks to join", a.Note is null ? When.Ago(a.At) : $"“{a.Note}”", null, new Avatar(a.Who, 32), null, () => Here.Shell.Go("org/invites")).Id("waits:" + a.Id)),
            .. Hub.Asks.Waiting.Where(a => a.Org is not null).Select(a => (UIElement)ListRow(a.Title, a.Says, null, new Avatar(a.Wish, 32), null, () => Asked.Look(a.Id)).Id("waits:" + a.Id)),
            .. Offer.All(_read["owners"]).Where(o => o.Mine).Select(o => (UIElement)ListRow($"{o.By.Label} offers you ownership of {org}", "You decide whether you take it.", null, new Avatar(o.By, 32), null, () => Here.Shell.Go("org/owners")).Id("waits:" + o.Id))];
    }

    private FrameworkElement Home(Can can)
    {
        var (title, about) = FootSay.InShort(_home.View);
        var rings = can.Usage && _home.View is { } v ? Row(6, [.. FootSay.Nearest([.. v.Providers.SelectMany(p => p.Accounts.Where(a => a.Connected).Select(a => (P: p, A: a)))], x => FootSay.Rings(x.A) is { Count: > 0 } r ? r.Min(y => y.Left) : null).Select(x => (UIElement)new UsageRings(x.P.Id, x.A))]) : null;
        return Card(ListRow(title, about, "house-simple", null, Row(12, rings, Icon("caret-right", 14, Skin.Faint)), () => Here.Shell.Go("home")).Id("org-home-row"));
    }

    private static Border Numbers(OrgNumbers n)
    {
        var row = Row(0);
        foreach (var (many, words) in n.Each)
            row.Children.Add(new Border { BorderBrush = Skin.Line, BorderThickness = new(row.Children.Count == 0 ? 0 : 1, 0, 0, 0), Padding = new(18, 13, 12, 14), Child = Col(0, Text($"{many:N0}", 23, null, FontWeights.SemiBold, false), Small(words)) }.Called($"{many:N0} {words}").Grow());
        return Round(row, Skin.White, 14, null, Skin.Line).Id("org-numbers");
    }
}

/// <summary>An organization's silicons: who each is for and who made it, those that were asked for, and those that can still come to Beetle.</summary>
public sealed class OrgSiliconsPart : OrgPart
{
    private readonly OrgSettings _m;

    public OrgSiliconsPart() : base("Silicons")
    {
        _m = new(Hub, new Need("all", "/api/org/silicons"));
        Shows(_m.Read, Draw);
        While(_m, m => { m.Changed += Redraw; m.Said += OrgBits.Said; }, m => { m.Changed -= Redraw; m.Said -= OrgBits.Said; });
        While(Hub.Repo, r => r.RailChanged += Redraw, r => r.RailChanged -= Redraw);
        While(Hub.Asks, a => a.Changed += Redraw, a => a.Changed -= Redraw);
    }
    public override void Dispose() { base.Dispose(); _m.Dispose(); }

    private string? StateOf(OrgSilicon s) => Hub.Repo.Items.FirstOrDefault(i => i.Handle == s.Spec.Handle)?.State ?? s.Spec.State;

    private FrameworkElement Draw()
    {
        var (org, can) = (Org, Can);
        var all = OrgSilicon.All(_m.Read["all"]);
        var mine = all.Where(s => s.Spec.Can.Manage && s.Spec.Deployed).ToList();
        bool Runs(OrgSilicon s) => StateOf(s) is "running" or "starting";
        Press? Every(string words, string what, List<OrgSilicon> some) => some.Count < 2 ? null : OrgBits.Act(words, async () =>
        {
            if (what == "pause" && !await Here.Shell.Confirm($"Pause all of {org.Name}’s silicons?", "They stop answering until you start them again. Nothing is lost.", "Pause all")) return;
            if (await OrgSiliconActs.Every(Hub, some.Select(s => s.Spec.Handle), what) is { } bad) Say.Line(bad.Saying);
            await _m.Read.Again();
        }, null, Kind.Quiet).Id("every-" + what);
        var asked = Hub.Asks.OfOrg;
        var elsewhere = Elsewhere.All(_m.Read["all"]);
        return Col(0,
            can.Settings ? Card(ListRow("New silicons are for", "Each one can be changed by itself. Owners and admins can always use all of them.", null, null,
                Choice([("everyone", OrgWords.EveryoneIn(org.Name)), ("chosen", OrgWords.OnlyWhoIChoose)], _m.Use ?? "everyone", v => _ = _m.NewAreFor(v)).AtMost(230).Called("New silicons are for").Changes().Id("new-are-for"))).Pad(0, 14, 0, 0) : null,
            asked.Count == 0 ? null : Section(can.Settings ? "Waiting for an answer" : "You asked for"), asked.Count == 0 ? null : Card([.. asked.Select(Ask)]).Id("org-asked"),
            OrgBits.Top("Silicons", Every("Start all", "resume", [.. mine.Where(s => !Runs(s))]), Every("Pause all", "pause", [.. mine.Where(Runs)]),
                can.Make || can.Ask ? OrgBits.Act(can.Make ? "New silicon" : "Ask for one", () => { Here.Shell.Go("new"); return Task.CompletedTask; }, "plus").Id("org-new") : null),
            all.Count == 0 ? Small(OrgWords.NoneYet(org.Name, can.Make)).Pad(4, 0) : Card([.. all.Select(s => One(s, can))]).Id("org-list"),
            OrgBits.Foot(OrgWords.OneHome(org.Name)),
            elsewhere.Count == 0 ? null : Section("Bring one to Beetle"),
            elsewhere.Count == 0 ? null : Card([.. elsewhere.Select(s => (UIElement)ListRow(s.Name, s.Id, null, new Avatar(s.Who, 34), OrgBits.Act("Bring", () => Bring(s), null, Kind.Second, $"Bring {s.Name} to Beetle").Id("bring:" + s.Uuid)))]),
            elsewhere.Count == 0 ? null : OrgBits.Foot($"{org.Name}’s silicons that run somewhere else."));
    }

    private FrameworkElement One(OrgSilicon s, Can can)
    {
        var (spec, manage) = (s.Spec, s.Spec.Can.Manage);
        // Who looks after one comes to who can use it; anybody else to the chat with it.
        void Open() { if (!spec.Deployed) Here.Shell.Go("new/" + spec.Handle); else if (manage) Here.Shell.Go($"silicon/{spec.Handle}/who"); else Here.Shell.OpenChat("s:" + spec.Handle); }
        var who = s.Who(can.Settings ? _m.Use : null);
        return ListRow(spec.Name, s.About(StateOf(s)), null, new Avatar(spec.Who, 34), Row(10, manage ? OrgBits.End(who, s.From) : null, Icon("caret-right", 14, Skin.Faint)), Open)
            .Called(string.Join(", ", new[] { spec.Name, s.About(StateOf(s)), manage ? $"for {who}" : null, manage ? s.From.OrNull() : null }.OfType<string>())).Id("org-silicon:" + spec.Handle);
    }

    private static UIElement Ask(SiliconAsk a) => a.ForMe ? ListRow(a.Title, a.Says, null, new Avatar(a.Wish, 34), null, () => Asked.Look(a.Id)).Id("asks:" + a.Id)
        : ListRow(a.Who.Label, a.MineWords, null, new Avatar(a.Who, 34), a.State == "made" ? null : Tiny(When.Short(a.At)), a is { State: "made", Handle: { } h } ? () => Here.Shell.OpenChat("s:" + h) : null).Id("asks:" + a.Id);

    private async Task Bring(Elsewhere s)
    {
        var (title, text, yes) = OrgWords.Bring(s.Name, Org.Name);
        if (!await Here.Shell.Confirm(title, text, yes)) return;
        var hub = Hub;
        var handle = await OrgSiliconActs.Bring(hub, s);
        if (Here.Hub == hub) Here.Shell.OpenChat("s:" + handle);
    }
}

/// <summary>An organization's Home and who may do what with it: four rights, each for teams and for single people.</summary>
public sealed class RightsPart : OrgPart
{
    private readonly OrgSettings _m;
    private readonly HomeModel _home;
    private readonly HashSet<string> _open = [];

    public RightsPart() : base("Home and usage")
    {
        _m = new(Hub);
        _home = FootPanel.Of(Hub);
        Shows(_m.Read, Draw);
        While(_m, m => { m.Changed += Redraw; m.Said += OrgBits.Said; }, m => { m.Changed -= Redraw; m.Said -= OrgBits.Said; });
        While(_home, h => h.Changed += Redraw, h => h.Changed -= Redraw);
        if (_home.View is null) _ = _home.Load();
    }
    public override void Dispose() { base.Dispose(); _m.Dispose(); }

    private FrameworkElement Draw()
    {
        var org = Org;
        var made = _home.View?.Providers.SelectMany(p => p.Accounts).Where(a => a.Connected).Select(a => a.Name).ToList() ?? [];
        var (teams, people) = (_m.Teams, _m.Members);
        return Col(0, Card(ListRow($"Open {org.Name}’s Home", made.Count == 0 ? "The model accounts its silicons think with, and what is left of them." : made.Count > 3 ? $"{string.Join(", ", made.Take(3))} and {made.Count - 3} more" : Words.Listed(made), "house-simple", null, null, () => Here.Shell.Go("home")).Id("open-home")).Pad(0, 14, 0, 0),
            OrgBits.Foot(OrgWords.OneHome(org.Name)), Section("Who can also"), Small(HomeRight.AlwaysCan).Pad(4, 0, 4, 8),
            Card([.. HomeRight.All.Select(r => (UIElement)Mark("right-" + r.Id, Right(r, teams, people)))]));
    }

    private FrameworkElement Right(HomeRight r, List<Team> teams, List<Member> people)
    {
        var (given, have) = (_m.Of(r), _m.Have(r));
        var some = given.Names(teams, people).Count > 0;
        async Task Give()
        {
            if (await PickSheet.Who(r.Asks, teams, people, given, m => m.Runs ? $"{MyOrg.Word(m.Role)}, always" : null, r.Id == "make" ? HomeRight.InYourName : null) is { } who && !who.Equals(given)) await _m.Give(r, who);
        }
        var on = _open.Contains(r.Id);
        var now = Tap(Row(6, Icon(on ? "caret-down" : "caret-right", 11, Skin.Soft), Small($"{OrgWords.People(have.Count)} now")).Left().Pad(6, 4), () => { if (!_open.Remove(r.Id)) _open.Add(r.Id); Show(); }, 7).Left().Called($"{r.Title}: {OrgWords.People(have.Count)} now").Id("have:" + r.Id);
        return Row(13, Icon(r.Icon, 19, Skin.Second).Top().Pad(0, 2, 0, 0), Col(0, Text(r.Title, 14.5), Small(r.About), PickSheet.Chips(given, teams, people, "Add", Give, who => _ = _m.Give(r, who)).Pad(0, 9, 0, 0),
            r.Id == "make" && some ? Small(HomeRight.InYourName).Pad(0, 8, 0, 0) : null, now.Pad(-6, 4, 0, 0),
            on ? Fill(new Wrap { Gap = 8 }, have.Select(h => (UIElement)Row(7, new Avatar(h.Who.Who, 20), Text(h.Who.Name, 13.5, null, null, false).AtMost(130), Tiny(h.Why)).Wide(226))).Pad(2, 6, 0, 2) : null).Grow()).Pad(14, 12, 14, 11).Id("right:" + r.Id);
    }
}
