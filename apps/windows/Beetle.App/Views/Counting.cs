using System.Net.NetworkInformation;
using System.Windows.Automation;
using System.Windows.Controls.Primitives;

namespace Beetle.App.Views;

/// <summary>What happens in this window, by the names of <see cref="Counted"/>, for the account in use (Core/Measure.cs, which keeps nothing until it may).</summary>
public static class Count
{
    public static readonly DependencyProperty NameProperty = DependencyProperty.RegisterAttached("Name", typeof(string), typeof(Count), new PropertyMetadata(null));
    /// <summary>The name a control without an automation id of its own is counted by.</summary>
    public static T Counts<T>(this T e, string? name) where T : DependencyObject { e.SetValue(NameProperty, name); return e; }

    private static Measure M => Here.Hub.Measure;
    private static bool _told;
    private static OpenMark? _mark;

    /// <summary>Listens to every press in Beetle, once.</summary>
    public static void Start(OpenMark? mark = null)
    {
        _mark = mark;
        Measure.Zone = Sys.PcFacts.Zone;
        EventManager.RegisterClassHandler(typeof(ButtonBase), ButtonBase.ClickEvent, new RoutedEventHandler(Pressed), true);
        EventManager.RegisterClassHandler(typeof(MenuItem), MenuItem.ClickEvent, new RoutedEventHandler(Pressed), true);
        var t = new DispatcherTimer(DispatcherPriority.Background) { Interval = TimeSpan.FromSeconds(1) };
        t.Tick += (_, _) => Beat();
        t.Start();
    }

    private static void Pressed(object sender, RoutedEventArgs e)
    {
        // (A press of something inside of another comes by that one too.)
        if (!ReferenceEquals(sender, e.OriginalSource) || sender is not DependencyObject d) return;
        if ((d.GetValue(NameProperty) as string ?? Counted.Control(AutomationProperties.GetAutomationId(d))) is { } name) M.Control(name);
        d.Dispatcher.BeginInvoke(Look, DispatcherPriority.Background);
    }

    /// <summary>An account is in use now.</summary>
    public static void Begin(Hub h)
    {
        h.Measure.Device = About;
        h.Measure.Begin();
        if (!_told) { _told = true; if (_mark?.Left is { } at) h.Measure.Broke("crash", at); }
        Look();
    }

    private static (string?, double, string?) About()
    {
        string? by = null;
        try
        {
            var on = NetworkInterface.GetAllNetworkInterfaces().Where(n => n.OperationalStatus == OperationalStatus.Up && n.GetIPProperties().GatewayAddresses.Count > 0).Select(n => n.NetworkInterfaceType).ToList();
            by = on.Contains(NetworkInterfaceType.Ethernet) ? "wired" : on.Contains(NetworkInterfaceType.Wireless80211) ? "wifi" : on.Any(x => x is NetworkInterfaceType.Wwanpp or NetworkInterfaceType.Wwanpp2) ? "cellular" : null;
        }
        catch (NetworkInformationException) { }
        return (Environment.OSVersion.Version.Build >= 22000 ? "11" : "10", Here.Shell.ActualWidth, by);
    }

    /// <summary>Where they are now.</summary>
    internal static string? Screen()
    {
        var s = Here.Shell;
        if (CallWindow.Now is { IsActive: true }) return Counted.Screen(Here.Calls.Now is null ? "ringing" : "call");
        return s.Begun is { } b ? Counted.Screen(b.At) : s.Settings is { } at ? Counted.Screen("settings/" + at.At) : s.Chat?.Chat is { } c ? Counted.Chat(c.Silicon, c.Group)
            : Counted.Screen(s.At.Length == 0 || s.At == "home" ? Here.Repo.Loaded && Here.Repo.Items.Count == 0 ? "welcome" : "chats" : s.At);
    }
    private static void Look() { if (Here.Repo.SignedIn) M.Screen(Screen()); }

    private static Measure? _front;
    private static void Beat()
    {
        Worn.Beat();
        // In front or not, and for whom: another account in use is another's.
        var now = Here.Repo.SignedIn && Here.Hub.Foreground && !Here.Hub.Desk.Away ? M : null;
        if (now != _front) { if (_front == M) M.Back(); (_front, var was) = (now, _front); if (now is not null && was != now) now.Front(); }
        if (now is null) return;
        Look();
        M.Tick(M.Card is not null && !Here.Calls.Busy && Under(Here.Shell).OfType<CountCard>().FirstOrDefault()?.Before(Here.Shell) == true);
    }

