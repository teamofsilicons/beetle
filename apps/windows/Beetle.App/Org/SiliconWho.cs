namespace Beetle.App.Org;

/// <summary>"Who can use it", in the settings of an organization's silicon: the choice, who that is now, its guests, and who may write to it. A change is saved at once, with a way back (Core/Org/WhoUses.cs).</summary>
public sealed class SiliconWho : Border, IDisposable
{
    private const int Few = 6;
    private readonly WhoUses _m;
    private readonly OrgView _view;
    private readonly string _handle;
    private bool _everybody;

    public SiliconWho(string handle)
    {
        (_handle, _m) = (handle, new WhoUses(Here.Hub, handle));
        Child = _view = new OrgView(_m.Read, () => _m.Org.Name, Draw);
        _m.Changed += _view.Draw;
        _m.Said += OrgBits.Said;
        _view.Now();
        _ = _m.Read.Again();
    }
    // (What is being saved is saved all the same, and said.)
    public void Dispose() { _m.Changed -= _view.Draw; _view.Close(); _m.Dispose(); }

    private FrameworkElement Draw()
    {
        var (org, name, people, maker, guests) = (_m.Org, _m.Name, _m.People, _m.Maker, _m.Guests);
        var may = Here.Repo.Silicon(_handle)?.Can.Guests == true;
        var some = _everybody ? people : [.. people.Take(Few)];
        List<UIElement> now = [.. some.Select(p => (UIElement)ListRow(p.Name, null, null, new Avatar(p.Who, 30), Small(OrgWords.Why(p.Why, _m.Teams, org.Name), null, false).AtMost(190)).Id("uses:" + p.Uuid))];
        if (some.Count < people.Count) now.Add(ListRow($"All {people.Count}", null, null, null, Icon("caret-down", 14, Skin.Faint), () => { _everybody = true; _view.Now(); }).Id("uses-all"));
        return Col(0, UseWays.Draw(org, name, _m.Use, _m.Rest, _m.Teams, _m.Members, maker, use => _ = _m.Save(use)), OrgBits.Foot(OrgWords.AlwaysCan(maker)),
            OrgBits.Top("Who that is now", _m.All ? Small(OrgWords.People(people.Count)) : null), now.Count == 0 ? null : Card([.. now]), _m.All ? null : OrgBits.Foot("Others you don’t see may be able to use it too."),
            OrgBits.Top("Guests", may ? OrgBits.Act("Invite", () => { LetIn.Ask(_handle); return Task.CompletedTask; }, "user-plus").Id("invite-guest") : null),
            guests.Count == 0 ? Small(OrgWords.NoGuests(name, org.Name)).Pad(4, 0) : Card([.. guests.Select(g => (UIElement)ListRow(g.Name, g.About, null, new Avatar(g.Who, 30), OrgBits.Act("Take out", () => Out(g), null, Kind.Second, $"Take {g.Name} out").Id("guest-out:" + g.Id)).Id("guest:" + g.Id))]),
            Section("Who can write to it"),
            Card(ListRow("Anyone", OrgWords.AnyoneCanWrite(_m.Open, name, org.Name), null, null, Toggle(_m.Open, on => _ = _m.Anyone(on), "Anyone can write to it").Changes().Id("anyone"))),
            OrgBits.Foot(OrgWords.OneHome(org.Name)));
    }

    // A guest can't be put back with a press: they would have to be asked again. So it is asked first.
    private async Task Out(Guest g)
    {
        if (!await Here.Shell.Confirm($"Take {g.Name} out?", OrgWords.TakeOut(g.Name, _m.Name), "Take out", true)) return;
        await _m.TakeOut(g);
        Say.Line(OrgWords.Lost([g.Name], _m.Name));
    }
}

