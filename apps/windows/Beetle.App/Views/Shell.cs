using System.Windows.Interop;
using Beetle.App.Sys;
using Beetle.App.Talk;

namespace Beetle.App.Views;

/// <summary>Something open over the window.</summary>
public interface ISheet
{
    void Close();
    /// <summary>Another title, while it is open.</summary>
    void Name(string title);
}

/// <summary>Beetle's window: the chats on the left, and what is chosen beside them.</summary>
public sealed class Shell : Window
{
    private readonly Grid _root = new(), _main = new(), _over = new(), _hub = new(), _begin = new(), _fills = new();
    private readonly Border _side = new() { Width = 312, Background = Skin.Canvas };
    private readonly Border _page = new() { Background = Skin.White };
    // Under a chat's name and above what is said: at the foot they would lie over the message box, and its buttons could not be pressed.
    private readonly StackPanel _lines = new() { VerticalAlignment = VerticalAlignment.Top, HorizontalAlignment = HorizontalAlignment.Center };
    private readonly Border _top = new();
    private readonly List<Sheet_> _sheets = [];
    private SideBar? _bar;

    /// <summary>What is on the right: "" (nothing chosen), "chat", "new". Settings lie over it, whatever it is.</summary>
    public string At { get; private set; } = "";
    public ChatView? Chat => _page.Child as ChatView;
    /// <summary>The picture of the day has the greeting, so the list needn't say it.</summary>
    internal void Greeted() => _bar?.Unsay();
    internal bool Greets => _page.Child is Welcome { Greets: true } && Begun is null;

    /// <param name="quiet">Started with Windows: in the taskbar only, until it is clicked.</param>
    public Shell(bool quiet = false)
    {
        Title = "Beetle";
        Icon = System.Windows.Media.Imaging.BitmapFrame.Create(new Uri("pack://application:,,,/Beetle;component/Assets/beetle.ico"));
        Background = Skin.Canvas;
        FontFamily = Skin.Font;
        FontSize = 15;
        Foreground = Skin.Ink;
        MinWidth = 640;
        MinHeight = 480;
        UseLayoutRounding = true;
        TextOptions.SetTextFormattingMode(this, TextFormattingMode.Ideal);
        TextOptions.SetTextHintingMode(this, TextHintingMode.Fixed);
        Place(quiet);
        _main.ColumnDefinitions.Add(new() { Width = GridLength.Auto });
        _main.ColumnDefinitions.Add(new());
        // The list is the base, and what is open lies on it. Windows' own title bar has the base's colour: the sheet begins right under it.
        var paper = Paper(_page, new(0, 0, 8, 8)).Id("paper");
        Grid.SetColumn(paper, 1);
        _main.Children.Add(_side);
        _main.Children.Add(paper);
        // Each of these lies over the one before it: the chats, Settings, what fills the window for a moment.
        _root.Children.Add(Col(0, _top, Fill(_fills, [_main, _hub, _begin]).Grow()));
        _root.Children.Add(_over);
        _root.Children.Add(_lines);
        Content = _root;
        var (accounts, updates, pcs, calls) = (Here.Accounts, Here.Updates, Here.Pcs, Here.Calls);
        Say.Said += Line;
        accounts.Changed += Counted;
        updates.Changed += Strips_;
        pcs.Changed += Strips_;
        calls.Changed += CallNow;
        // A call says that it is over a moment after it ended: there may be no window by then.
        Closed += (_, _) => { Say.Said -= Line; accounts.Changed -= Counted; updates.Changed -= Strips_; pcs.Changed -= Strips_; calls.Changed -= CallNow; };
        Activated += (_, _) => { Here.Hub.Foreground = true; Worn.Beat(); Covers(); _ = Here.Hub.Access.Load(); if (Chat is { } c) { c.Chat.Resumed(); Here.Repo.Focus(c.Chat.Key, c.Chat.Cid); if (Here.Hub.Attention.InFront) Toasts.Clear(Here.Hub, c.Chat.Key); } };
        Deactivated += (_, _) => { Here.Hub.Foreground = ChatWindow.AnyActive; if (!Here.Hub.Foreground) Here.Repo.Focus(null, null); };
        SourceInitialized += (_, _) => Native.Frame(this, 0xF8F8F8);
        void Sides() { _side.Width = ActualWidth < 820 ? 256 : 312; _lines.Margin = new((_side.IsVisible ? _side.Width : 0) + 12, 68, 12, 0); }
        SizeChanged += (_, _) => Sides();
        _side.IsVisibleChanged += (_, _) => Sides();
        Closing += Closes;
        StateChanged += (_, _) => Sized();
        PreviewKeyDown += Shortcuts;
        KeyDown += (_, e) => { if (Escapes(this, e) && Settings is null && Begun is null && _over.Children.Count == 0 && Chat is { } c) { e.Handled = true; if (!c.Back()) CloseChat(); } };
        Shown();
    }

