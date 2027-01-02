namespace Beetle.App.Org;

// What an organization is run with, in Settings: its profile, who is let in, its guests, who is signed in, its owners, and the
// way out. Its people are in People.cs, its teams in Teams.cs, what happened in ActivityPages.cs.

/// <summary>What it is called and how it looks (Core/Org/Profile.cs). A name is saved as the field is left.</summary>
public sealed class ProfilePart : OrgPart
{
    private readonly Profile _m;

    private readonly CountForAll? _all;

    public ProfilePart() : base("Profile") { _m = new(Hub); _all = Can.Owners ? new() : null; Shows(_m.Read, Draw); }
    public override void Dispose() { base.Dispose(); _m.Dispose(); }

    private FrameworkElement Draw()
    {
        var (space, may) = (_m.Space, _m.May);
        // (It stays as it is while the rest is drawn again.)
        (_all?.Parent as Panel)?.Children.Remove(_all);
        FrameworkElement words;
        if (may)
        {
            var name = new Box { Text = space.Name, MaxLength = 100 }.Called("Name").Changes().Id("org-name");
            name.Done(v => { if (v.IsBlank()) { name.Text = _m.Space.Name; return; } Try(() => _m.Call(v)); }, true);
            words = Col(5, Small("Name"), name);
        }
        else words = Text(space.Name, 22, null, FontWeights.SemiBold).Id("org-name");
        return Col(0, Row(20, may ? new LogoPick(space, async (data, mime) => OrgBits.Done(await _m.Photo(data, mime)), Hub).Changes() : AccountsHere.Mark(space, 84, Hub), words.Grow().At(v: VerticalAlignment.Center)).Pad(0, 14, 0, 0),
            may && space.Logo is not null ? OrgBits.Act("Take the photo away", _m.NoPhoto, null, Kind.Quiet).Left().Pad(0, 8, 0, 0).Id("no-logo") : null,
            Card(ListRow("Organization id", "It can’t be changed.", null, null, Row(4, new Selectable { Text = space.OrgId, FontFamily = Skin.Mono, FontSize = 13, Foreground = Skin.Second }.At(v: VerticalAlignment.Center), IconBtn("copy", "Copy the id", () => { if (Pasteboard.Put(space.OrgId!)) Say.Line("Copied."); }, 30, Skin.Second).Id("copy-id"))),
                _m.Made is { } at ? ListRow("Made on", null, null, null, Small($"{at.ToLocalTime():d MMMM yyyy}", Skin.Second, false)) : null).Pad(0, 20, 0, 0),
            may ? null : OrgBits.Foot("Owners and admins can change the name and the photo."), _all);
    }
}

/// <summary>Who asks to come in, who was invited, and the links that let people in (Core/Org/LettingIn.cs).</summary>
public sealed class LettingInPart : OrgPart
{
    private readonly LettingIn _m;
    private bool _over;

    public LettingInPart() : base("Invitations and links") { _m = new(Hub); Shows(_m.Read, Draw); }
    public override void Dispose() { base.Dispose(); _m.Dispose(); }

    private FrameworkElement Draw()
    {
        var (org, asked, invites, live, over) = (Org, _m.Asked, _m.Invites, _m.Live, _m.Over);
        return Col(0, [Btn("Invite people", Kind.Primary, "user-plus", () => Here.Do(async () => { if (await InviteBox.Ask(Hub) > 0) await _m.Read.Again(); })).Changes().Id("org-invite").Right().Pad(0, 14, 0, 0),
            asked.Count == 0 ? null : Section("Waiting to be let in"), asked.Count == 0 ? null : Card([.. asked.Select(a => Asks(a, OrgWords.Wants(a, org.Id), yes => _m.Answer(a, yes)))]).Id("asked"),
            Section("Invitations"), invites.Count == 0 ? Small("Nobody is invited right now.").Pad(4, 0) : Card([.. invites.Select(One)]).Id("invites"),
            Section("Links"), live.Count == 0 ? Small("No link lets anybody in right now.").Pad(4, 0) : Card([.. live.Select(One)]).Id("links"),
            .. live.Where(l => l.State == "by_hand").Select(l => OrgBits.Foot(OrgWords.ByHand(l.By, _m.Gives(l)))),
            over.Count == 0 ? null : Tap(Row(6, Icon(_over ? "caret-down" : "caret-right", 11, Skin.Soft), Small(OrgWords.LinksOver(over.Count))).Left().Pad(6, 5), () => { _over = !_over; Show(); }, 7).Left().Called(OrgWords.LinksOver(over.Count)).Pad(0, 12, 0, 6).Id("links-over"),
            over.Count > 0 && _over ? Card([.. over.Select(One)]) : null]);
    }

