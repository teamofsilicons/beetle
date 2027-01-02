using System.Windows.Automation;

namespace Beetle.App.Org;

/// <summary>
/// What a page about an organization shows, in every state it can be in (docs/organizations.md, section 4): grey lines while
/// nothing is known, a line on top when it couldn't be read anew, nothing that changes something while Silicon Organizations
/// doesn't answer, and a plain sentence where it isn't theirs to see or is gone. Drawn again, the keyboard stays where it was.
/// </summary>
public sealed class OrgView : Border
{
    private readonly OrgRead _read;
    private readonly Func<string> _org;
    private readonly Func<FrameworkElement> _draw;
    private readonly string _gone;
    private bool _over, _soon, _late;

    /// <param name="read">What it is drawn from.</param>
    /// <param name="org">The organization's name now.</param>
    /// <param name="draw">The page, once all it needs is known.</param>
    /// <param name="gone">What is said when the thing it is about isn't there any more.</param>
    public OrgView(OrgRead read, Func<string> org, Func<FrameworkElement> draw, string gone = "It isn’t here any more")
    {
        (_read, _org, _draw, _gone) = (read, org, draw, gone);
        LostKeyboardFocus += (_, _) => { if (_late && !Typing) { _late = false; Draw(); } };
    }

    /// <summary>A field somebody types in is not taken from under their hands. One that searches looks after itself.</summary>
    private bool Typing => IsKeyboardFocusWithin && Keyboard.FocusedElement is TextBox { IsReadOnly: false } b && b.Tag as string != "find";
    private static bool InMenu => Keyboard.FocusedElement is MenuItem or System.Windows.Controls.ContextMenu;

    /// <summary>Several changes at once are drawn once.</summary>
    public void Draw()
    {
        if (_soon || _over) return;
        _soon = true;
        Dispatcher.BeginInvoke(DispatcherPriority.DataBind, () => { _soon = false; Now(); });
    }

    public void Now()
    {
        if (_over) return;
        if (Typing) { _late = true; return; }
        // Not under a menu that stands at one of its buttons: once that is closed.
        if (InMenu) { _ = Task.Delay(300).ContinueWith(_ => Dispatcher.BeginInvoke(Draw), TaskScheduler.Default); return; }
        _late = false;
        this.Swap(_read.State switch
        {
            OrgRead.At.Here => Whole(),
            OrgRead.At.Reads => Lines(),
            OrgRead.At.Missed => OrgParts.Failed(_read.Problem!, () => _ = _read.Again()).Pad(0, 14, 0, 0),
            OrgRead.At.Closed => Shut(_read.Problem!.Saying, "lock-simple"),
            _ => Shut(_gone, "ghost"),
        });
    }

    private FrameworkElement Whole()
    {
        var page = _draw();
        if (_read.Away) Stop(page);
        var old = _read.Old is { } why ? OrgParts.Noted($"This is from before. {why.Saying}", Btn("Try again", Kind.Second).Does(_read.Again).Id("org-again")).Id("org-old") : null;
        var away = _read.Away ? OrgParts.Noted(OrgWords.NotNow(_org())).Id("org-away") : null;
        return old is null && away is null ? page : Col(0, old?.Pad(0, 14, 0, 0), away?.Pad(0, 14, 0, 0), page);
    }

    /// <summary>Only owners and admins can see this; or it is gone.</summary>
    public static FrameworkElement Shut(string words, string icon) => Empty(icon, words, null, Btn("Back", Kind.Second, null, () => { if (Here.Shell.Settings is { } s) s.Back(); else Here.Shell.Go(""); }).Id("org-back")).Id("org-shut").Read();