    // ---------- where the window is ----------

    private bool _max, _toMax;
    private void Place(bool quiet)
    {
        var p = Here.Accounts.Prefs["window"];
        Width = Math.Clamp(p.D("w") ?? 1160, 640, Math.Max(700, SystemParameters.VirtualScreenWidth));
        Height = Math.Clamp(p.D("h") ?? 780, 480, Math.Max(500, SystemParameters.VirtualScreenHeight));
        // Where it was, unless that screen is gone.
        if (p.D("x") is { } x && p.D("y") is { } y && x > SystemParameters.VirtualScreenLeft - Width + 120 && x < SystemParameters.VirtualScreenLeft + SystemParameters.VirtualScreenWidth - 120 && y >= SystemParameters.VirtualScreenTop && y < SystemParameters.VirtualScreenTop + SystemParameters.VirtualScreenHeight - 80)
            { Left = x; Top = y; }
        // Minimised, a window has no screen to be in the middle of: it is said where that is.
        else if (quiet) { var a = SystemParameters.WorkArea; (Left, Top) = (a.Left + Math.Max(0, (a.Width - Width) / 2), a.Top + Math.Max(0, (a.Height - Height) / 2)); }
        else WindowStartupLocation = WindowStartupLocation.CenterScreen;
        _max = p.B("max");
        if (quiet) (WindowState, ShowActivated, _toMax) = (WindowState.Minimized, false, _max);
        else if (_max) WindowState = WindowState.Maximized;
    }

    /// <summary>Whether it fills the screen is kept while it is minimised. Started in the taskbar, Windows doesn't know that it did: the first click says it.</summary>
    private void Sized()
    {
        if (WindowState == WindowState.Minimized) return;
        if (_toMax && WindowState == WindowState.Normal) Dispatcher.BeginInvoke(() => WindowState = WindowState.Maximized);
        else _max = WindowState == WindowState.Maximized;
        _toMax = false;
    }

    private bool _closing, _asking;
    private async void Closes(object? s, System.ComponentModel.CancelEventArgs e)
    {
        var b = RestoreBounds;
        if (!b.IsEmpty) Here.Accounts.Prefs["window"] = J.Obj(("x", b.X), ("y", b.Y), ("w", b.Width), ("h", b.Height), ("max", _max));
        if (_closing || !Talk.OpenWindow.Any && Here.Pcs.Running.Count == 0) return;
        e.Cancel = true;
        if (_asking) return;
        _asking = true;
        try
        {
            // Not while Windows is still in the middle of closing it.
            await Dispatcher.Yield();
            // Something typed in an open document goes with it: that window asks first.
            if (await Talk.OpenWindow.Keeps()) return;
            if (Here.Pcs.Running.Count > 0 && !await Confirm("Close Beetle?", $"{Words.Listed(Here.Pcs.Running.Select(i => i.Silicon.Label).Distinct().ToList())} still works on this PC. Closing ends that.", "Close and stop", true)) return;
        }
        finally { _asking = false; }
        _closing = true;
        Close();
    }

    // ---------- signed in or not ----------

    /// <summary>The way to sign in, while nobody is.</summary>
    internal SignInPage? SignIn => _fills.Children.OfType<SignInPage>().FirstOrDefault();

    private void Shown()
    {
        CloseSheets();
        CloseSettings();
        if (Here.Repo.SignedIn)
        {
            if (SignIn is { } page) _fills.Children.Remove(page);
            _bar ??= new SideBar(this);
            _side.Child = _bar;
            if (_page.Child is null) Place_("");
            Choosing();
        }
        else
        {
            Leave();
            if (SignIn is null) _fills.Children.Insert(2, new SignInPage());
        }
        Strips_();
    }

