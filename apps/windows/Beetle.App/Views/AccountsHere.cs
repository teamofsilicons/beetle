namespace Beetle.App.Views;

/// <summary>
/// The accounts signed in on this PC, as the menu at the foot of the chat list shows them (FootPanel.cs), and what can be
/// done with one: to open it, to mute it, to sign out of it, to add one more. What it says is in Core/AccountMenu.cs.
/// (The web's is web/accounts-here.js.)
/// </summary>
public static class AccountsHere
{
    private static Accounts All => Here.Accounts;

    /// <summary>An organization's mark: its logo, or its first letter.</summary>
    public static Avatar Mark(Space s, double size, Hub? of = null) => new(new Who("org:" + s.OrgId, s.Name, s.Logo), size, of);

    /// <summary>A person's photo with their organization's mark at its corner: two accounts of one person look alike otherwise.</summary>
    public static FrameworkElement Face(Who who, Space space, double size, Hub? of = null)
    {
        var face = new Avatar(who, size, of);
        if (!space.IsOrg) return face;
        var small = Math.Round(size * 0.5);
        return Fill(new Grid { Width = size, Height = size }, [face, Round(Mark(space, small, of), Skin.White, small * 0.36, new(1.6)).At(HorizontalAlignment.Right, VerticalAlignment.Bottom).Pad(0, 0, -4, -3)]);
    }

    /// <summary>A line with two rows of words, as one account has in a menu.</summary>
    private static MenuItem Line(string title, string? about, FrameworkElement face, string says, Action go, UIElement? end = null, string keys = "", bool? on = null)
    {
        var i = Item(title, null, go, on: on, keys: keys);
        i.Header = Row(8, Col(0, Text(title, 14, null, null, false), about is null ? null : Tiny(about)).AtMost(230).Grow(), end);
        i.Icon = face.Pad(-1, 1, 1, 1);
        return i.Called(says);
    }

    /// <summary>The lines of the menu, in their groups.</summary>
    public static BeetleMenu Menu(UIElement by, IEnumerable<MenuItem?>? first = null)
    {
        var (hub, several) = (Here.Hub, All.Several);
        var me = hub.Repo.Me?.Account;
        var name = me?.Name ?? "";
        var said = AccountMenu.Said(All);
        var muted = hub.Repo.Quiet.Muted;
        var mine = Line(name, said ? $"{me?.Id}\n{AccountMenu.Line(hub)}" : null, Face(me?.Who ?? new Who("", ""), hub.Repo.Space, said ? 30 : 20), said ? $"{name}, {me?.Id}, {AccountMenu.Line(hub)}, in use" : $"{name}, in use", () => Here.Shell.Go("settings/account"), on: true).Id("account-now");
        var others = AccountMenu.Others(All).Select(a => Line(a.Title, a.About, Face(a.Face, a.Space, 30, a.Hub), a.Says, () => Open(a), a.Muted || a.Count.Length > 0
            ? Row(6, a.Muted ? Icon("bell-slash", 15, Skin.Faint) : null, a.Count.Length == 0 ? null : Round(Text(a.Count, 12, Skin.White, FontWeights.Medium, false).Pad(6, 1), a.Muted ? Skin.Faint : Skin.Accent, 9).With(b => b.MinWidth = 20).At(v: VerticalAlignment.Center)) : null,
            a.Place > 0 ? $"Ctrl+Alt+{a.Place}" : "").Id("account:" + a.Id));
        return new BeetleMenu().Called("Your accounts")
            .Group(first ?? [])
            .Group([mine])
            .Group([.. others, Item("Add an account…", "plus", Add).Id("add-account")])
            .Group([said ? muted ? Item("Unmute this account", "bell", () => Here.Do(async () => { await All.Unmute(hub); Say.Line("You hear from this account again."); })) : Item("Mute this account…", "bell-slash", () => by.Dispatcher.BeginInvoke(() => Mutes(hub).Open(by, true), DispatcherPriority.Background)).Id("mute-account") : null,
                Item("Settings", "gear-six", () => Here.Shell.Go("settings"), keys: "Ctrl+,")])
            .Group([Item(several ? "Sign out of this account" : "Sign out", "sign-out", SettingsPage.SignOut).Id("sign-out-one"), several ? Item("Sign out of all", "sign-out", SettingsPage.SignOutAll).Id("sign-out-all") : null]);
    }

    private static BeetleMenu Mutes(Hub hub) => new BeetleMenu().Called("Mute this account")
        .Group([new MenuItem { Header = Col(0, Text("Mute this account", 14, null, FontWeights.SemiBold, false), Tiny("Messages are only counted. Calls still ring.")), IsHitTestVisible = false, Focusable = false }])
        .Group(AccountMenu.Mutes(DateTimeOffset.Now).Select(m => Item(m.Words, m.Icon, () => Here.Do(async () => { await All.Mute(hub, m.Until); Say.Line(AccountMenu.Muted(m.Until, DateTimeOffset.Now)); }))));