    /// <summary>Somebody who wants to come in, to the organization or to one silicon: what they wrote, and the two answers.</summary>
    public static UIElement Asks(AsksIn a, string about, Func<bool, Task<Did>> answer) => Row(12, new Avatar(a.Who, 34).Top(), Col(1, Text(a.Who.Label, 14.5), Small(about), a.Note is null ? null : Text($"“{a.Note}”", 14, Skin.Second).Pad(0, 3, 0, 0)).Grow().At(v: VerticalAlignment.Center),
        OrgBits.Act("Say no", () => answer(false), null, Kind.Second, $"Say no to {a.Who.Label}").Id("no:" + a.Id), OrgBits.Act("Let in", () => answer(true), null, Kind.Primary, $"Let {a.Who.Label} in").Id("yes:" + a.Id)).Breaks(150).Pad(14, 9).Id("asked:" + a.Id);

    private UIElement One(OrgInvite i)
    {
        var waits = i.Status == "pending";
        Press more = null!;
        more = IconBtn("dots-three", $"More about the invitation for {i.To}", () => new BeetleMenu().Called("The invitation")
            .Group([waits ? Item("Copy link", "copy", () => LinkBox.Copy(i.Url)) : null, waits ? Item("Send again", "paper-plane-tilt", () => Try(() => _m.Again(i))) : null])
            .Group([Item(waits ? "Take back" : "Take off the list", "x", () => Try(() => _m.TakeBack(i)), waits)]).Open(more), 32, Skin.Second).Changes().Id("invite-more:" + i.Id);
        return ListRow(i.To ?? i.Account, OrgWords.About(i), null, null, Row(4, waits ? null : OrgBits.Act("Send again", () => _m.Again(i), null, Kind.Second, $"Send the invitation to {i.To} again").Id("again:" + i.Id), more)).Id("invited:" + i.Id);
    }

    private UIElement One(OrgLink l)
    {
        var (gives, may) = (_m.Gives(l), _m.May(l));
        Press more = null!;
        more = IconBtn("dots-three", $"More about the link to {gives}", () => new BeetleMenu().Called("The link")
            .Group([Item("Show with QR code", "qr-code", () => Made(l)), may ? Item("Change", "pencil-simple", () => Change(l)) : null, may ? Item("Renew", "arrows-clockwise", () => Here.Do(() => Renew(l))) : null])
            .Group([may ? Item("Switch off", "prohibit", () => Try(() => _m.Off(l)), true).Id("link-off") : null]).Open(more), 32, Skin.Second).Id("link-more:" + l.Id);
        return ListRow(gives, _m.About(l, DateTimeOffset.UtcNow), "link-simple", null, l.On ? Row(4, OrgBits.Act("Copy", () => { LinkBox.Copy(l.Url); return Task.CompletedTask; }, null, Kind.Second, $"Copy the link to {gives}"), more) : may ? OrgBits.Act("Renew", () => Renew(l), null, Kind.Second, $"Renew the link to {gives}").Id("renew:" + l.Id) : null).Id("link:" + l.Id);
    }

    private void Made(OrgLink l)
    {
        ISheet s = null!;
        s = Here.Shell.Sheet($"The link to {Org.Name}", Col(18, LinkBox.Made(l, Org.Name), Btn("Done", Kind.Second, null, () => s.Close()).Right()), 520);
    }
    private async Task Renew(OrgLink l) { if (await OrgBits.Sure(OrgWords.Renew)) Made(await _m.Renew(l)); }
    private void Change(OrgLink l)
    {
        var c = new LinkChoices(l, _m.NeedsTeam, _m.Teams);
        ISheet s = null!;
        var save = Btn("Save", Kind.Primary).Id("link-save");
        save.Does(async () => { OrgBits.Done(await _m.Change(l, c)); s.Close(); });
        s = Here.Shell.Sheet("Change the link", Col(18, LinkBox.Choose(c, l, _m.Teams, _m.NeedsTeam, Org.Name, () => save.IsEnabled = c.Ok), Row(8, Btn("Cancel", Kind.Second, null, () => s.Close()), save).Right()), 560);
    }
}