    /// <summary>Another account is about to be in use: what is on screen of this one lets go of it, while it still is the one in use. What was being written is kept.</summary>
    public void Leave()
    {
        Uncover();
        CloseSheets();
        CloseSettings();
        Papers.Away();
        ChatWindow.CloseAll();
        LeavePage();
        _page.Child = null;
        _bar = null;
        _side.Child = null;
        At = "";
    }

    // The chat another account is switched to for.
    private string? _to;

    /// <summary>
    /// The account in use is shown: its chats, and none of them open, so that nothing is read by starting Beetle or by changing
    /// accounts. Only after an update that they pressed are they where they were. Nobody signed in: the way to sign in.
    /// </summary>
    public void SignedIn()
    {
        Shown();
        Counted();
        if (_to is { } wanted) OpenChat(wanted);
        else if (Here.Repo.SignedIn)
        {
            var p = Here.Hub.Prefs;
            if (Stay.Where(p["stays"], DateTimeOffset.UtcNow) is { } key && Here.Repo.Item(key) is not null) OpenChat(key);
            // (Until now the last chat was kept here.)
            foreach (var old in new[] { "stays", "chat" }) if (!p[old].IsNull) p[old] = J.Null;
        }
        if (Here.Repo.SignedIn) _ = InNote.Show(false);
    }

    /// <summary>Beetle is about to put a newer one in its place, which opens the same chat.</summary>
    internal void Stays() { if (Here.Repo.SignedIn && Chat is { } c) Here.Hub.Prefs["stays"] = Stay.At(c.Chat.Key, DateTimeOffset.UtcNow); }

    private void Counted()
    {
        // All accounts' that aren't muted. The list and its numbers can change many times at once: it is drawn when they have.
        if (_counts) return;
        _counts = true;
        Dispatcher.BeginInvoke(DispatcherPriority.DataBind, () => { _counts = false; Count(); });
    }
    private bool _counts;

    private void Count()
    {
        var n = Here.Accounts.Unread;
        Title = $"{(n > 0 ? $"({n}) " : "")}{(Here.Repo.Space.IsOrg ? $"{Here.Repo.Space.Name} · Beetle" : "Beetle")}";
        TaskBar.Count(this, n);
        JumpLists.Set(Here.Repo.Items);
        Choosing();
    }

    // ---------- what fills the window for a moment (Org/Begin.cs) ----------

    public Begin? Begun => _begin.Children.OfType<Begin>().FirstOrDefault();
    /// <summary>They haven't said how they will use Beetle: until then there is nothing else.</summary>
    private static bool Chooses => Here.Repo.SignedIn && Here.Repo.Me?.Start == "choose";

    /// <summary>Their organization doesn't allow an app that Beetle needs: nothing else of this account can be shown until it does.</summary>
    private static bool Blocked => Here.Repo is { SignedIn: true, Blocked: not null };

    /// <summary>When they were born or the terms come first, or their account can't be used now: until then there is nothing else of it (Trust/TrustPage.cs).</summary>
    private static bool Must => Here.Repo.SignedIn && Here.Hub.Trust.Must;

    /// <summary>Opens a page that fills the window: "accounts/add", "org/new", "org/join/…". False when that is another kind of place.</summary>
    /// <param name="where">Which one.</param>
    /// <param name="then">Where it leads once they have chosen.</param>
    public bool Begins(string where, string? then = null)
    {
        if (Begin.Page(where) is not { } page) return false;
        if (where == "trust" && !Must) return true;
        // What they came for waits until that is settled. Another account they can go to at any time.
        if (Must && where is not ("trust" or "accounts/add"))
        {
            if (Begun is { At: "trust" } first) { first.Then = where; return true; }
            (where, then, page) = ("trust", where, new TrustPage());
        }
        CloseSheets();
        CloseSettings();
        var was = Begun;
        // The one before lets go first: both may listen to the same.
        was?.Dispose();
        _begin.Children.Clear();
        _begin.Children.Add(new Begin(where, page, (!Chooses || Must) && where is not ("blocked" or "trust"), then ?? was?.Then));
        // Nothing under it is read out, or reached with the keyboard.
        foreach (UIElement e in _fills.Children) if (e != _begin) e.Visibility = Visibility.Hidden;
        Covers();
        return true;
    }

    private void Uncover()
    {
        if (Begun is not { } b) return;
        b.Dispose();
        _begin.Children.Clear();
        foreach (UIElement e in _fills.Children) e.Visibility = Visibility.Visible;
        Covers();
    }

