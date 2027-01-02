namespace Beetle.App.Views;

/// <summary>
/// What stands beside the chats while none is open. Without a silicon it is the one step that makes the rest work: to make the
/// first one, or in an organization to ask for one. Which it is can change while one looks at it: a first silicon is let in, a right is given.
/// </summary>
public sealed class Welcome : Border, IDisposable
{
    private readonly Hub _hub = Here.Hub;
    private readonly Spot _spot;
    private string _is = "";

    public Welcome()
    {
        // Asked before it is drawn, so that what is kept is there with it.
        Worn.Beat();
        _spot = new(_hub.Today);
        this.Id("welcome");
        Loaded += (_, _) => { Listen(false); Listen(true); Draw(); };
        Unloaded += (_, _) => Listen(false);
        Draw();
    }
    /// <summary>The picture of the day is on screen, or may be in a moment.</summary>
    internal bool Greets => _spot.Shows is not null || _spot.Waits;
    public void Dispose() { Listen(false); _spot.Dispose(); }
    private void Listen(bool on) { if (on) { _hub.Repo.RailChanged += Draw; _hub.Repo.MeChanged += Draw; } else { _hub.Repo.RailChanged -= Draw; _hub.Repo.MeChanged -= Draw; } }

    private void Draw()
    {
        var repo = _hub.Repo;
        var (org, can) = (repo.Me?.Org, repo.Me?.Can ?? Can.Alone);
        var none = repo.Loaded && (org is null ? repo.Items.Count == 0 : !repo.Items.Any(i => i.IsSilicon));
        var now = !none ? $"chats {repo.Me?.Account?.Who.FirstName} {can.Make} {org}" : repo.Me?.Member == false ? "guest" : org is null ? "first" : can.Make ? $"make {org} {can.Invite}" : $"wait {org} {can.Ask}";
        if (now == _is) return;
        _is = now;
        this.Swap(none ? First(org, can, repo.Me) : Usual(can, repo.Me));
    }

    private static Image Mark_(double size) => new() { Source = Pictures.Decode(SignInPage.Asset("Assets/beetle.png"), 288), Width = size, Height = size };

    private FrameworkElement Usual(Can can, Me? me) => Col(0, new TodayBox(_spot, Mark_(96), me?.Account?.Who.FirstName is { Length: > 0 } name ? $"Hello, {name}" : "Hello"),
        Row(10, can.Make ? Btn("New silicon", Kind.Primary, "sparkle", () => Here.Shell.Go("new")).With(b => b.MinHeight = 38).Id("welcome-make") : null,
            Btn("New chat", Kind.Second, null, NewChat.Open).With(b => b.MinHeight = 38).Id("welcome-chats")).Middle().Pad(0, 20, 0, 0)).At(HorizontalAlignment.Center, VerticalAlignment.Center).Pad(28);

    private FrameworkElement First(MyOrg? org, Can can, Me? me)
    {
        const string what = "A silicon is an AI agent with a name, a memory and work of its own.";
        var mark = org is null ? (FrameworkElement)Mark_(84) : AccountsHere.Mark(new(org.Name, org.Id, org.Logo), 76);
        FrameworkElement Page(string title, string? text, params UIElement?[] acts) => Col(0, [new TodayBox(_spot, mark, null), Heading(title).With(t => t.TextAlignment = TextAlignment.Center).AtMost(420).Pad(0, 18, 0, 0),
            text is null ? null : Text(text, 15, Skin.Second).With(t => t.TextAlignment = TextAlignment.Center).AtMost(400).Pad(0, 7, 0, 0), .. acts]).At(HorizontalAlignment.Center, VerticalAlignment.Center).Pad(28);
        Press Make(string words) => Btn(words, Kind.Primary, "sparkle", () => Here.Shell.Go("new")).With(b => b.MinHeight = 38).Id("welcome-new");
        Press Chat(string words) => Btn(words, Kind.Quiet, null, NewChat.Open).Middle().Pad(0, 7, 0, 0).Id("welcome-chat");
        if (me?.Member == false) return Page($"Hello, {me.Account?.Who.FirstName}", "A silicon someone shares with you shows up here.", Chat("Start a chat with someone you know"));
        if (org is null) return Page("Make your first silicon", what, Make("Make a silicon").Middle().Pad(0, 20, 0, 0), Chat("or start a chat with someone you know"));
        if (can.Make) return Page($"Make {org.Name}’s first silicon", what,
            Row(8, Make("Make a silicon"), can.Invite ? Btn("Invite people", Kind.Second, "user-plus", () => _ = InviteBox.Ask(Here.Hub)).With(b => b.MinHeight = 38).Id("welcome-invite") : null).Middle().Pad(0, 20, 0, 0), Chat($"or start a chat with someone in {org.Name}"));
        return Page($"{org.Name} has no silicons for you yet", null, can.Ask ? Make("Ask for a silicon").Middle().Pad(0, 20, 0, 0) : null, Chat($"{(can.Ask ? "or start" : "Start")} a chat with someone in {org.Name}"));
    }
}