/// <summary>Letting somebody in, from a silicon of an organization: to that silicon alone, or to the whole of it (docs/organizations.md, 4.11). Who may do only one of them goes straight there.</summary>
public static class LetIn
{
    public static void Ask(string? handle)
    {
        if (handle is null) return;
        var (hub, s, me) = (Here.Hub, Here.Repo.Silicon(handle), Here.Repo.Me);
        if (me?.Org is not { } org || s?.OrgId is null) { Here.Shell.Go($"silicon/{handle}/share"); return; }
        if (me.Can.Invite && s.Can.Guests) Which(hub, org, s);
        else if (s.Can.Guests) ShareBox.Open(handle);
        else if (me.Can.Invite) _ = InviteBox.Ask(hub);
        else Nobody(hub);
    }

    private static void Which(Hub hub, MyOrg org, SiliconSpec s)
    {
        ISheet sheet = null!;
        Press Way(string id, (string Title, string Text) words, FrameworkElement face, Action go) => new Press
        {
            Background = Skin.White, BorderBrush = Skin.LineStrong, BorderThickness = new(1), Radius = new(16), Padding = new(16, 14, 14, 15), HorizontalContentAlignment = HorizontalAlignment.Stretch,
            Content = Row(14, face.Top(), Col(3, Text(words.Title, 16, null, FontWeights.SemiBold), Text(words.Text, 14, Skin.Second)).Grow(), Icon("caret-right", 14, Skin.Faint)),
        }.Called($"{words.Title}. {words.Text}").Id(id).With(b => b.Click += (_, _) => { sheet.Close(); go(); });
        sheet = Here.Shell.Sheet(OrgWords.WhoComesIn, Col(11, Way("let-one", OrgWords.OnlyOne(s.Name, org.Name), new Avatar(s.Who, 40), () => ShareBox.Open(s.Handle)),
            Way("let-all", OrgWords.AllOfIt(org.Name), AccountsHere.Mark(hub.Repo.Space, 40), () => _ = InviteBox.Ask(hub))), 460);
    }

    private static void Nobody(Hub hub)
    {
        var words = Text(OrgWords.AskToLetIn([]), 14.5, Skin.Second).Read();
        ISheet s = null!;
        s = Here.Shell.Sheet(OrgWords.WhoComesIn, Col(16, words, Btn("OK", Kind.Primary, null, () => s.Close()).Right()), 400);
        // Their names, as soon as they are known.
        Here.Do(async () => { try { words.Text = OrgWords.AskToLetIn([.. Member.All(hub.Org.Known("/api/org/members") ?? await hub.Org.Read("/api/org/members")).Where(m => m.Runs && m.Uuid != hub.Repo.Me?.Account?.Uuid).Select(m => m.Name)]); } catch (ApiError) { } });
    }
}

/// <summary>Who may talk to one silicon from a Beetle of their own: by id or email, or with a link. A part of a silicon's settings, and a sheet where it is an organization's.</summary>
public sealed class ShareBox : Border
{
    private readonly SiliconSettings _m;
    private readonly string _handle;
    private readonly Border _known = new(), _rest = new() { Child = new Dots { Margin = new(14) } };
    private readonly Box _to = new() { Hint = "c:name or an email" };
    private string _drawn = "";
    private bool _asks;

    public static void Open(string handle)
    {
        var s = Here.Repo.Silicon(handle);
        var m = new SiliconSettings(Here.Hub, handle);
        var box = new ShareBox(m, s?.Name ?? handle, handle);
        m.Said += Say.Line_;
        Here.Shell.Sheet($"Share {s?.Name ?? handle}", box, 520, () => m.Said -= Say.Line_);
    }

    /// <param name="m">The silicon's settings, which know who is in.</param>
    /// <param name="name">Its name.</param>
    /// <param name="handle">Its handle here.</param>
    public ShareBox(SiliconSettings m, string name, string handle)
    {
        (_m, _handle) = (m, handle);
        this.Id("share");
        var send = Btn("Share", Kind.Primary).Id("share-send");
        send.Does(async () => { if (_to.Text.IsBlank()) return; if (await m.ShareWith(_to.Text)) { _to.Text = ""; Say.Line("Shared."); } });
        _to.Done(_ => send.RaiseEvent(new RoutedEventArgs(System.Windows.Controls.Primitives.ButtonBase.ClickEvent)));
        _to.Id("share-to");
        _to.Changes(Known);
        Child = Col(0, Text($"Whoever you share {name} with gets a chat of their own with it. They can’t change its settings.", 14.5, Skin.Second).Pad(0, 0, 0, 14), Row(8, _to.Grow(), send), _known, _rest);
        Loaded += (_, _) => { m.Changed -= Draw; m.Changed += Draw; Draw(); };
        Unloaded += (_, _) => m.Changed -= Draw;
        if (m.Share.IsNull) _ = m.LoadShare();
    }