    /// <summary>Back to what was under it.</summary>
    public void EndBegin()
    {
        if (Begun is null) return;
        Uncover();
        if (Blocked) Begins("blocked");
        else if (Must) Begins("trust");
        else if (Chooses) Begins("start");
        else if (Chat is { } c) c.Composer.Focus_();
        else _bar?.MoveFocus(new TraversalRequest(FocusNavigationDirection.First));
    }

    /// <summary>The first choice is asked for, or was made: here, or on another device of theirs.</summary>
    private void Choosing()
    {
        // (Over another page that fills the window it waits: they may be on their way to another account.)
        if (Blocked) { if (Begun is null or { At: "start" }) Begins("blocked"); }
        else if (Must)
        {
            if (Begun?.At is "trust" or "accounts/add") return;
            // Nothing of the account is left on screen, here or in a window of its own.
            var then = Begun?.At is null or "start" or "blocked" ? null : Begun.At;
            ChatWindow.CloseAll();
            if (Chat is not null) Place_("");
            Begins("trust", then);
        }
        else if (Begun is { At: "blocked" or "trust" } was) { Papers.Away(); EndBegin(); if (was.Then is { } on) Go(on); }
        else if (Chooses) { if (Begun is null) Begins("start"); }
        else if (Begun is { At: "start" } b && Here.Repo.Me is { Start: null }) { EndBegin(); if (b.Then is { } then) Go(then); }
    }

    // ---------- going places ----------

    private void LeavePage() { if (_page.Child is ChatView c) c.Close(); else (_page.Child as IDisposable)?.Dispose(); }

    public void Go(string where)
    {
        if (!Here.Repo.SignedIn || Begins(where) || Blocked || Must) return;
        // They came by a link to one silicon. Now they want one of their own, or a Home: how they use Beetle is asked first.
        if (Here.Repo.Me?.Start == "later" && where is "new" or "home") { Begins("start", where); return; }
        if (!Chooses) Uncover();
        if (where == "org/in") { _ = InNote.Show(true); return; }
        Place_(where);
    }

    /// <summary>To make a silicon, once its Home has something to think with.</summary>
    internal void Second() => Place_("new", true);

    private void Place_(string where, bool second = false)
    {
        CloseSheets();
        if (SettingsAt.Of(where) is { } at) { OpenSettings(at); return; }
        CloseSettings();
        LeavePage();
        At = where;
        var parts = where.Split('/', 3);
        _page.Child = parts[0] switch
        {
            // Who can't make one asks for it, unless it is already theirs to finish.
            "new" when parts.Length == 1 && Here.Repo.Me is { Org: not null, Can: { Make: false, Ask: true } } => new AskPage(),
            "new" when parts.Length == 1 && !second && Here.Repo.HomeFirst => new FirstHome(),
            "new" => new CreatePage(parts.ElementAtOrDefault(1), second),
            _ => new Welcome(),
        };
        _bar?.Mark();
    }

    /// <param name="key">The chat.</param>
    /// <param name="of">The account it is of, when that isn't the one in use: then it is from here on.</param>
    public void OpenChat(string key, Hub? of = null)
    {
        if (!Here.Repo.SignedIn || key.Length == 0) return;
        if (of is not null && of != Here.Hub)
        {
            _to = key;
            try { Here.Accounts.Use(of); } finally { _to = null; }
            return;
        }
        if (Must) return;
        if (!Chooses) Uncover();
        if (ChatWindow.Raise(key)) return;
        if (Here.Repo.Item(key) is { Unfinished: true, Handle: { } h }) { Go("new/" + h); return; }
        CloseSheets();
        CloseSettings();
        if (Chat?.Chat.Key == key) { Chat.Composer.Focus_(); return; }
        LeavePage();
        At = "chat";
        var v = new ChatView(Here.Hub.Chats.Of(key));
        Views.Count.Opens(v.Chat);
        _page.Child = v;
        Toasts.Clear(Here.Hub, key);
        _bar?.Mark();
        v.Start();
    }

    // ---------- Settings, over all of it ----------

    public SettingsHub? Settings => _hub.Children.OfType<SettingsHub>().FirstOrDefault();

    /// <summary>The chat under them stays as it is. Empty: where they were last.</summary>
    private void OpenSettings(string at)
    {
        if (Settings is { } open) open.Show(at);
        else _hub.Children.Add(new SettingsHub(at, CloseSettings));
        Covers();
    }
    public void CloseSettings() { if (Settings is not { } s) return; _hub.Children.Remove(s); s.Dispose(); Covers(); }