    /// <summary>The account with this place in the list: Ctrl, Alt and its number.</summary>
    public static bool Open(int place) { if (AccountMenu.At(All, place) is not { } h) return false; All.Use(h); return true; }

    private static void Open(AccountRow a)
    {
        if (a.Gone is { } g) { Ended(g); return; }
        if (a.Hub!.Repo.Blocked is null) { All.Use(a.Hub); return; }
        var (title, words) = AccountMenu.Blocked(a.Hub);
        ISheet s = null!;
        s = Here.Shell.Sheet(title, Col(18, Text(words, 14.5, Skin.Second), Row(8, Btn("Close", Kind.Second, null, () => s.Close()), Btn("Try again", Kind.Primary).Does(async () =>
        {
            await All.Read();
            if (a.Hub.Repo.Blocked is not null) { Say.Line($"{a.Title} still hasn’t allowed it."); return; }
            s.Close();
            All.Use(a.Hub);
        })).Right()), 420);
    }

    // ---------- one that is over ----------

    /// <summary>An account ended without being signed out here. It is said once, and not in the middle of something else of theirs when it is only that it can be signed in to again.</summary>
    public static void Over(Gone g)
    {
        if (All.All.Count == 0) { SignInPage.Now?.Say_(g); return; }
        if (g.Why is "removed" or "left" or "by_admin") Ended(g);
        else Say.Line($"You’ve been signed out of {AccountMenu.Bare(g.Id)}.", "Sign in again", () => SigningIn.As(g.Id, g.Space));
    }

    private static void Ended(Gone g)
    {
        var (title, words) = AccountMenu.Over(g);
        ISheet s = null!;
        s = Here.Shell.Sheet(title, Col(18, Text(words, 14.5, Skin.Second), g.Out ? null : SigningIn.Choose(g.Id),
            g.Out ? Btn("OK", Kind.Primary, null, () => s.Close()).Right() : Row(8, Btn("Remove from this list", Kind.Second, null, () => { All.Forget(g); s.Close(); }), Btn("Sign in again", Kind.Primary, null, () => { s.Close(); SigningIn.Begin(g.Id, true); }).Id("sign-in-again")).Right()), 420);
    }

    // ---------- one more ----------

    /// <summary>What else can be opened on this PC: the organizations they are in, their own account, or another one.</summary>
    public static void Add()
    {
        if (All.All.Count >= SignIns.Most) { Say.Line("Ten accounts fit on one device. Sign out of one first."); return; }
        var box = new Border();
        ISheet s = null!;
        void Draw()
        {
            var d = All.Device;
            var own = All.All.Any(h => h.Repo.Chosen && !h.Repo.Space.IsOrg);
            box.Child = Col(0, d.Orgs.Count == 0 ? null : Section("Your organizations").Pad(4, 0, 0, 7),
                d.Orgs.Count == 0 ? null : Card([.. d.Orgs.Select(o => (UIElement)ListRow(o.Name, o.Account is { } a ? AccountMenu.Bare(a) : null, null, Mark(new(o.Name, o.Id, o.Logo), 32), null, () => { s.Close(); SigningIn.As(o.Account ?? "", new(o.Name, o.Id, o.Logo)); }).Id("org:" + o.Id))]),
                d.Away ? Small("Your organizations can’t be read now.").Pad(4, 8, 0, 0) : null,
                Card(own ? null : ListRow("Your individual account", "Your own silicons and chats, in no organization.", "user", null, null, () => { s.Close(); SigningIn.Own(); }).Id("add-own"),
                    ListRow("Another Silicon Account", "Somebody else’s, or one you have beside this.", "user-plus", null, null, () => { s.Close(); SigningIn.Begin(null, true); }).Id("add-other")).Pad(0, d.Orgs.Count == 0 ? 0 : 18, 0, 0));
        }
        Draw();
        s = Here.Shell.Sheet("Add an account", box, 440);
        async void Read() { await All.Read(); if (box.IsLoaded) Draw(); }
        Read();
    }

    /// <summary>Which account something goes out from. Nothing with one.</summary>
    public static FrameworkElement? Chooser(Hub now, Action<Hub> pick)
    {
        if (!All.Several) return null;
        var rows = All.Rows.Where(h => h.Repo.Blocked is null).ToList();
        return Row(8, Small("From", Skin.Second, false), Choice([.. rows.Select(h => (h.Places.Account!, h.Repo.Space.Name))], now.Places.Account, v => { if (All.Named(v) is { } h) pick(h); }).Called("From which account").Id("from-account")).Left();
    }
}