    /// <summary>How long it takes until a chat can be read.</summary>
    public static void Opens(Chat c)
    {
        var done = M.Clock("open_chat");
        void Drawn() => Here.Shell.Later(() => done(), DispatcherPriority.Loaded);
        if (c.Entries.Count > 0) { Drawn(); return; }
        void Came(Part p) { if (c.Entries.Count == 0 && c.Loading) return; c.Changed -= Came; if (c.Entries.Count > 0) Drawn(); }
        c.Changed += Came;
    }
}

/// <summary>
/// The card that asks whether Beetle may count how somebody uses it, or says that it does: in the list of chats, above its
/// foot. It is a part of the list and no window over it, nothing moves the keyboard to it, and both answers look the same.
/// After an answer a line takes its place for a moment. All of its words are the server's.
/// </summary>
public sealed class CountCard : Border
{
    private readonly Measure _m = Here.Hub.Measure;
    private readonly DispatcherTimer _saying = new() { Interval = TimeSpan.FromSeconds(7) };
    private string _is = "";

    public CountCard()
    {
        this.Id("count-card").Show(false);
        Loaded += (_, _) => { _m.Changed -= Draw; _m.Changed += Draw; Draw(); };
        Unloaded += (_, _) => { _m.Changed -= Draw; _saying.Stop(); };
        _saying.Tick += (_, _) => { _saying.Stop(); _is = ""; Draw(); };
    }

    /// <summary>Whether it is really in front of them: on screen, and under nothing else.</summary>
    public bool Before(Window w)
    {
        if (!IsVisible || ActualHeight <= 0) return false;
        var at = TranslatePoint(new(ActualWidth / 2, ActualHeight / 2), w);
        // (Over words it is the words that are hit, which are no visual of their own.)
        return Above<CountCard>(w.InputHitTest(at) as DependencyObject) == this;
    }

    private void Draw()
    {
        if (_saying.IsEnabled && _m.Words is null) return;
        var w = _m.Words;
        var now = w is null ? "" : $"{_m.Card}|{w}";
        if (now == _is && now.Length > 0) return;
        _saying.Stop();
        _is = now;
        this.Show(w is not null);
        if (w is null) { Child = null; return; }
        Press One(bool yes) => Btn(yes ? w.Yes : w.No, Kind.Second).Called(yes ? w.SpokenYes : w.SpokenNo).Id(yes ? "count-yes" : "count-no").Does(() => Answer(yes)).With(b => { b.HorizontalAlignment = HorizontalAlignment.Stretch; b.Padding = new(2, 0, 2, 0); });
        var (no, yes) = (One(false), One(true));
        var both = new UniformGrid { Columns = 2 };
        no.Margin = new(0, 0, 3, 0);
        yes.Margin = new(3, 0, 0, 0);
        both.Children.Add(no);
        both.Children.Add(yes);
        var link = Small("").With(t => { t.Inlines.Add(new System.Windows.Documents.Run(w.Text + " ")); t.Inlines.Add(CountRows.Link(w.More, w.Link, w.SpokenMore)); });
        Child = Box(Col(0, Text(w.Title, 14, null, FontWeights.SemiBold).With(t => AutomationProperties.SetHeadingLevel(t, AutomationHeadingLevel.Level2)), link.Pad(0, 4, 0, 10), both)).Called(w.Title);
    }
    private static Border Box(FrameworkElement what) => Round(what, Skin.White, 12, new(10, 12, 10, 12), Skin.Line).Pad(8, 4, 8, 8);

    private async Task Answer(bool yes)
    {
        string? said;
        // It couldn't be sent: the card stays.
        try { said = await _m.Answer(yes); } catch (ApiError e) { Say.Line(e.Saying); return; }
        if (said.IsBlank() || _m.Words is not null) return;
        var line = Small("").Read().Id("count-said");
        Child = Box(line);
        this.Show(true);
        _saying.Start();
        // Said after it is there, so that a screen reader hears of it. The keyboard stays where it is.
        line.Text = said;
        line.Called(said!);
        System.Windows.Automation.Peers.UIElementAutomationPeer.CreatePeerForElement(line)?.RaiseAutomationEvent(System.Windows.Automation.Peers.AutomationEvents.LiveRegionChanged);
    }
}