    /// <summary>Whether something lies over the chat in front of them: what comes for it meanwhile is not read, and is when they are back at it.</summary>
    private void Covers()
    {
        var w = ChatWindow.Active;
        var now = w is not null ? w.Over.Children.Count > 0 : _over.Children.Count > 0 || Settings is not null || Begun is not null;
        if (Here.Hub.Covered == now) return;
        Here.Hub.Covered = now;
        if (now) _ = Here.Repo.Refocus();
        else if (Here.Hub.Foreground && (w is not null ? w.View.Chat : Chat?.Chat) is { } c)
        {
            // Only what came meanwhile is read anew.
            if (Here.Repo.Item(c.Key)?.Unread > 0) c.Resumed(); else Here.Repo.Focus(c.Key, c.Cid);
        }
    }
    internal void Looks() => Covers();

    /// <summary>Esc in the end: no chat is open, and the keyboard is in the list on the one that was. What was typed stays as its draft.</summary>
    public void CloseChat()
    {
        if (Chat?.Chat.Key is not { } key) return;
        Place_("");
        _bar?.To(key);
    }

    /// <summary>A press on Esc that nothing in this window took for itself. (In a menu or a picker it is theirs, and held down it is still one press.)</summary>
    internal static bool Escapes(Window w, KeyEventArgs e) => e is { Handled: false, IsRepeat: false, Key: Key.Escape } && Keyboard.Modifiers == ModifierKeys.None && In(w, e);
    private static bool In(Window w, KeyEventArgs e) => e.OriginalSource is not DependencyObject o || PresentationSource.FromDependencyObject(o) is not { } at || at == PresentationSource.FromVisual(w);

    /// <summary>The chat that is open, drawn anew: its words have another size now. What is being written is kept.</summary>
    public void Again()
    {
        if (Chat?.Chat.Key is not { } key) return;
        LeavePage();
        var v = new ChatView(Here.Hub.Chats.Of(key));
        _page.Child = v;
        v.Start();
    }

    /// <summary>A silicon of their organization isn't theirs to use any more. Who talks with it now is told why it went; from the list it goes by itself.</summary>
    internal async void Taken(RailItem i)
    {
        if (Chat?.Chat.Key != i.Key && !ChatWindow.Shows(i.Key)) return;
        var hub = Here.Hub;
        ChatWindow.Close(i.Key);
        LeaveChat(i.Key);
        // One that was removed for everybody is gone for another reason.
        try { await hub.Api.Get($"/api/silicons/{i.Handle?.Enc()}"); return; } catch (ApiError e) { if (e.Code != "no_right" || Here.Hub != hub) return; }
        var (title, words) = OrgWords.Taken(i.Name, Here.Repo.Space.Name);
        ISheet s = null!;
        s = Sheet(title, Col(18, Text(words, 14.5, Skin.Second), Btn("OK", Kind.Primary, null, () => s.Close()).Right().Id("taken-ok")), 420);
    }

    /// <summary>A chat that is gone, or is shown in a window of its own.</summary>
    public void LeaveChat(string key) { if (Chat?.Chat.Key == key) Place_(""); }

    public void Raise()
    {
        if (!IsVisible) Show();
        Native.Back(this);
        Activate();
        Native.Front(this);
    }

    // ---------- over the window ----------

    private sealed class Sheet_ : ISheet
    {
        public required Grid Box;
        /// <summary>What it lies over: Beetle's window, or a chat's own.</summary>
        public required Grid On;
        public required Action Closes;
        public TextBlock? Title;
        public Action? After;
        public IInputElement? Was;
        public void Close() => Closes();
        public void Name(string title) { Box.Called(title); if (Title is { } t) t.Text = title; }
    }

    public ISheet Sheet(string title, FrameworkElement content, double width = 440, Action? closed = null)
    {
        Sheet_ me = null!;
        var name = Ui.Make.Title(title);
        me = Over(Card_(name, content, width, () => me.Close()), title, closed);
        me.Title = name;
        return me;
    }

