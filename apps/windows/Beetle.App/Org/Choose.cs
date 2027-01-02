namespace Beetle.App.Org;

/// <summary>The first choice: a Beetle of one's own, or one shared with a team. Nothing is made for anybody before.</summary>
public sealed class ChoosePage : BeginPage
{
    private readonly Border _waits = new(), _wrong = new();
    private bool _busy;
    public override double Wide => 720;

    protected override void Open()
    {
        On.Named("How will you use Beetle?");
        Box.Child = Col(0, _waits,
            Row(16, Way("individual", "Individual", "A Home and silicons of your own.", "user", () => Here.Repo.Begin("individual")).Grow(),
                Way("organization", "Organization", "One Home and silicons shared with your team.", "buildings", async () => { await Here.Accounts.Read(); On.Go(Here.Accounts.HasOrgs ? "start/org" : "org/new"); }).Grow()),
            Small("You can add the other at any time.").Middle().Pad(0, 18, 0, 0), _wrong);
        Here.Accounts.Changed += Waits;
        Waits();
        _ = Here.Accounts.Read();
    }
    public override void Gone() => Here.Accounts.Changed -= Waits;

    private DeviceList? _drawn;
    private void Waits()
    {
        if (_drawn == Here.Accounts.Device) return;
        _drawn = Here.Accounts.Device;
        var all = _drawn.Invites;
        _waits.Swap(all.Count == 0 ? new Border() : OrgParts.Invites(all, i => On.Go($"org/invite/{i.Id.Enc()}")).Pad(0, 0, 0, 22));
    }

    private Press Way(string id, string name, string text, string icon, Func<Task> go)
    {
        var mark = new Border { Child = Icon(icon, 28), Height = 30, HorizontalAlignment = HorizontalAlignment.Left };
        var b = new Press
        {
            Background = Skin.White, BorderBrush = Skin.LineStrong, BorderThickness = new(1), Radius = new(20), Padding = new(26, 26, 26, 28), HorizontalContentAlignment = HorizontalAlignment.Stretch, VerticalContentAlignment = VerticalAlignment.Top,
            Content = Col(4, mark.Pad(0, 0, 0, 14), Text(name, 20, null, FontWeights.SemiBold), Text(text, 15, Skin.Second)),
        }.Called($"{name}. {text}").Id("way-" + id);
        b.Click += async (_, _) =>
        {
            if (_busy) return;
            (_busy, _wrong.Child, mark.Child) = (true, null, new Dots(Skin.Ink, 7).Left());
            try { await go(); } catch (ApiError e) { _wrong.Child = OrgParts.Failed(e).Pad(0, 18, 0, 0); }
            (_busy, mark.Child) = (false, Icon(icon, 28));
        };
        return b;
    }
}

/// <summary>Which organization to open: one that is signed in here, one that only needs a sign-in, or one that waits for an answer.</summary>
public sealed class OrgsPage : BeginPage
{
    protected override void Open()
    {
        On.Named("Your organizations");
        On.Back(() => { if (On.Closable) On.Close(); else On.Go("start"); });
        On.Foot(Btn("Make a new organization", Kind.Second, "plus", () => On.Go("org/new")).Id("org-new"));
        if (Here.Accounts.HasOrgs) Draw(); else Box.Child = Row(10, new Dots(), Small("Looking for your organizations…"));
        Read();
    }

    private async void Read()
    {
        var own = Here.Accounts.Individual;
        try
        {
            // Asked outright: a sign-in from before organizations is refused here, and can be renewed.
            if (own is not null) await own.Api.Get("/api/orgs");
            await Here.Accounts.Read(true);
            if (On.Over) return;
            if (Here.Accounts.HasOrgs) Draw(); else On.Go("org/new");
        }
        catch (ApiError e) { if (!On.Over) Draw(OrgParts.Told(e, own, "start/org", () => { Box.Child = new Dots().Left(); Read(); })); }
    }

    private void Draw(FrameworkElement? wrong = null)
    {
        var all = Here.Accounts;
        FrameworkElement Line(Space s, string about, string act, string id, Action go) => ListRow(s.Name, about, null, AccountsHere.Mark(s, 38), Btn(act, Kind.Second, null, go).Called($"{act} {s.Name}").Id("org:" + id));
        List<UIElement> rows =
        [
            .. all.Rows.Where(h => h.Repo.Space.IsOrg && h.Repo.Me?.Account is not null).Select(h => Line(h.Repo.Space, string.Join(" · ", new[] { AccountMenu.Bare(h.Repo.Me!.Account!.Id), h.Repo.Me.Org?.RoleWord }.OfType<string>()), "Open", h.Repo.Space.OrgId!, () => { if (h == all.Now) On.Close(); else all.Use(h); })),
            .. all.Device.Orgs.Select(o => Line(o.Space, o.About, "Sign in", o.Id, () => SigningIn.As(o.Account ?? "", o.Space, $"Open {o.Name}"))),
        ];
        Box.Swap(Col(16, wrong, all.Device.Invites.Count == 0 ? null : OrgParts.Invites(all.Device.Invites, i => On.Go($"org/invite/{i.Id.Enc()}")),
            rows.Count == 0 ? null : Card([.. rows]), all.Device.Away ? Small(OrgWords.Away) : null));
    }
}