/// <summary>The same in Settings → Privacy: the switch, a copy, and deleting what there is. Gone where nothing is counted.</summary>
public sealed class CountRows : Border
{
    private readonly Measure _m = Here.Hub.Measure;

    public CountRows()
    {
        this.Id("count-rows");
        Loaded += (_, _) => { _m.Changed -= Draw; _m.Changed += Draw; Draw(); _ = _m.Ask(); };
        Unloaded += (_, _) => _m.Changed -= Draw;
        Draw();
    }

    internal static System.Windows.Documents.Hyperlink Link(string words, string to, string? spoken = null)
    {
        var l = Make.Link(words, () => Web.Open(Here.Api.Url(to).AbsoluteUri));
        AutomationProperties.SetName(l, spoken ?? words);
        return l;
    }

    private void Draw()
    {
        this.Show(_m.Rows);
        if (!_m.Rows) { Child = null; return; }
        var (w, off) = (_m.Row, _m.Settled == "organization");
        var about = Small("").With(t => { t.Inlines.Add(new System.Windows.Documents.Run(w.S("about") + " ")); t.Inlines.Add(Link(w["more"].S("text"), w["more"].S("link"))); });
        var turn = Toggle(_m.On && !off, on => Here.Do(async () => { try { await _m.Answer(on); Say.Line(_m.On == on ? w.S(on ? "on" : "off") : w.S("off")); } finally { Draw(); } }), w.S("title")).Id("count-switch");
        turn.IsEnabled = !off;
        this.Swap(Card(
            Row(14, Col(2, Text(w.S("title"), 14.5), about, off ? Small(w.S("organization"), Skin.Ink) : null).Grow(), turn).Pad(14, 10, 14, 11),
            ListRow(w["copy"].S("title"), w["copy"].S("about"), null, click: () => Here.Do(Copy)).Id("count-copy"),
            ListRow(w["remove"].S("title"), w["remove"].S("about"), null, click: () => Here.Do(Remove)).Id("count-remove")));
    }

    private async Task Copy()
    {
        var all = await _m.Copy();
        var d = new Microsoft.Win32.SaveFileDialog { FileName = "what-beetle-counted.json", DefaultExt = "json", Filter = "JSON|*.json" };
        if (d.ShowDialog(Here.Shell) != true) return;
        await File.WriteAllBytesAsync(d.FileName, all);
        Say.Line("Saved.");
    }

    private async Task Remove()
    {
        var w = _m.Row["remove"];
        if (!await Here.Shell.Confirm(w.S("ask"), "", w.S("yes"), true, w.S("no"))) return;
        await _m.Remove();
        Say.Line(w.S("done"));
    }
}

/// <summary>Among an organization's settings, for its owners: whether people there can share how they use Beetle at all. Nothing where this Beetle counts nothing, and for anybody else.</summary>
public sealed class CountForAll : Border
{
    public CountForAll() { this.Id("count-org"); _ = Read(); }

    private async Task Read() { try { Draw(await Here.Api.Get("/api/measure/organization")); } catch (ApiError) { } }

    private void Draw(J j)
    {
        if (!j.B("here")) { Child = null; return; }
        var w = j["text"];
        var about = Small("").With(t => { t.Inlines.Add(new System.Windows.Documents.Run(w.S("about") + " ")); t.Inlines.Add(CountRows.Link(w["more"].S("text"), w["more"].S("link"))); });
        var turn = Toggle(j.B("on"), on => Here.Do(async () =>
        {
            try { j = await Here.Api.Put("/api/measure/organization", J.Obj(("on", on))); Say.Line(w.S(on ? "on" : "off")); } finally { Draw(j); }
        }), w.S("title")).Id("count-org-switch");
        this.Swap(Card(Row(14, Col(2, Text(w.S("title"), 14.5), about).Grow(), turn).Pad(14, 10, 14, 11)).Pad(0, 20, 0, 0));
    }
}