    /// <summary>In the middle of the window, and never larger than it: a chat's own can be less wide than a sheet wants to be. What is in it scrolls.</summary>
    internal static Border Card_(TextBlock name, FrameworkElement content, double width, Action close)
    {
        var body = Scroll(content).With(s => s.Margin = new(0, 0, -10, 0));
        content.Margin = new(content.Margin.Left, content.Margin.Top, content.Margin.Right + 10, content.Margin.Bottom);
        var card = Round(Col(14, Row(8, name.Grow(), IconBtn("x", "Close", close, 30, Skin.Second)), body.Grow()), Skin.White, 20, new(20, 15, 20, 20), Skin.Line);
        card.MaxWidth = width;
        card.VerticalAlignment = VerticalAlignment.Center;
        card.Margin = new(16, 24, 16, 24);
        return card;
    }

    private Sheet_ Over(FrameworkElement card, string name, Action? closed = null)
    {
        var box = new Grid { Background = Skin.Dim }.Called(name);
        KeyboardNavigation.SetTabNavigation(box, KeyboardNavigationMode.Cycle);
        box.Children.Add(card);
        var on = ChatWindow.Active?.Over ?? _over;
        Sheet_ s = null!;
        s = new Sheet_
        {
            Box = box, On = on, After = closed, Was = Keyboard.FocusedElement,
            Closes = () => { if (!_sheets.Remove(s)) return; on.Children.Remove(box); Covers(); s.After?.Invoke(); if (on.Children.Count == 0) (s.Was as UIElement)?.Focus(); },
        };
        box.MouseLeftButtonDown += (_, e) => { if (e.OriginalSource == box) s.Close(); };
        _sheets.Add(s);
        on.Children.Add(box);
        Covers();
        this.Later(() => { if (!box.IsKeyboardFocusWithin) card.MoveFocus(new TraversalRequest(FocusNavigationDirection.First)); }, DispatcherPriority.Input);
        return s;
    }

    /// <summary>One that has to be read first.</summary>
    public ISheet SheetFrom(string title, Func<Task<FrameworkElement>> make, double width = 440)
    {
        var box = new Border { Child = new Dots { HorizontalAlignment = HorizontalAlignment.Center, Height = 60 } };
        var s = Sheet(title, box, width);
        async void Read() { try { box.Child = await make(); } catch (ApiError e) { box.Child = Col(12, Small(e.Saying), Btn("Try again", Kind.Second, null, () => { box.Child = new Dots { HorizontalAlignment = HorizontalAlignment.Center, Height = 60 }; Read(); }).Left()); } }
        Read();
        return s;
    }

    public Task<bool> Confirm(Sure s, (string Words, Action Go)? other = null) => Confirm(s.Title, s.Text, s.Yes, s.Loses, s.No, other);

    /// <param name="other">A third way, between the two: the question closes with a no, and that happens instead.</param>
    public Task<bool> Confirm(string title, string words, string yes, bool danger = false, string no = "Cancel", (string Words, Action Go)? other = null)
    {
        var done = new TaskCompletionSource<bool>();
        ISheet s = null!;
        var go = Btn(yes, danger ? Kind.Danger : Kind.Primary, null, () => { done.TrySetResult(true); s.Close(); }).Id("confirm-yes");
        s = Sheet(title, Col(18, words.Length == 0 ? null : Text(words, 14.5, Skin.Second), Row(8, Btn(no, Kind.Second, null, () => s.Close()).Id("confirm-no"), other is { } o ? Btn(o.Words, Kind.Second, null, () => { s.Close(); o.Go(); }).Id("confirm-other") : null, go).Right()), 400, () => done.TrySetResult(false));
        this.Later(() => go.Focus(), DispatcherPriority.Input);
        return done.Task;
    }

    /// <summary>A few words asked for. Null when they changed their mind.</summary>
    public Task<string?> AskFor(string title, string hint, string had, string yes)
    {
        var done = new TaskCompletionSource<string?>();
        ISheet s = null!;
        var box = new Box { Hint = hint, Text = had };
        void Go() { if (box.Text.Trim().Length == 0) return; done.TrySetResult(box.Text.Trim()); s.Close(); }
        box.Done(_ => Go());
        s = Sheet(title, Col(16, box, Row(8, Btn("Cancel", Kind.Second, null, () => s.Close()), Btn(yes, Kind.Primary, null, Go)).Right()), 400, () => done.TrySetResult(null));
        this.Later(() => { box.Focus(); box.SelectAll(); }, DispatcherPriority.Input);
        return done.Task;
    }

    public void View(Attachment a)
    {
        var v = new Viewer(a);
        var s = Over(v, a.Name.OrNull() ?? "Picture");
        s.Box.Background = Skin.B(0x101010, 0.94);
        v.Closed += s.Close;
    }