/// <summary>What else can be opened on this PC: an organization of theirs, a new one, one they have a link to, their own account, or another one.</summary>
public sealed class AddPage : BeginPage
{
    private readonly Border _list = new();
    private DeviceList? _drawn;
    private readonly Flex _rest = Col(0);

    protected override void Open()
    {
        On.Named("Add an account");
        if (Here.Accounts.All.Count >= SignIns.Most) { Box.Child = Round(Text("Ten accounts fit on one device. Sign out of one first.", 14.5, Skin.Warn), Skin.WarnSoft, 13, new(14, 11, 14, 11)).Id("full"); return; }
        Box.Child = Col(0, _list, _rest);
        Here.Accounts.Changed += Draw;
        Rest();
        Draw();
        _ = Here.Accounts.Read(true);
    }
    public override void Gone() => Here.Accounts.Changed -= Draw;

    // What can change while one looks at it. The rest has a field they may be typing in.
    private void Draw()
    {
        var d = Here.Accounts.Device;
        if (d == _drawn) return;
        _drawn = d;
        _list.Swap(Col(0, d.Invites.Count == 0 ? null : Section("Invitations").Pad(4, 0, 0, 7), d.Invites.Count == 0 ? null : OrgParts.Invites(d.Invites, i => On.Go($"org/invite/{i.Id.Enc()}")).Pad(0, 0, 0, 20),
            d.Orgs.Count == 0 ? null : Section("Your organizations").Pad(4, 0, 0, 7),
            d.Orgs.Count == 0 ? null : Card([.. d.Orgs.Select(o => (UIElement)ListRow(o.Name, o.About, null, AccountsHere.Mark(o.Space, 38), null, () => SigningIn.As(o.Account ?? "", o.Space, $"Open {o.Name}")).Id("org:" + o.Id))]).Pad(0, 0, 0, 20),
            d.Away ? Small(OrgWords.Away).Pad(4, 0, 0, 16) : null, d.Orgs.Count + d.Invites.Count == 0 ? null : Section("Or").Pad(4, 0, 0, 7)));
    }

    private void Rest()
    {
        var own = Here.Accounts.Individual;
        // Signed in with it, but it was never used as a Beetle of its own.
        var unused = own is { Repo.Chosen: false } ? own : null;
        _rest.Children.Clear();
        _rest.Children.Add(Card(ListRow("Make a new organization", "One Home and silicons shared with your team.", "buildings", null, null, () => On.Go("org/new")).Id("add-org"),
            WithLink(),
            own is not null && unused is null ? null : ListRow("Your individual account", unused is null ? "A Home and silicons of your own." : $"A Home and silicons of your own, as {AccountMenu.Bare(unused.Session.Current!.AccountId)}.", "user", null, null, () =>
            {
                if (unused is null) { SigningIn.Own(); return; }
                Here.Do(async () => { await unused.Repo.Begin("individual"); Here.Accounts.Use(unused); });
            }).Id("add-own"),
            ListRow("Another Silicon Account", "Sign in with one you have, or make a new one.", "user-plus", null, null, () => SigningIn.Begin(null, true)).Id("add-other")));
    }

    /// <summary>A link somebody sent, pasted here: it opens as if it had been pressed.</summary>
    private FrameworkElement WithLink()
    {
        var link = new Box { Hint = "Paste the link" }.Called("The link you were sent").Id("join-link");
        var wrong = Small("That isn’t an invitation to Beetle.", Skin.Bad).Read(true).Show(false).Pad(0, 5, 0, 0);
        void Open() { if (OrgWords.PageIn(link.Text) is { } page) Talk.Opening.Page(page, link.Text); else { wrong.Show(!link.Text.IsBlank()); link.Focus(); } }
        var was = "";
        link.Changes(v => { wrong.Show(false); var pasted = v.Length > was.Length + 8; was = v; if (pasted && OrgWords.PageIn(v) is not null) link.Later(Open); });
        link.Done(_ => Open());
        return Row(12, Icon("link-simple", 19, Skin.Second).Top().Pad(0, 2, 0, 0), Col(7, Text("Join with a link", 14.5), Row(8, link.Grow(), Btn("Open", Kind.Second, null, Open).Id("join-link-open")), wrong).Grow()).Pad(14, 11, 12, 12);
    }
}
