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
            .Group([.. first ?? [], Invited()])
            .Group([mine])
            .Group([.. others, Item("Add an account…", "plus", Add).Id("add-account")])
            .Group([said ? muted ? Item("Unmute this account", "bell", () => Here.Do(async () => { await All.Unmute(hub); Say.Line("You hear from this account again."); })) : Item("Mute this account…", "bell-slash", () => by.Dispatcher.BeginInvoke(() => Mutes(hub).Open(by, true), DispatcherPriority.Background)).Id("mute-account") : null,
                Item("Settings", "gear-six", () => Here.Shell.Go("settings"), keys: "Ctrl+,"),
                hub.Repo.Me?.Org is { } org ? Item($"{org.Name} settings", "buildings", () => Here.Shell.Go("org")).Id("org-settings") : null])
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
            if (!await Allowed(a.Hub)) return;
            s.Close();
            All.Use(a.Hub);
        }).Id("blocked-again")).Right()), 420);
    }

    /// <summary>Whether its organization allows by now what Beetle needs. If not, it is said.</summary>
    public static async Task<bool> Allowed(Hub hub)
    {
        if (!await hub.Repo.Load()) { Say.Line(hub.Repo.Problem ?? "Can’t reach Beetle right now."); return false; }
        if (hub.Repo.Blocked is null) return true;
        Say.Line($"{hub.Repo.Space.Name} still hasn’t allowed it.");
        return false;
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

    /// <summary>What else can be opened on this PC: the organizations they are in, their own account, or another one (Org/Choose.cs).</summary>
    public static void Add() => Here.Shell.Begins("accounts/add");

    /// <summary>At the foot of the pages that fill the window: the others that are here, one more, or none.</summary>
    public static BeetleMenu Another() => new BeetleMenu().Called("Use another account")
        .Group(AccountMenu.Others(All).Where(a => a.Gone is null).Select(a => Line(a.Title, a.Id, Face(a.Face, a.Space, 30, a.Hub), a.Says, () => Open(a)).Id("account:" + a.Id)))
        .Group([Item("Another Silicon Account", "user-plus", () => SigningIn.Begin(null, true)).Id("add-other"), Item(All.Several ? "Sign out of this account" : "Sign out", "sign-out", SettingsPage.SignOut)]);

    /// <summary>Organizations that wait for an answer.</summary>
    private static MenuItem? Invited() => All.Device.Invites is not { Count: > 0 } some ? null
        : Item(some.Count == 1 ? $"{some[0].OrgName} invited you" : $"{some.Count} invitations", "envelope-simple", () => Here.Shell.Go(some.Count == 1 ? $"org/invite/{some[0].Id.Enc()}" : "accounts/add")).Id("invited");

    /// <summary>Which account something goes out from. Nothing with one.</summary>
    public static FrameworkElement? Chooser(Hub now, Action<Hub> pick)
    {
        if (!All.Several) return null;
        var rows = All.Rows.Where(h => h.Repo.Blocked is null).ToList();
        return Row(8, Small("From", Skin.Second, false), Choice([.. rows.Select(h => (h.Places.Account!, h.Repo.Space.Name))], now.Places.Account, v => { if (All.Named(v) is { } h) pick(h); }).Called("From which account").Id("from-account")).Left();
    }
}