/// <summary>People from outside who talk to one of its silicons, and who may let them in.</summary>
public sealed class GuestsPart : OrgPart
{
    private readonly OrgSettings _m;

    public GuestsPart() : base("Guests")
    {
        _m = new(Hub, new Need("guests", "/api/org/guests"));
        Shows(_m.Read, Draw);
        While(_m, m => { m.Changed += Redraw; m.Said += OrgBits.Said; }, m => { m.Changed -= Redraw; m.Said -= OrgBits.Said; });
    }
    public override void Dispose() { base.Dispose(); _m.Dispose(); }

    private FrameworkElement Draw()
    {
        var (org, all) = (Org, GuestOf.All(_m.Read["guests"]));
        return Col(0, [Card(ListRow("Who can let guests in", GuestOf.AboutWays(org.Name), null, null, Choice(GuestOf.Ways, _m.LetGuestsIn, v => _ = _m.GuestsBy(v)).AtMost(230).Called("Who can let guests in").Changes().Id("guests-by"))).Pad(0, 14, 0, 0),
            .. all.Count == 0 ? [Small(GuestOf.None(org.Name)).Pad(4, 18, 4, 0).Id("no-guests")] : all.GroupBy(g => g.Handle).SelectMany(s => new UIElement[]
            {
                Row(8, new Avatar(s.First().Silicon, 20), Text(s.First().Silicon.Name, 13, Skin.Soft, FontWeights.Medium)).Pad(4, 22, 0, 7),
                Card([.. s.Select(g => (UIElement)ListRow(g.Guest.Name, g.About, null, new Avatar(g.Guest.Who, 32), OrgBits.Act("Take out", () => Out(g), null, Kind.Second, $"Take {g.Guest.Name} out").Id($"guest-out:{g.Guest.Id}")).Id($"guest:{g.Guest.Id}"))]),
            })]);
    }

    private async Task<Did> Out(GuestOf g)
    {
        if (!await Here.Shell.Confirm($"Take {g.Guest.Name} out?", OrgWords.TakeOut(g.Guest.Name, g.Silicon.Name), "Take out", true)) return Did.Nothing;
        var did = await g.TakeOut(Hub);
        await _m.Read.Again();
        return did;
    }
}

/// <summary>Where everybody is signed in to Beetle with an account of the organization, and ending that.</summary>
public sealed class SecurityPart : OrgPart
{
    private readonly OrgRead _read;

    public SecurityPart() : base("Security") { _read = new(Hub, new("all", "/api/org/sign-ins"), TheOrg); Shows(_read, Draw); }
    public override void Dispose() { base.Dispose(); _read.Dispose(); }

    private FrameworkElement Draw()
    {
        var (org, all, me) = (Org, SignedInPerson.All(_read["all"]), Hub.Repo.Me?.Account?.Uuid);
        IEnumerable<UIElement> Of(SignedInPerson p) =>
        [
            Row(9, [new Avatar(p.Who, 24), Tap(Text(p.Who.Name, 14.5, null, FontWeights.Medium, false).Pad(4, 2), () => Here.Shell.Go("org/members/" + p.Who.Uuid), 6).Called(p.Who.Name).Id("person:" + p.Who.Uuid), p.Role == "member" ? null : Small(MyOrg.Word(p.Role)),
                new Border().Grow(), p.MaySignOut && p.Items.Count > 1 && p.Who.Uuid != me ? SignedInRow.Everywhere(Hub, org.Name, p.Who, _read.Again) : null]).Pad(2, 20, 0, 6),
            Card([.. p.Items.Select(i => SignedInRow.Of(Hub, p.Who, i, p.MayEnd(i), _read.Again))]),
        ];
        return Col(0, [Small($"Where people are signed in to Beetle as somebody from {org.Name}.").Pad(4, 14, 4, 0), .. all.SelectMany(Of),
            Can.Owners && all.Count > 1 ? Section("") : null, Can.Owners && all.Count > 1 ? Card(OrgBits.Way("Sign everyone out…", "sign-out", () => Try(Everyone), "out-everyone", null, true)) : null,
            _read["org"].Said("apps_url") is { } apps ? Card(ListRow("Which apps people may use", "That is set at Silicon Organizations.", null, null, Btn("Open", Kind.Second, "arrow-square-out", () => Web.Open(apps)).Id("open-apps"))).Pad(0, 22, 0, 0) : OrgBits.Foot("Which apps people may use is set at Silicon Organizations.")]);
    }

