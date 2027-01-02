namespace Beetle.App.Views;

/// <summary>While nobody is signed in: the browser signs them in, and brings them back.</summary>
public sealed class SignInPage : Grid
{
    private readonly Flex _body = Col(0);
    private bool _advanced;

    /// <summary>The one on screen.</summary>
    public static SignInPage? Now => Here.Shell?.SignIn;

    public SignInPage()
    {
        Background = Skin.Canvas;
        Children.Add(Paper(Fill(new Grid(), [_body.At(HorizontalAlignment.Center, VerticalAlignment.Center).Wide(360)]), new(8, 0, 8, 8)).Id("sign-in-paper"));
        Show();
    }

    /// <summary>The only account there was has ended, and why.</summary>
    internal void Say_(Gone g) => Show(g.Why switch { "ended" or "signed_out" => "You’ve been signed out. Sign in again and you’re back where you were.", _ => string.Join(". ", AccountMenu.Over(g).Title, AccountMenu.Over(g).Words.Split(". ")[0].TrimEnd('.') + ".") }, plain: g.Why == "left");

    internal void Show(string? problem = null, bool waiting = false, bool finishing = false, bool plain = false)
    {
        _body.Children.Clear();
        _body.Children.Add(new Image { Source = Pictures.Decode(Asset("Assets/mark.png"), 200), Width = 84, Height = 84 }.Middle());
        _body.Children.Add(Text("Beetle", 30, null, FontWeights.SemiBold).Middle().Pad(0, 16, 0, 0));
        _body.Children.Add(Text(finishing ? "Signing you in…" : waiting ? "Finish in your browser. You come back here by yourself." : "Your silicons, and everyone you talk to.", 15, Skin.Second).With(t => t.TextAlignment = TextAlignment.Center).Pad(0, 6, 0, 24));
        if (finishing) { _body.Children.Add(new Dots { HorizontalAlignment = HorizontalAlignment.Center }); return; }
        _body.Children.Add(Btn(waiting ? "Open the browser again" : "Sign in", waiting ? Kind.Second : Kind.Primary, null, () => { SigningIn.Begin(); Show(waiting: true); }).With(b => { b.MinHeight = 44; }).Id("sign-in"));
        // That they left is what they wanted: nothing went wrong.
        if (problem is not null && plain) _body.Children.Add(Text(problem, 14, Skin.Second).With(t => t.TextAlignment = TextAlignment.Center).Pad(0, 12, 0, 0).Id("sign-in-said"));
        else if (problem is not null) _body.Children.Add(Round(Text(problem, 14, Skin.Bad), Skin.BadSoft, 12, new(13, 10, 13, 10)).Pad(0, 12, 0, 0));
        if (_advanced)
        {
            var box = new Box { Text = Here.Api.Server, Hint = "https://…" };
            box.Done(v =>
            {
                if (!Uri.TryCreate(v.Trim().TrimEnd('/'), UriKind.Absolute, out var u) || !(u.Scheme == "https" || u.IsLoopback)) { Show("A Beetle’s address starts with https://"); return; }
                Here.Api.Server = $"{u.Scheme}://{u.Authority}";
                Here.Accounts.Prefs["server"] = Here.Api.Server;
                Say.Line($"Signs in to {u.Authority} now.");
            }, true);
            _body.Children.Add(Col(5, Small("Beetle’s address"), box).Pad(0, 18, 0, 0));
        }
        else _body.Children.Add(Btn("Another Beetle", Kind.Quiet, null, () => { _advanced = true; Show(problem, waiting, plain: plain); }).Middle().Pad(0, 10, 0, 0));
    }

    /// <summary>A file of Beetle's own. Its address names Beetle: a short one is looked for in the program that runs, which in the tests is another.</summary>
    public static byte[] Asset(string path)
    {
        using var s = Application.GetResourceStream(new Uri($"pack://application:,,,/Beetle;component/{path}"))!.Stream;
        using var m = new MemoryStream();
        s.CopyTo(m);
        return m.ToArray();
    }
}

/// <summary>
/// Through Silicon Accounts in the browser, and back: for the first account, one more, or one that is here already and is
/// asked for once more. Silicon Accounts asks which account, and can't be told: so Beetle says it before.
/// </summary>
public static class SigningIn
{
    private static SignInFlow? _flow;
    private static string _server = "";
    private static string? _meant, _then;

    /// <summary>One that was here already has a newer sign-in, which may open more than the old one.</summary>
    public static event Action<Hub>? Renewed;