    /// <summary>Grey lines in the place of a list.</summary>
    public static FrameworkElement Lines(int n = 5)
    {
        FrameworkElement Grey(double w, double h, double r) => Round(null, Skin.Muted, r).Wide(w).Tall(h).Left();
        return Card([.. Enumerable.Range(0, n).Select(i => (UIElement)Row(12, Grey(32, 32, 9).At(v: VerticalAlignment.Center), Col(7, Grey(110 + i * 37 % 70, 11, 5), Grey(190 + i * 53 % 90, 9, 4)).At(v: VerticalAlignment.Center).Grow()).Pad(14, 11))]).Pad(0, 14, 0, 0).Called("Loading").Id("org-lines");
    }

    // ---------- what changes something ----------

    private static readonly DependencyProperty ChangesProperty = DependencyProperty.RegisterAttached("Changes", typeof(bool), typeof(OrgView), new(false));
    /// <summary>It changes something at Silicon Organizations or in Beetle's settings: off while the first doesn't answer.</summary>
    internal static void Marks(UIElement e) => e.SetValue(ChangesProperty, true);
    private static void Stop(DependencyObject at)
    {
        if (at is UIElement e && (bool)e.GetValue(ChangesProperty)) { e.IsEnabled = false; return; }
        foreach (var x in LogicalTreeHelper.GetChildren(at).OfType<DependencyObject>().ToList()) Stop(x);
    }

    public void Close() => _over = true;
}

/// <summary>One of the organization's parts in Settings. It is drawn from what was known of it at once, and read anew.</summary>
public abstract class OrgPart(string title) : RowsPart(title)
{
    protected static readonly Need TheOrg = new("org", "/api/org"), Members = new("members", "/api/org/members"), Teams = new("teams", "/api/org/teams");
    protected Hub Hub { get; } = Here.Hub;
    private readonly MyOrg _org = Here.Repo.Me!.Org!;
    protected MyOrg Org => Hub.Repo.Me?.Org ?? _org;
    protected Can Can => Hub.Repo.Me?.Can ?? Can.None;
    private OrgView? _view;

    /// <summary>What is listened to besides: its model, the list of chats.</summary>
    protected void Redraw() => _view?.Draw();
    /// <summary>At once: something was opened or closed on it.</summary>
    protected void Show() => _view?.Now();

    /// <param name="read">What it is drawn from.</param>
    /// <param name="draw">The page, once all it needs is known.</param>
    /// <param name="gone">What is said when the thing it is about isn't there any more.</param>
    /// <param name="top">What stands above it and isn't drawn again with it: a search.</param>
    protected void Shows(OrgRead read, Func<FrameworkElement> draw, string gone = "It isn’t here any more", FrameworkElement? top = null)
    {
        _view = new OrgView(read, () => Org.Name, draw, gone);
        Body.Child = top is null ? _view : Col(0, top, _view);
        // (What it is about may be known by its name only now.)
        void Heard() { Redraw(); Above<SettingsHub>(this)?.Named(); }
        While(read, r => r.Changed += Heard, r => { r.Changed -= Heard; _view.Close(); });
        _view.Now();
        _ = read.Again();
    }

    /// <summary>Does something, says what came of it, and draws what is so now: also when it didn't work.</summary>
    protected void Try(Func<Task<Did>> what) => Here.Do(async () => { try { OrgBits.Done(await what()); } finally { Redraw(); } });
}

/// <summary>Small things the pages of an organization are made of.</summary>
public static class OrgBits
{
    /// <summary>See <see cref="OrgView"/>.</summary>
    public static T Changes<T>(this T e) where T : UIElement { OrgView.Marks(e); return e; }

    /// <summary>A small button that changes something, and says what went wrong.</summary>
    public static Press Act(string words, Func<Task> run, string? icon = null, Kind kind = Kind.Second, string? name = null) => Btn(words, kind, icon).With(b => { b.MinHeight = 30; b.Padding = new(11, 0, 11, 0); }).Does(run).Called(name ?? words).Changes();

    public static Press Act(string words, Func<Task<Did>> run, string? icon = null, Kind kind = Kind.Second, string? name = null) => Act(words, async () => { Done(await run()); }, icon, kind, name);