    /// <summary>Those over Beetle's window, or over a chat's own.</summary>
    public void CloseSheets(Grid? on = null) { foreach (var s in _sheets.Where(s => s.On == (on ?? _over)).ToList()) s.Close(); }
    public bool CloseTop(Grid on) { if (_sheets.LastOrDefault(s => s.On == on) is not { } top) return false; top.Close(); return true; }

    // ---------- lines that come up for a moment ----------

    /// <summary>Long words go on to the next line, and scroll when there are many: three of these fit in the smallest window.</summary>
    internal static Border Note(string words, string? act, Action? go) => Round(Row(12, Scroll(Text(words, 14, Skin.White)).With(s => (s.MaxWidth, s.MaxHeight) = (460, 96)).Grow(), act is null ? null : Btn(act, Kind.Quiet, null, null).With(b => { b.Hover = Skin.B(0x3a3a3a); b.Down = Skin.B(0x4a4a4a); b.MinHeight = 26; b.Padding = new(8, 0, 8, 0); foreach (var t in ((Flex)b.Content).Children.OfType<TextBlock>()) t.Foreground = Skin.White; b.Click += (_, _) => go?.Invoke(); })), Skin.B(0x1f1f1f), 13, new(15, 9, act is null ? 15 : 8, 9)).With(b => b.Margin = new(0, 6, 0, 0));

    private void Line(string words, string? act, Action? go)
    {
        Border line = null!;
        // Pressed once, it is done: it doesn't stay to be pressed again.
        line = Note(words, act, () => { _lines.Children.Remove(line); go?.Invoke(); });
        System.Windows.Automation.AutomationProperties.SetLiveSetting(line, System.Windows.Automation.AutomationLiveSetting.Polite);
        line.Called(words);
        _lines.Children.Add(line);
        while (_lines.Children.Count > 3) _lines.Children.RemoveAt(0);
        var t = new DispatcherTimer { Interval = TimeSpan.FromSeconds(act is null ? 4 : act == "Undo" ? 10 : 7) };
        t.Tick += (_, _) => { if (line.IsMouseOver) return; t.Stop(); _lines.Children.Remove(line); };
        t.Start();
    }

    // ---------- the one strip at the top ----------

    private string _topIs = "";
    private void Strips_()
    {
        var run = Here.Pcs.Running;
        var up = Here.Updates;
        var want = !Here.Repo.SignedIn ? "" : run.Count > 0 ? "run:" + string.Join('|', run.Select(i => i.Id + i.Job.What)) : Here.Calls.Elsewhere is { } on ? $"on:{on}" : up.Ready is { } u ? $"up:{u.Code}:{up.Part}:{up.Problem}" : "";
        RunSign.Show(run);
        if (want == _topIs) return;
        _topIs = want;
        _top.Child = run.Count > 0 && Here.Repo.SignedIn ? RunSign.Strip(run) : want.StartsWith("on:", StringComparison.Ordinal) ? CallStrip.Make(Here.Calls.Elsewhere!) : want.StartsWith("up:", StringComparison.Ordinal) ? UpdateStrip.Make() : null;
    }

    private void CallNow() { CallWindow.Follow(); ShareSign.Show(Here.Calls.Shown); Strips_(); }

    // ---------- keys ----------

    private bool Closes_() { CloseSettings(); return true; }
    private bool Ends() { EndBegin(); return true; }