    private async Task<Did> Everyone()
    {
        if (!await OrgBits.Sure(OrgWords.SignOutEveryone(Org.Name), true)) return Did.Nothing;
        var did = await SignOuts.Everyone(Hub);
        await _read.Again();
        return did;
    }
}

/// <summary>Who owns the organization, what is offered, and what is voted on (Core/Org/Owners.cs).</summary>
public sealed class OwnersPart : OrgPart
{
    private readonly Owners _m;

    public OwnersPart() : base("Ownership") { _m = new(Hub); Shows(_m.Read, Draw); }
    public override void Dispose() { base.Dispose(); _m.Dispose(); }

    private static Border Box_((string Title, string Text) words, string? more, string id, params UIElement?[] acts) => Round(Col(12, Col(3, Text(words.Title, 15.5, null, FontWeights.SemiBold), Text(words.Text, 14, Skin.Second), more is null ? null : Small(more)), acts.All(a => a is null) ? null : Row(8, acts).Right()), Skin.White, 14, new(16, 14, 14, 14), Skin.Line).Id(id);

    private FrameworkElement Draw()
    {
        var (org, owners, offers, votes, me) = (Org, _m.All, _m.Offers, _m.Votes, Hub.Repo.Me?.Account?.Uuid);
        var (mine, theirs) = (offers.Where(o => o.Mine).ToList(), offers.Where(o => !o.Mine && o.To is not null).ToList());
        FrameworkElement Offered(Offer o) => Box_(OrgWords.Offered(o.By.Label, org.Name), null, "offer:" + o.Id,
            OrgBits.Act("Decline", async () => { var did = await _m.Decline(o); if (!Can.Owners) Here.Shell.Go("org"); return did; }).Id("decline"), OrgBits.Act("Become an owner", () => _m.Accept(o), null, Kind.Primary).Id("accept"));
        FrameworkElement Voted(Vote v)
        {
            var said = _m.Said(v);
            var may = v.About.Uuid != me && said is null;
            return Box_(OrgWords.VoteOn(v, me, org.Name), said is null || v.Mine ? null : $"You said {said}.", "vote:" + v.Id, may ? OrgBits.Act("No", () => _m.Say(v, false)).Id("vote-no") : null, may ? OrgBits.Act("Yes, remove", () => _m.Say(v, true)).Id("vote-yes") : null, v.Mine ? OrgBits.Act("Stop the vote", () => _m.Stop(v)).Id("vote-stop") : null);
        }
        UIElement One(Member o) => ListRow(o.Uuid == me ? $"{o.Name} (you)" : o.Name, AccountMenu.Bare(o.Id), null, new Avatar(o.Who, 34),
            o.Uuid == me ? owners.Count > 1 ? OrgBits.Act("Step down", Down).Id("step-down") : null
            : votes.Any(v => v.About.Uuid == o.Uuid) ? Small("A vote is on", Skin.Second, false) : OrgBits.Act("Ask to remove", () => { Ask(o); return Task.CompletedTask; }, null, Kind.Second, $"Ask to remove {o.Name} as an owner").Id("vote-on:" + o.Uuid)).Id("owner:" + o.Uuid);
        List<UIElement?> all = [.. mine.Select(Offered), .. votes.Select(Voted)];
        foreach (var b in all.OfType<Border>()) b.Margin = new(0, 14, 0, 0);
        if (!Can.Owners) { if (mine.Count == 0) all.Add(Small("Nothing waits for you here any more.").Pad(4, 14, 0, 0)); return Col(0, [.. all]); }
        return Col(0, [.. all, OrgBits.Top(Words.Count(owners.Count, "owner"), OrgBits.Act("Offer ownership", Offers, "plus").Id("offer")), Card([.. owners.Select(One)]).Id("owners"),
            theirs.Count == 0 ? null : Section("Offered"), theirs.Count == 0 ? null : Card([.. theirs.Select(o => (UIElement)ListRow(o.To!.Label, OrgWords.OfferWaits(o), null, new Avatar(o.To, 32)).Id("offered:" + o.To.Uuid))]),
            OrgBits.Foot(OrgWords.AboutOwners(owners.Count, org.Name))]);
    }