    /// <summary>A row that leads somewhere, or begins something that changes it.</summary>
    public static FrameworkElement Way(string title, string icon, Action go, string id, string? about = null, bool danger = false) => ListRow(title, about, icon, null, null, go, danger).Changes().Id(id);

    public static Task<bool> Sure((string Title, string Text, string Yes) w, bool danger = false) => Here.Shell.Confirm(w.Title, w.Text, w.Yes, danger);

    /// <summary>The heading of a part, with what can be done to all of it at its end.</summary>
    public static FrameworkElement Top(string words, params FrameworkElement?[] end)
    {
        var t = Text(words, 13, Skin.Soft, FontWeights.Medium).With(x => AutomationProperties.SetHeadingLevel(x, AutomationHeadingLevel.Level2));
        return end.All(e => e is null) ? t.Pad(4, 22, 0, 7) : Row(6, [t.Grow(), .. end]).Pad(4, 15, 0, 5);
    }
    /// <summary>To the page that has all of it.</summary>
    public static Press More(string words, string to) => new Press { Background = Skin.Clear, Padding = new(9, 0, 7, 0), MinHeight = 28, Content = Row(5, Small(words, Skin.Second, false), Icon("caret-right", 11, Skin.Faint)) }.Called(words).Id("to:" + to).With(b => b.Click += (_, _) => Here.Shell.Go(to));
    public static TextBlock Foot(string words) => Small(words).Pad(4, 8, 4, 0);

    /// <summary>A few numbers beside each other, each with what it counts.</summary>
    public static Border Numbers(IEnumerable<(string N, string Words)> all)
    {
        var row = Row(0);
        foreach (var (n, words) in all)
            row.Children.Add(new Border { BorderBrush = Skin.Line, BorderThickness = new(row.Children.Count == 0 ? 0 : 1, 0, 0, 0), Padding = new(18, 13, 12, 14), Child = Col(0, Text(n, n.Length > 0 && char.IsDigit(n[0]) ? 23 : 15, null, FontWeights.SemiBold, false).With(t => t.MinHeight = 31), Small(words)) }.Called($"{n} {words}").Grow());
        return Round(row, Skin.White, 14, null, Skin.Line).Id("org-numbers");
    }

    /// <summary>A team has no photo of its own.</summary>
    public static FrameworkElement TeamFace(double size) => Round(Icon("users-three", Math.Round(size * 0.56), Skin.Second, true), Skin.Pressed, size * 0.29).Wide(size).Tall(size).At(v: VerticalAlignment.Center);

    /// <summary>Faces beside each other, each with its name and a word below.</summary>
    public static FrameworkElement Faces(IEnumerable<(Who Who, string Name, string About, Brush? Dot, Action Go, string Id)> all) => Fill(new Wrap { Gap = 4 }, all.Select(f =>
        (UIElement)Tap(Col(0, new Avatar(f.Who, 56) { Dot = f.Dot }.Middle(), Text(f.Name, 14, null, FontWeights.Medium, false).Middle().Pad(0, 9, 0, 0), Tiny(f.About).Middle()).Wide(92).Pad(5, 11, 5, 10), f.Go, 15).Called(f.About.Length == 0 ? f.Name : $"{f.Name}, {f.About}").Id(f.Id)));

    /// <summary>A row with who it is for and who made it at its end.</summary>
    public static FrameworkElement End(string words, string? about) => Col(1, Text(words, 13, Skin.Second, null, false).Right(), about.IsBlank() ? null : Tiny(about).Right()).AtMost(190).At(v: VerticalAlignment.Center);

    /// <summary>It was done, with the way back for ten seconds where there is one.</summary>
    public static void Done(Did d) { if (d.Words.Length > 0) Said(d.Words, d.Back); }
    public static void Said(string words, Func<Task>? back) { if (back is null) Say.Line(words); else Say.Line(words, "Undo", () => Here.Do(back)); }
}