    /// <param name="meant">The account they were asked to choose.</param>
    /// <param name="add">One more, or one of several: Silicon Accounts asks which, also of somebody who is signed in there.</param>
    /// <param name="then">The page that goes on once they are back: "org/welcome".</param>
    public static void Begin(string? meant = null, bool add = false, string? then = null)
    {
        (_flow, _meant, _then) = (new SignInFlow(), meant.OrNull(), then);
        _server = Here.Repo.SignedIn ? Here.Api.Base : Here.Api.Server;
        Ui.Web.Open(_flow.Address(_server, add, _meant));
        if (Here.Repo.SignedIn || Here.Shell.Begun is not null) Say.Line("Finish in your browser. You come back here by yourself.");
    }

    /// <summary>Signed in already, and once more: for the apps Beetle did not ask for before.</summary>
    public static void Again(Hub of, string? then = null)
    {
        if (of.Session.Current?.AccountId is not { } id) return;
        if (Here.Accounts.All.Count > 1) As(id, of.Repo.Space, "Sign in again", then); else Begin(id, false, then);
    }

    internal static FrameworkElement Choose(string id) => new TextBlock { FontFamily = Skin.Font, FontSize = 14.5, Foreground = Skin.Second, TextWrapping = TextWrapping.Wrap }.With(t =>
    {
        t.Inlines.Add("Choose ");
        t.Inlines.Add(new System.Windows.Documents.Run(AccountMenu.Bare(id)) { FontWeight = FontWeights.SemiBold, Foreground = Skin.Ink });
        t.Inlines.Add(" on the next page.");
    });

    /// <summary>One certain account: which one is said first.</summary>
    public static void As(string id, Space space, string? title = null, string? then = null)
    {
        ISheet s = null!;
        s = Here.Shell.Sheet(title ?? $"Sign in to {(space.IsOrg ? space.Name : AccountMenu.Bare(id))}", Col(18, Choose(id), Row(8, Btn("Cancel", Kind.Second, null, () => s.Close()), Btn("Continue", Kind.Primary, null, () => { s.Close(); Begin(id, true, then); }).Id("sign-in-go")).Right()), 400);
    }

    /// <summary>Their own one, of which this PC knows nothing. It is told from one of an organization by its name.</summary>
    public static void Own()
    {
        ISheet s = null!;
        s = Here.Shell.Sheet("Your individual account", Col(18, Text("On the next page, choose the account that is only yours. It has no organization after its name.", 14.5, Skin.Second),
            Row(8, Btn("Cancel", Kind.Second, null, () => s.Close()), Btn("Continue", Kind.Primary, null, () => { s.Close(); Begin(null, true); }).Id("sign-in-go")).Right()), 400);
    }

    /// <summary>The browser's link back. Only a sign-in begun here is finished here.</summary>
    public static async Task Returned(string link)
    {
        var (code, problem) = SignInFlow.Read(link);
        if (code is null && problem is null) return;
        var page = SignInPage.Now;
        if (_flow is not { } flow) { page?.Show("That sign-in was started elsewhere. Press Sign in to start here."); return; }
        // Cancelled there, or refused: they are where they were.
        if (code is null) { if (page is not null) page.Show(problem); else Say.Line(problem!); return; }
        _flow = null;
        page?.Show(finishing: true);
        try
        {
            var r = await Here.Accounts.Redeem(_server, code, flow.Verifier, _meant);
            if (r.Meant is { } m) Say.Line($"You signed in as {AccountMenu.Bare(r.Hub.Session.Current?.AccountId ?? "")}, not {AccountMenu.Bare(m)}.", "Try again", () => As(m, Here.Accounts.Ended.FirstOrDefault(e => e.Id == m)?.Space ?? Here.Accounts.Device.Orgs.Where(o => o.Account == m).Select(o => new Space(o.Name, o.Id, o.Logo)).FirstOrDefault() ?? Space.Own));
            MakeOrg.Opened(Here.Accounts, r.Hub.Session.Current?.AccountId);
            // Another one than was meant has no use for that page.
            if (r.Meant is null && _then is { } then) Here.Shell.Go(then);
            if (r.New) return;
            await r.Hub.Access.Load(true);
            if (r.Meant is null && _meant is not null) Say.Line("Signed in again.");
            Renewed?.Invoke(r.Hub);
        }
        catch (ApiError e) { if (SignInPage.Now is { } p) p.Show(e.Saying); else Say.Line(e.Saying); }
    }
}