    private async Task<Did> Offers()
    {
        var (title, text, yes) = OrgWords.OfferTo(Org.Name);
        var others = _m.Others;
        return await PickSheet.Of(title, new Pick(Pick.Rows([], others), []) { One = true }, x => others.FirstOrDefault(m => x.Of("people").Contains(m.Uuid))!, text, yes) is { } who ? await _m.Offer_(who) : Did.Nothing;
    }
    private async Task<Did> Down()
    {
        if (!await OrgBits.Sure(OrgWords.StepDown(Org.Name), true)) return Did.Nothing;
        var did = await _m.StepDown();
        Here.Shell.Go("org");
        return did;
    }
    private void Ask(Member o)
    {
        var (title, text, yes) = OrgWords.AskVote(o.Name, _m.But(o), DateTimeOffset.Now);
        var also = new Tick { Content = Text(OrgWords.AlsoRemove(o.Name, Org.Name), 14.5) }.Called(OrgWords.AlsoRemove(o.Name, Org.Name)).Id("also-remove");
        ISheet s = null!;
        var go = Btn(yes, Kind.Danger).Id("ask-vote");
        go.Does(async () => { OrgBits.Done(await _m.Ask(o, also.IsChecked == true)); s.Close(); });
        s = Here.Shell.Sheet(title, Col(16, Text(text, 14.5, Skin.Second), also, Row(8, Btn("Cancel", Kind.Second, null, () => s.Close()), go).Right()), 440);
    }
}

/// <summary>The way out. Who leaves types their own handle first.</summary>
public sealed class LeavePart : OrgPart
{
    private readonly OrgRead _read;

    public LeavePart() : base("Leave") { _read = new(Hub, TheOrg, Can.Owners ? new("owners", "/api/org/owners") : null); Shows(_read, Draw); }
    public override void Dispose() { base.Dispose(); _read.Dispose(); }

    private FrameworkElement Draw()
    {
        var (org, mine) = (Org, AccountMenu.Bare(Hub.Repo.MyId ?? ""));
        var last = Can.Owners && _read["owners"]["owners"].Items.Count == 1;
        var (title, text) = last ? OrgWords.LastOwner(org.Name) : OrgWords.Leave(org.Name, mine);
        var head = Col(7, Text(title, 20, null, FontWeights.SemiBold), Text(text, 14.5, Skin.Second)).Pad(0, 14, 0, 18);
        if (last) return Col(0, head, Btn("Offer ownership", Kind.Primary, null, () => Here.Shell.Go("org/owners")).Left().Id("to-owners"));
        var typed = new Box { Hint = mine, MaxLength = 80 }.Called($"Type {mine} to leave").Id("leave-typed");
        var go = Btn($"Leave {org.Name}", Kind.Danger).Changes().Id("leave");
        go.IsEnabled = false;
        typed.Changes(v => go.IsEnabled = OrgWords.Typed(v, mine));
        typed.Done(_ => { if (go.IsEnabled) go.RaiseEvent(new RoutedEventArgs(System.Windows.Controls.Primitives.ButtonBase.ClickEvent)); });
        go.Does(() => Here.Accounts.LeaveOrg(Hub, typed.Text));
        return Col(0, head, Col(5, Small($"Type {mine} to leave"), typed), Row(8, Btn("Stay", Kind.Second, null, () => Here.Shell.Go("org")).Id("stay"), go).Right().Pad(0, 16, 0, 0));
    }
}