    /// <summary>Somebody of the organization needs no invitation from outside: they are let use it.</summary>
    private void Known(string typed)
    {
        var hub = Here.Hub;
        if (hub.Repo.Me?.Org is not { } org || hub.Repo.Silicon(_handle) is not { OrgId: not null, Can.Who: true } s) return;
        var q = AccountMenu.Bare(typed.Trim());
        var is_ = q.Length < 2 ? null : Member.All(hub.Org.Known("/api/org/members") ?? J.Null).FirstOrDefault(m => !m.Runs && (m.Handle.Equals(q, StringComparison.OrdinalIgnoreCase) || AccountMenu.Bare(m.Id).Equals(q, StringComparison.OrdinalIgnoreCase) || m.Name.Equals(q, StringComparison.CurrentCultureIgnoreCase)));
        _known.Child = is_ is null ? null : Round(Row(11, new Avatar(is_.Who, 30), Text(OrgWords.TheyAreIn(is_.Name, org.Name, s.Name), 14).Grow(), OrgBits.Act($"Let {is_.Name} use it", async () =>
        {
            var who = new WhoUses(hub, _handle);
            who.Said += OrgBits.Said;
            try { await who.Read.Again(); await who.LetUse(is_); } finally { who.Dispose(); }
            _to.Text = "";
        }).Id("let-member")), Skin.AccentSoft, 12, new(11, 7, 8, 7)).Pad(0, 10, 0, 0).Read();
        if (hub.Org.Known("/api/org/members") is null && !_asks) { _asks = true; Here.Do(async () => { try { await hub.Org.Read("/api/org/members"); Known(_to.Text); } catch (ApiError) { } }); }
    }

    private void Draw()
    {
        if (_m.Share.IsNull || _m.Share.ToString() == _drawn) return;
        _drawn = _m.Share.ToString();
        var link = _m.Share["link"].Text ?? _m.Share["link"].Said("url");
        var guests = _m.Share["guests"].Items;
        var asked = _m.Share["invites"].Items.Where(i => i.S("kind") != "link").ToList();
        _rest.Swap(Col(0, Section("A link anyone can use"),
            Card(link is null ? ListRow("Make a link", "Whoever has it can chat with this silicon.", "link", click: () => _ = _m.ShareLink())
                : Row(8, new Selectable { Text = link, FontFamily = Skin.Font, FontSize = 13.5, Foreground = Skin.Second, TextWrapping = TextWrapping.Wrap }.Grow(), Btn("Copy", Kind.Second, "copy", () => { if (Pasteboard.Put(link)) Say.Line("Copied."); }), Btn("New link", Kind.Quiet, null, () => Here.Do(async () => { if (await Here.Shell.Confirm("Make a new link?", "The old one stops working.", "Make a new link")) await _m.ShareLink(true); }))).Pad(14, 9, 9, 9)),
            guests.Count + asked.Count == 0 ? null : Section("Shared with"),
            guests.Count + asked.Count == 0 ? null : Card([
                .. guests.Select(g => (UIElement)ListRow(g.Said("name") ?? g.S("id"), g.S("id"), null, new Avatar(new Who(g), 32), IconBtn("x", "Stop sharing", () => Here.Do(async () => { if (await Here.Shell.Confirm($"Stop sharing with {g.Said("name") ?? g.S("id")}?", "Their chat with it closes.", "Stop sharing", true)) await _m.Unshare(g.S("id"), false); }), 28, Skin.Soft))),
                .. asked.Select(i => (UIElement)ListRow(i.Said("to") ?? "A link", "Asked, not in yet", "envelope-simple", null, IconBtn("x", "Take it back", () => _ = _m.Unshare(i.S("id"), true), 28, Skin.Soft)))])));
    }
}
