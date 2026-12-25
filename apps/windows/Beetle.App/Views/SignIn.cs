namespace Beetle.App.Views;

/// <summary>Signing in: the browser does it, and brings the person back.</summary>
public sealed class SignInPage : Grid
{
    private readonly Flex _body = Col(0);
    private static SignInFlow? _flow;
    private static string _server = "";
    private bool _advanced;
    public static event Action? SignedAgain;

    public SignInPage()
    {
        Background = Skin.Canvas;
        Children.Add(_body.At(HorizontalAlignment.Center, VerticalAlignment.Center).Wide(360));
        Show();
    }

    private void Show(string? problem = null, bool waiting = false, bool finishing = false)
    {
        _body.Children.Clear();
        _body.Children.Add(new Image { Source = Pictures.Decode(Asset("Assets/beetle.png"), 200), Width = 84, Height = 84 }.Middle());
        _body.Children.Add(Text("Beetle", 30, null, FontWeights.SemiBold).Middle().Pad(0, 16, 0, 0));
        _body.Children.Add(Text(finishing ? "Signing you in…" : waiting ? "Finish in your browser. You come back here by yourself." : "Your silicons, and everyone you talk to.", 15, Skin.Second).With(t => t.TextAlignment = TextAlignment.Center).Pad(0, 6, 0, 24));
        if (finishing) { _body.Children.Add(new Dots { HorizontalAlignment = HorizontalAlignment.Center }); return; }
        _body.Children.Add(Btn(waiting ? "Open the browser again" : "Sign in", waiting ? Kind.Second : Kind.Primary, null, Begin).With(b => { b.MinHeight = 44; }).Id("sign-in"));
        if (problem is not null) _body.Children.Add(Round(Text(problem, 14, Skin.Bad), Skin.BadSoft, 12, new(13, 10, 13, 10)).Pad(0, 12, 0, 0));
        if (_advanced)
        {
            var box = new Box { Text = Here.Api.Server, Hint = "https://…" };
            box.Done(v =>
            {
                if (!Uri.TryCreate(v.Trim().TrimEnd('/'), UriKind.Absolute, out var u) || !(u.Scheme == "https" || u.IsLoopback)) { Show("A Beetle’s address starts with https://"); return; }
                Here.Api.Server = $"{u.Scheme}://{u.Authority}";
                Here.Hub.Prefs["server"] = Here.Api.Server;
                Say.Line($"Signs in to {u.Authority} now.");
            }, true);
            _body.Children.Add(Col(5, Small("Beetle’s address"), box).Pad(0, 18, 0, 0));
        }
        else _body.Children.Add(Btn("Another Beetle", Kind.Quiet, null, () => { _advanced = true; Show(problem, waiting); }).Middle().Pad(0, 10, 0, 0));
    }

    public static byte[] Asset(string path)
    {
        using var s = Application.GetResourceStream(new Uri(path, UriKind.Relative))!.Stream;
        using var m = new MemoryStream();
        s.CopyTo(m);
        return m.ToArray();
    }

    private void Begin()
    {
        _flow = new SignInFlow();
        _server = Here.Api.Server;
        Ui.Web.Open(_flow.Address(_server));
        Show(waiting: true);
    }

    /// <summary>Signed in already, and once more: for the apps Beetle did not ask for before.</summary>
    public static void Again()
    {
        _flow = new SignInFlow();
        _server = Here.Api.Base;
        Ui.Web.Open(_flow.Address(_server));
        Say.Line("Finish in your browser. You come back here by yourself.");
    }

    /// <summary>The browser's link back. Only a sign-in begun here is finished here.</summary>
    public static async Task Returned(string link)
    {
        var (code, problem) = SignInFlow.Read(link);
        if (Here.Repo.SignedIn)
        {
            if (_flow is not { } again || code is null && problem is null) return;
            if (code is null) { Say.Line(problem!); return; }
            _flow = null;
            try { await Here.Repo.RedeemAgain(_server, code, again.Verifier); await Here.Hub.Access.Load(true); Say.Line("Signed in again."); SignedAgain?.Invoke(); }
            catch (ApiError e) { Say.Line(e.Saying); }
            return;
        }
        var page = (Here.Shell.Content as Grid)?.Children.OfType<SignInPage>().FirstOrDefault();
        if (page is null || code is null && problem is null) return;
        if (_flow is not { } flow) { page.Show("That sign-in was started elsewhere. Press Sign in to start here."); return; }
        if (code is null) { page.Show(problem); return; }
        _flow = null;
        page.Show(finishing: true);
        try
        {
            await Here.Repo.Redeem(_server, code, flow.Verifier);
            App.Began();
            Here.Shell.SignedIn();
        }
        catch (ApiError e) { page.Show(e.Saying); }
    }
}