    private void Shortcuts(object s, KeyEventArgs e)
    {
        var (key, mods) = (e.Key == Key.System ? e.SystemKey : e.Key, Keyboard.Modifiers);
        if (key == Key.Escape && !In(this, e)) return;
        if (key == Key.Escape && (CloseTop(_over) || Begun is { Closable: true } && Ends())) { e.Handled = true; return; }
        // (The other Alt writes characters with Ctrl on many keyboards.)
        if (key is >= Key.D1 and <= Key.D9 && mods == (ModifierKeys.Control | ModifierKeys.Alt) && !Keyboard.IsKeyDown(Key.RightAlt) && AccountsHere.Open(key - Key.D0)) { e.Handled = true; return; }
        if (!Here.Repo.SignedIn || _over.Children.Count > 0 || Begun is not null) return;
        if (Settings is { } open)
        {
            // Also where they may be typing: Ctrl+F finds a setting, and the keys for a chat lead back to the chats.
            if (key == Key.Escape && open.Escape() || (key, mods) is (Key.W, ModifierKeys.Control) && Closes_()) { e.Handled = true; return; }
            if ((key, mods) is (Key.F, ModifierKeys.Control) || key is Key.OemQuestion or Key.Divide && mods == ModifierKeys.None && !SettingsHub.Typing) { open.Find(); e.Handled = true; return; }
            if ((key, mods) is (Key.K, ModifierKeys.Control) or (Key.N, ModifierKeys.Control)) CloseSettings();
            else if (key == Key.Tab) return;
        }
        var hit = true;
        switch (key, mods)
        {
            case (Key.K, ModifierKeys.Control): _bar?.Find(); break;
            case (Key.N, ModifierKeys.Control): NewChat.Open(); break;
            case (Key.N, ModifierKeys.Control | ModifierKeys.Shift): Go("new"); break;
            case (Key.OemComma, ModifierKeys.Control): Go("settings"); break;
            case (Key.H, ModifierKeys.Control | ModifierKeys.Shift): Go("home"); break;
            case (Key.OemPeriod, ModifierKeys.Control | ModifierKeys.Shift): Here.Pcs.StopAll(); break;
            case (Key.OemQuestion, ModifierKeys.Control): SettingsPage.ShowKeys(); break;
            case (Key.Down, ModifierKeys.Alt) or (Key.Tab, ModifierKeys.Control): _bar?.Step(1); break;
            case (Key.Up, ModifierKeys.Alt) or (Key.Tab, ModifierKeys.Control | ModifierKeys.Shift): _bar?.Step(-1); break;
            case (Key.W, ModifierKeys.Control): Go(""); break;
            case (>= Key.D1 and <= Key.D9, ModifierKeys.Control): _bar?.Nth(key - Key.D1); break;
            default: hit = false; break;
        }
        e.Handled = hit;
    }
}

/// <summary>One chat in a window of its own.</summary>
public sealed class ChatWindow : Window
{
    private static readonly Dictionary<string, ChatWindow> All = [];
    public static bool AnyActive => Active is not null;
    public static ChatWindow? Active => All.Values.FirstOrDefault(w => w.IsActive);
    /// <summary>What comes over this chat: its panels, and what is asked in it.</summary>
    public Grid Over { get; } = new();

    public required ChatView View { get; init; }

    public static bool Raise(string key) { if (!All.TryGetValue(key, out var w)) return false; if (w.WindowState == WindowState.Minimized) w.WindowState = WindowState.Normal; w.Activate(); return true; }
    public static bool Shows(string key) => All.ContainsKey(key);
    public static void Close(string key) { if (All.TryGetValue(key, out var w)) w.Close(); }
    public static void CloseAll() { foreach (var w in All.Values.ToList()) w.Close(); }

    public static void Open(string key)
    {
        if (Raise(key)) return;
        Here.Shell.LeaveChat(key);
        var chat = Here.Hub.Chats.Of(key);
        var v = new ChatView(chat);
        var w = new ChatWindow
        {
            View = v, Title = chat.Title, Icon = Here.Shell.Icon, Width = 560, Height = 720, MinWidth = 400, MinHeight = 380, Background = Skin.White, FontFamily = Skin.Font, FontSize = 15, UseLayoutRounding = true,
        };
        w.Content = Fill(new Grid(), [v, w.Over]);
        w.PreviewKeyDown += (_, e) => { if (e.Key == Key.Escape && Here.Shell.CloseTop(w.Over)) e.Handled = true; };
        w.KeyDown += (_, e) => { if (Shell.Escapes(w, e) && w.Over.Children.Count == 0) { e.Handled = true; if (!v.Back()) w.Close(); } };
        All[key] = w;
        w.SourceInitialized += (_, _) => Native.Frame(w, 0xFFFFFF);
        w.Activated += (_, _) => { Here.Hub.Foreground = true; Here.Shell.Looks(); chat.Resumed(); Here.Repo.Focus(key, chat.Cid); Toasts.Clear(Here.Hub, key); };
        w.Deactivated += (_, _) => { Here.Hub.Foreground = Here.Shell.IsActive || AnyActive; if (!Here.Hub.Foreground) Here.Repo.Focus(null, null); };
        w.Closed += (_, _) => { All.Remove(key); Here.Shell.CloseSheets(w.Over); v.Close(); };
        w.Show();
        v.Start();
    }
}
