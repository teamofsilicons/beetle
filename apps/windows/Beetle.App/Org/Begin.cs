using System.Windows.Automation;

namespace Beetle.App.Org;

/// <summary>One page of those that fill the window: what it holds, and what it can do with the window (<see cref="Begin"/>).</summary>
public abstract class BeginPage
{
    protected Begin On { get; private set; } = null!;
    protected Border Box { get; } = new();
    public virtual double Wide => 560;
    /// <summary>It grows as one goes on, so its head stays where it is. Any other is in the middle of the window.</summary>
    public virtual bool Grows => false;

    internal FrameworkElement Begins(Begin on) { On = on; Open(); return Box; }
    protected abstract void Open();
    /// <summary>It is closed: what it listened to is let go of.</summary>
    public virtual void Gone() { }
}

/// <summary>
/// The pages that fill the window for a moment, because something is decided on them that the rest follows from: how Beetle is
/// used, another account, an organization to make, to choose or to join. What they were opened over stays under them and is
/// there again when they close. At the foot it says whose page it is. (The web's are web/start.js.)
/// <code>Here.Shell.Go("org/new")   Here.Shell.Begins("org/join/" + token)</code>
/// </summary>
public sealed class Begin : Grid, IDisposable
{
    private readonly TextBlock _title = Text("", 28, null, FontWeights.SemiBold);
    private readonly Press _back;
    private readonly Wrap _acts = new() { Gap = 8 };
    private readonly BeginPage _page;
    private Action? _goBack;

    /// <summary>Which page it is: "start", "org/new".</summary>
    public string At { get; }
    /// <summary>Where it leads once that is decided.</summary>
    public string? Then { get; set; }
    /// <summary>There is something to go back to. Who hasn't chosen yet has nothing under it.</summary>
    public bool Closable { get; }
    public bool Over { get; private set; }

    /// <summary>The page a place has, or null when it is another kind of place.</summary>
    public static BeginPage? Page(string where)
    {
        var p = where.Split('/', 3);
        return (p[0], p.ElementAtOrDefault(1), p.ElementAtOrDefault(2)) switch
        {
            ("start", null, _) => new ChoosePage(), ("start", "org", _) => new OrgsPage(), ("blocked", null, _) => new BlockedPage(), ("trust", null, _) => new TrustPage(), ("accounts", "add", _) => new AddPage(),
            ("org", "new", _) => new MakePage(), ("org", "welcome", _) => new WhoElsePage(),
            ("org", "join", { Length: > 0 } link) => new JoinPage(where, Uri.UnescapeDataString(link), null),
            ("org", "invite", { Length: > 0 } id) => new JoinPage(where, null, Uri.UnescapeDataString(id)),
            ("invite", { Length: > 0 } link, _) => new GuestPage(Uri.UnescapeDataString(link)), _ => null,
        };
    }

    public Begin(string at, BeginPage page, bool closable, string? then)
    {
        (At, _page, Closable, Then) = (at, page, closable, then);
        Background = Skin.Canvas;
        this.Id("begin");
        KeyboardNavigation.SetTabNavigation(this, KeyboardNavigationMode.Cycle);
        // The heading is read out as the page opens, and the keyboard goes on from there.
        (_title.Focusable, _title.FocusVisualStyle) = (true, null);
        KeyboardNavigation.SetIsTabStop(_title, false);
        AutomationProperties.SetHeadingLevel(_title, AutomationHeadingLevel.Level1);
        _title.Id("begin-title");
        _back = Btn("Back", Kind.Quiet, "caret-left", () => _goBack?.Invoke()).Id("begin-back").Show(false);
        var top = Row(8, _back, new Border().Grow(), closable ? IconBtn("x", "Close (Esc)", Close, 34, Skin.Second).Id("begin-close") : null).Pad(14, 12, 14, 0).Tall(36);
        var col = Col(0, _title.Pad(0, 0, 0, 22), page.Begins(this), _acts).AtMost(page.Wide + 48).Pad(24, page.Grows ? 40 : 12, 24, 44).At(v: page.Grows ? VerticalAlignment.Top : VerticalAlignment.Center);
        var middle = Fill(new Grid(), [col]);
        var scroll = Scroll(middle);
        // In the middle while all of it fits, and from the top when it doesn't.
        scroll.SizeChanged += (_, e) => middle.MinHeight = Math.Max(0, Math.Floor(e.NewSize.Height) - 1);
        // The sheet on the base, as everywhere. Whose page it is stands below it, on the base, as the foot of the list does.
        Children.Add(Col(0, Paper(Col(0, top, scroll.Grow()), new(8, 0, 8, 8)).Id("begin-paper").Grow(), You()));
    }

    /// <summary>Whose page this is, and the way to another account.</summary>
    private static Border? You()
    {
        if (!Here.Repo.SignedIn || Here.Repo.Me?.Account is not { } me) return null;
        Press other = null!;
        other = Btn("Use another account", Kind.Quiet, null, () => AccountsHere.Another().Open(other, true)).Id("begin-another");
        return new Border
        {
            Child = Row(12, AccountsHere.Face(me.Who, Here.Repo.Space, 32), Col(0, Text(me.Name, 14, null, FontWeights.Medium, false), Tiny(me.Id)).Grow().At(v: VerticalAlignment.Center), other).Pad(18, 1, 10, 9),
        };
    }

    public void Named(string title)
    {
        _title.Text = title;
        this.Called(title);
        // Another step of the same page is another heading: it is read out as well, unless the keyboard has somewhere to go on.
        this.Later(() => { if (!Over && IsVisible && !IsKeyboardFocusWithin) _title.Focus(); }, DispatcherPriority.Input);
    }
    /// <summary>The button at the top left.</summary>
    public void Back(Action? go) { _goBack = go; _back.Show(go is not null); }
    /// <summary>What can be done here, the one way on first.</summary>
    public void Foot(params FrameworkElement?[] acts)
    {
        _acts.Children.Clear();
        Fill(_acts, acts);
        _acts.Show(_acts.Children.Count > 0);
        _acts.Margin = new(0, 26, 0, 0);
    }

    /// <summary>A large button, as the one way on is.</summary>
    public static Press Big(string words, Kind kind, Action? go = null) => Btn(words, kind, null, go).With(b => { b.MinHeight = 42; b.Padding = new(20, 0, 20, 0); });

    public void Go(string where, string? then = null) { if (!Over && !Here.Shell.Begins(where, then)) Here.Shell.Go(where); }
    /// <summary>Back to what was under it. Who still has to choose is asked that.</summary>
    public void Close() { if (!Over) Here.Shell.EndBegin(); }
    public void Dispose() { if (Over) return; Over = true; _page.Gone(); }
}