/// <summary>
/// The first silicon has two steps, and this is the first of them: the Home it lives in. It never shows again once there is a Home
/// with something to think with.
/// </summary>
public sealed class FirstHome : Page_
{
    private readonly Hub _hub = Here.Hub;
    private readonly HomeModel _m = new(Here.Hub);
    private readonly MyOrg? _org = Here.Repo.Me?.Org;

    public FirstHome() : base("New silicon", 560)
    {
        if (Here.Repo.Me?.Can.Configure == false)
        {
            Head.Show(false);
            Body.Child = Empty("house-simple", $"{(_org is null ? "Your" : $"{_org.Name}’s")} Home isn’t ready", "Ask an owner or admin.", Btn("Back", Kind.Second, null, () => Here.Shell.Go(""))).Id("home-not-ready");
            return;
        }
        Named = _org is null ? "Your Home" : $"{_org.Name}’s Home";
        this.Id("first-home");
        While(() => _m.Changed += Draw, () => _m.Changed -= Draw);
        Draw();
        _ = _m.Load();
    }

    /// <summary>"1 Your Home · 2 Your silicon", with the one they are at.</summary>
    public static FrameworkElement Steps(MyOrg? org, int at)
    {
        FrameworkElement One(int n, string words)
        {
            var (done, now) = (n < at, n == at);
            return Row(8, Round(done ? Icon("check", 13, Skin.White) : Text($"{n}", 12.5, now ? Skin.White : Skin.Soft, FontWeights.SemiBold).At(HorizontalAlignment.Center, VerticalAlignment.Center), done ? Skin.Good : now ? Skin.Primary : Skin.Pressed, 8).Wide(23).Tall(23), Text(words, 14, now ? Skin.Ink : Skin.Soft, now ? FontWeights.Medium : null, false))
                .Called($"Step {n} of 2, {words}{(done ? ", done" : now ? ", now" : "")}");
        }
        return Row(18, One(1, org is null ? "Your Home" : $"{org.Name}’s Home"), One(2, "Your silicon")).Left().Pad(0, 0, 0, 18).Id("first-steps");
    }

    private void Draw()
    {
        var c = Col(0, Steps(_org, 1), Text(_org is null ? "Your silicons live in your Home and think with the model accounts you connect there." : $"{_org.Name}’s silicons live in this Home and think with the model accounts you connect here. {OrgWords.OneHome(_org.Name)}", 15, Skin.Second).Pad(0, 0, 0, 16));
        if (_m.Problem is { } bad) c.Children.Add(Note(bad, true));
        if (_m.View is not { } v) { c.Children.Add(_m.Problem is null ? new Dots().Left().Pad(4, 20, 0, 0) : Btn("Try again", Kind.Second, null, () => _ = _m.Load(true)).Left()); Body.Swap(c); return; }
        var ready = v.Providers.Any(p => p.Accounts.Any(a => a.Connected));
        c.Children.Add(Card([.. v.Providers.Where(p => p.Plugin is not null || p.Ready).Select(p =>
        {
            var on = p.Accounts.FirstOrDefault(a => a.Connected);
            void Connect() => ConnectSheet.Open(p, p.Accounts.FirstOrDefault(a => !a.Connected)?.Id, () => _ = _m.Load(true));
            return (UIElement)ListRow(p.Name, on?.Name ?? p.About.OrNull() ?? p.Message, null, HomePage.Mark(p.Id, 24), on is null ? Btn("Connect", Kind.Second, null, Connect).Called($"Connect {p.Name}").Id("connect:" + p.Id) : Row(6, Icon("check-circle", 18, Skin.Good, true), Small("Connected", Skin.Good)));
        })]));
        var go = Btn(_org is null ? "Make my Home" : $"Make {_org.Name}’s Home", Kind.Primary).With(b => { b.MinHeight = 42; b.Padding = new(20, 0, 20, 0); b.IsEnabled = ready; }).Id("make-home").Does(async () =>
        {
            await _hub.Repo.LoadHome();
            _hub.Repo.HomeIsMade();
            if (Here.Hub == _hub) Here.Shell.Second();
        });
        c.Children.Add(Row(14, go, ready ? null : Small("Connect at least one.")).Pad(0, 20, 0, 0));
        Body.Swap(c);
    }
}
