using System.Windows.Media.Animation;
using Beetle.App.Talk;

namespace Beetle.App.Views;

/// <summary>Everyone the person talks to: their silicons, people and groups, and what asks for an answer.</summary>
public sealed class SideBar : Grid
{
    private readonly Shell _shell;
    /// <summary>The account it was made for: another one has a list of its own.</summary>
    private readonly Hub _hub = Here.Hub;
    private readonly Box _find = new() { Hint = "Search" };
    private readonly Flex _chips = Row(4), _list = Col(0), _head;
    private readonly ScrollViewer _scroll;
    private readonly HashSet<Filter> _filters = [];
    private List<string> _order = [];
    private List<(RailItem Chat, Entry Entry)> _found = [];
    private string _foundFor = "";
    private bool _searching;
    private int _turn;
    private Point _down;

    private static readonly (Filter Filter, string Words)[] Names = [(Filter.All, "All Chats"), (Filter.Requests, "Requests"), (Filter.Unread, "Unread"), (Filter.Groups, "Groups"), (Filter.Silicons, "Silicons"), (Filter.Carbons, "Carbons")];

    public SideBar(Shell shell)
    {
        _shell = shell;
        _find.Id("search");
        foreach (var f in Here.Hub.Prefs["filters"].Items) if (Enum.TryParse<Filter>(f.Text, out var x) && x != Filter.All) _filters.Add(x);
        _find.Changes(q => { Draw(); LookEverywhere(q.Trim()); });
        _find.PreviewKeyDown += (_, e) =>
        {
            if (e.Key == Key.Escape && _find.Text.Length > 0) { _find.Text = ""; e.Handled = true; _shell.Chat?.Composer.Focus_(); }
            else if (e.Key == Key.Enter && _order.Count > 0) { e.Handled = true; var to = _order[0]; _find.Text = ""; _shell.OpenChat(to); }
            else if (e.Key == Key.Down) { e.Handled = true; _list.MoveFocus(new TraversalRequest(FocusNavigationDirection.First)); }
        };
        _list.PreviewKeyDown += Arrows;
        _find.GotKeyboardFocus += (_, _) => _hub.Measure.Control("list.search");
        _head = Row(2).Pad(14, 0, 8, 0).With(h => h.Height = 52);
        _scroll = Scroll(_list.Pad(8, 0, 8, 10));
        Children.Add(Col(0, _head, Search(_find, "Ctrl K").Pad(8, 0), new ScrollViewer { Content = _chips.Pad(8, 10, 8, 8), HorizontalScrollBarVisibility = ScrollBarVisibility.Hidden, VerticalScrollBarVisibility = ScrollBarVisibility.Disabled, Focusable = false }.With(SideWheel), _scroll.Grow(), new CountCard(), new TrustCard(), new FootPanel { Padding = new(6) }));
        Children.Insert(0, _hangs);
        Loaded += (_, _) => { Off(); _hub.Today.Changed += Wear; _hub.Repo.RailChanged += Draw; Here.Calls.Changed += Going; _hub.Repo.DoingChanged += Does; _hub.Repo.InvitationsChanged += Draw; _hub.Repo.MeChanged += Head; _hub.Asks.Changed += Draw; Head(); Wear(); Draw(); };
        Unloaded += (_, _) => Off();
        // What is known is there at once, before it is on screen.
        Head();
        Draw();
        // "3 min" goes on by itself.
        Media.Every(TimeSpan.FromSeconds(45), this, Draw);
    }

    // The groups a call goes on in, without the carbon.
    private string _goes = "";
    private void Going() { var now = string.Join('|', Here.Calls.AllGoing.Select(c => c.Key)); if (now == _goes) return; _goes = now; Draw(); }

    // Only its dot: the list isn't drawn again for what a silicon does.
    private void Does(string handle) { foreach (var i in Here.Repo.Items) if (i.Handle == handle && _faces.TryGetValue(i.Key, out var f)) How(f.Face, f.Row, i); }
    private static void How(Avatar face, FrameworkElement row, RailItem i)
    {
        var doing = i.IsSilicon ? Here.Repo.DoingOf(i.Handle, i.State) : null;
        face.State(i.IsSilicon ? ChatView.StateOf(i.State)?.Dot : null, doing);
        System.Windows.Automation.AutomationProperties.SetHelpText(row, doing?.Say ?? "");
    }

    private void Off() { _hub.Today.Changed -= Wear; _hub.Repo.RailChanged -= Draw; Here.Calls.Changed -= Going; _hub.Repo.DoingChanged -= Does; _hub.Repo.InvitationsChanged -= Draw; _hub.Repo.MeChanged -= Head; _hub.Asks.Changed -= Draw; }
    private static void SideWheel(ScrollViewer s) => s.PreviewMouseWheel += (_, e) => { s.ScrollToHorizontalOffset(s.HorizontalOffset - e.Delta / 2.0); e.Handled = true; };

    public void Find() { _find.Focus(); _find.SelectAll(); }
    public void Mark() => Draw();

    /// <summary>The keyboard goes to a chat in the list: the one that was just closed. From there the arrows go up and down, and Return opens.</summary>
    public void To(string key) => this.Later(() => { if (_faces.TryGetValue(key, out var f) && f.Row.IsVisible) f.Row.Focus(); else if (_order.Count > 0) _faces[_order[0]].Row.Focus(); else _find.Focus(); }, DispatcherPriority.Input);
    private string? Held() => _faces.FirstOrDefault(f => f.Value.Row.IsKeyboardFocused).Key;
    private void Arrows(object s, KeyEventArgs e)
    {
        if (e.Key is not (Key.Up or Key.Down) || Keyboard.Modifiers != ModifierKeys.None || Held() is not { } key) return;
        e.Handled = true;
        if (_order.ElementAtOrDefault(_order.IndexOf(key) + (e.Key == Key.Down ? 1 : -1)) is { } to && _faces.TryGetValue(to, out var f)) f.Row.Focus();
    }
    public void Nth(int n) { if (n < _order.Count) _shell.OpenChat(_order[n]); }
    public void Step(int by)
    {
        if (_order.Count == 0) return;
        var at = _shell.Chat is { } c ? _order.IndexOf(c.Chat.Key) : -1;
        _shell.OpenChat(_order[(at < 0 ? (by > 0 ? 0 : _order.Count - 1) : (at + by + _order.Count) % _order.Count)]);
    }

    private static readonly ImageSource? Sign = Pictures.Decode(SignInPage.Asset("Assets/mark.png"), 112);
    private string? _named;
    private void Head()
    {
        // In an organization its name stands there: that is where one is.
        var space = _hub.Repo.Space;
        if (_named == space.ToString()) return;
        _named = space.ToString();
        _head.Children.Clear();
        Press add = null!;
        add = IconBtn("plus", "New (Ctrl+N)", () => Menu(Item("New chat", "chat-circle", NewChat.Open).Counts("list.new_chat"), Item("New group", "users-three", () => NewChat.Open(true)).Counts("list.new_group"), Here.Repo.Me?.Can is { Make: false, Ask: true } ? Item("Ask for a silicon", "sparkle", () => _shell.Go("new")) : Item("New silicon", "sparkle", () => _shell.Go("new")).Counts("list.new_silicon")).Open(add), 34).With(b => b.Hover = Skin.Over).At(v: VerticalAlignment.Center).Id("new");
        // Only Beetle's own mark wears anything, and only its own name gives way to a greeting: never an organization's.
        _mark = space.IsOrg ? null : Fill(new Grid(), [new Image { Source = Sign, Width = 28, Height = 28 }]);
        _name = space.IsOrg ? null : Fill(new Grid(), [Text("Beetle", 16, null, FontWeights.SemiBold, false)]);
        _charm = null;
        _head.Children.Add(Row(9, space.IsOrg ? AccountsHere.Mark(space, 28) : _mark, space.IsOrg ? Text(space.Name, 16, null, FontWeights.SemiBold, false).Grow().At(v: VerticalAlignment.Center) : _name!.Grow())
            .Called(space.IsOrg ? $"Chats in {space.Name}" : "Your chats").Id("where").At(v: VerticalAlignment.Center).Grow());
        _head.Children.Add(IconBtn("gear-six", "Settings (Ctrl+,)", () => _shell.Go("settings"), 34).With(b => b.Hover = Skin.Over).At(v: VerticalAlignment.Center).Id("settings"));
        _head.Children.Add(add);
        Wear();
    }

    // ---------- what it wears on a day that is celebrated ----------

    private readonly Border _hangs = new() { Height = 24, VerticalAlignment = VerticalAlignment.Top, IsHitTestVisible = false, ClipToBounds = true };
    private Grid? _mark, _name;
    private Press? _charm;
    private TextBlock? _hello;

    /// <summary>The garland hangs behind the head of the list and moves nothing. What the beetle wears leads to the picture.</summary>
    private void Wear()
    {
        var t = _hub.Today;
        _hangs.Child = Worn.Of(t, t.Look?.Garland)?.Left();
        if (_charm is not null) _mark?.Children.Remove(_charm);
        _charm = _mark is null || Worn.Of(t, t.Look?.Charm) is not { } charm ? null : Tap(charm, () => { if (_shell.Chat is not null) _shell.Go(""); }, 7).Tip(t.Look!.Title).Id("charm").Pad(-6);
        if (_charm is not null) { _charm.Hover = Skin.Clear; _mark!.Children.Add(_charm); }
        if (t.Look is null) Unsay();
        if (IsLoaded && _hub.Foreground && t.Open() is { } o) Opens(o);
    }

    private void Opens(Flourish o)
    {
        var spring = new BackEase { EasingMode = EasingMode.EaseOut, Amplitude = 0.5 };
        if (Worn.Moves)
        {
            if (_hangs.Child is { } garland) { var down = new TranslateTransform(); garland.RenderTransform = down; down.BeginAnimation(TranslateTransform.YProperty, Worn.Goes(-26, 0, 0.9, 0, spring)); }
            if (_charm?.Content is UIElement charm)
            {
                var (size, down) = (new ScaleTransform(), new TranslateTransform());
                (charm.RenderTransformOrigin, charm.RenderTransform) = (new(0.5, 0.5), new TransformGroup { Children = { size, down } });
                size.BeginAnimation(ScaleTransform.ScaleXProperty, Worn.Goes(0.6, 1, 0.7, 0.25, spring));
                size.BeginAnimation(ScaleTransform.ScaleYProperty, Worn.Goes(0.6, 1, 0.7, 0.25, spring));
                down.BeginAnimation(TranslateTransform.YProperty, Worn.Goes(-10, 0, 0.7, 0.25, spring));
                charm.Comes(OpacityProperty, 0, 1, 0.4, 0.25);
            }
            if (Worn.Bits(o, ActualWidth) is { } bits) { Children.Add(bits); After(2.6, () => Children.Remove(bits)); }
        }
        // A moment later, when the page beside the list is there too: where the picture is on screen, it says it already.
        After(0.35, () =>
        {
            if (_name is null || _shell.Greets || _hub.Today.Look is null || o.Words.Length == 0) return;
            Unsay();
            _name.Children[0].Opacity = 0;
            var hello = _hello = Text(o.Words, 14.5, null, FontWeights.Medium).Read().Id("hello");
            hello.MaxHeight = 40;
            _name.Children.Add(hello);
            hello.Called(o.Words);
            System.Windows.Automation.Peers.UIElementAutomationPeer.CreatePeerForElement(hello)?.RaiseAutomationEvent(System.Windows.Automation.Peers.AutomationEvents.LiveRegionChanged);
            if (Worn.Moves) hello.Comes(OpacityProperty, 0, 1, 0.4);
            After(5, () => { if (_hello == hello) Unsay(); });
        });
    }
    private static void After(double seconds, Action what)
    {
        var t = new DispatcherTimer { Interval = TimeSpan.FromSeconds(seconds) };
        t.Tick += (_, _) => { t.Stop(); what(); };
        t.Start();
    }

    /// <summary>The greeting gives Beetle's name its place back: its time is over, or the picture is on screen and says the same.</summary>
    internal void Unsay()
    {
        if (_hello is not { } h) return;
        _hello = null;
        if (h.Parent is not Grid name) return;
        name.Children.Remove(h);
        name.Children[0].Opacity = 1;
    }

    // ---------- the filters ----------

    private void Chips()
    {
        _chips.Children.Clear();
        var items = Here.Repo.Items;
        foreach (var (f, words) in Names)
        {
            var on = f == Filter.All ? _filters.Count == 0 : _filters.Contains(f);
            var n = f switch { Filter.Requests => Here.Repo.Invitations.Count + items.Count(i => i.Asks) + Here.Hub.Asks.Waiting.Count(), Filter.Unread => items.Count(i => i.Unread > 0), _ => 0 };
            if (f == Filter.Requests && n == 0 && !on && Here.Hub.Asks.Blocked.Count == 0) continue;
            var b = Tap(Row(6, Text(words, 13, on ? Skin.Ink : Skin.Second, FontWeights.Medium, false).At(v: VerticalAlignment.Center), n > 0 ? Round(Text($"{n}", 11, Skin.White, FontWeights.SemiBold, false).Middle(), Skin.Accent, 5, new(4, 0, 4, 1)).With(x => x.MinWidth = 17).At(v: VerticalAlignment.Center) : null).Pad(8, 0), () =>
            {
                // One at a time by a press; Ctrl adds another, as everywhere in Windows.
                if (f == Filter.All) _filters.Clear();
                else if (Keyboard.Modifiers.HasFlag(ModifierKeys.Control)) { if (!_filters.Remove(f)) _filters.Add(f); }
                else { var only = _filters.Count == 1 && _filters.Contains(f); _filters.Clear(); if (!only) _filters.Add(f); }
                Here.Hub.Prefs["filters"] = J.Texts(_filters.Select(x => x.ToString()));
                Draw();
            }, 7).Called(n > 0 ? $"{words}, {n}" : words).Id("filter-" + f);
            (b.Height, b.BorderThickness, b.BorderBrush) = (26, new(1), on ? Skin.Line : Skin.Clear);
            if (on) b.Background = b.Hover = Skin.White; else b.Hover = Skin.Over;
            _chips.Children.Add(b);
        }
    }

    // ---------- the list ----------

    private readonly Dictionary<string, (string Is, UIElement Row)> _rows = [];
    private readonly Dictionary<string, (Avatar Face, FrameworkElement Row)> _faces = [];

    private void Draw()
    {
        Chips();
        var held = Held();
        var repo = Here.Repo;
        var q = _find.Text.Trim();
        var items = Repo.Shown(repo.Items, _filters, q);
        items.Sort(RailItem.Compare);
        _order = [.. items.Select(i => i.Key)];
        var rows = new List<UIElement>();
        if (!repo.Connected && repo.Loaded) rows.Add(Keep("away", "away", () => Row(8, new Dots(), Small("Connecting…")).Pad(10, 4, 0, 8)));
        var asks = Asked.Rows(_filters.Count == 0, _filters.Contains(Filter.Requests), q).ToList();
        rows.AddRange(asks.Select(a => Keep(a.Key, a.Is, a.Row)));
        if (_filters.Count == 0 || _filters.Contains(Filter.Requests)) rows.AddRange(repo.Invitations.Where(i => q.Length == 0 || $"{i.Title} {i.Sender.Label}".Contains(q, StringComparison.CurrentCultureIgnoreCase)).Select(i => Keep("i:" + i.Key, i.ToString(), () => Asking(i))));
        foreach (var i in items)
        {
            var on = _shell.Chat?.Chat.Key == i.Key;
            var draft = on ? null : repo.DraftPreview(i);
            rows.Add(Keep(i.Key, $"{i}|{on}|{Here.Calls.Going(i.Key) is not null}|{draft}|{When.Short(i.At)}|{q}", () => Line(i, on, draft)));
        }
        if (q.Length > 1 && _foundFor == q && _found.Count > 0)
        {
            rows.Add(Section("Messages"));
            rows.AddRange(_found.Select(f => (UIElement)Hit(f.Chat, f.Entry, q)));
        }
        else if (q.Length > 1 && _searching) rows.Add(Row(8, new Dots(), Small("Searching messages…")).Pad(10, 10));
        if (q.Length == 0 && _filters.Count == 0 && repo.Hidden.Count > 0) rows.Add(Btn($"Hidden ({repo.Hidden.Count})", Kind.Quiet, "eye-slash", Hidden).With(b => { b.Margin = new(0, 8, 0, 0); b.HorizontalAlignment = HorizontalAlignment.Left; }));
        if (rows.Count == 0 || items.Count == 0 && repo.Invitations.Count == 0 && asks.Count == 0 && _found.Count == 0 && !_searching)
            rows.Add(!repo.Loaded && repo.Problem is null ? new Dots { HorizontalAlignment = HorizontalAlignment.Center, Margin = new(0, 40, 0, 0) }
                : repo.Problem is { } bad ? Empty("cloud-slash", "Can’t reach Beetle", bad, Btn("Try again", Kind.Second, null, () => Here.Do(async () => { if (await repo.Load()) repo.StartFeed(); })))
                : q.Length > 0 ? Empty("magnifying-glass", "Nothing found", null, Btn("Find a person", Kind.Second, null, NewChat.Open)) : _filters.Count > 0 ? Empty("funnel", _filters.Contains(Filter.Unread) ? "All read" : "None here") : Empty("chats-circle", "No chats yet"));
        // Only what changed is touched, so that the list keeps its place and its keys.
        for (var n = 0; n < rows.Count; n++)
        {
            if (n < _list.Children.Count && ReferenceEquals(_list.Children[n], rows[n])) continue;
            var had = _list.Children.IndexOf(rows[n]);
            if (had >= 0) _list.Children.RemoveAt(had);
            _list.Children.Insert(Math.Min(n, _list.Children.Count), rows[n]);
        }
        while (_list.Children.Count > rows.Count) _list.Children.RemoveAt(_list.Children.Count - 1);
        if (held is not null && Held() != held && _faces.TryGetValue(held, out var again)) again.Row.Focus();
        foreach (var gone in _rows.Keys.Except(items.Select(i => i.Key).Concat(repo.Invitations.Select(i => "i:" + i.Key)).Concat(asks.Select(a => a.Key)).Append("away")).ToList()) { _rows.Remove(gone); _faces.Remove(gone); }
    }

    private UIElement Keep(string key, string sign, Func<UIElement> make)
    {
        if (_rows.TryGetValue(key, out var had) && had.Is == sign) return had.Row;
        var row = make();
        _rows[key] = (sign, row);
        return row;
    }

    private FrameworkElement Line(RailItem i, bool on, string? draft)
    {
        var face = new Avatar(i.Who, 36);
        var call = i.IsGroup && Here.Calls.Going(i.Key) is not null;
        var words = i.Unfinished ? "Not finished. Press to go on." : draft is not null ? draft : i.Last is { } l ? (l.Mine ? "You: " : i.IsGroup && l.From is { } f ? f.FirstName + ": " : "") + l.Text.ReplaceLineEndings(" ") : i.Asks ? "Wants to chat" : i.IsSilicon ? "Say hello" : "";
        var under = Emoji.Line(words, 13, on || i.Unread > 0 && !i.Muted ? Skin.Second : Skin.Soft);
        if (draft is not null) under.Inlines.InsertBefore(under.Inlines.FirstInline ?? Added(under), new System.Windows.Documents.Run("Draft: ") { Foreground = Skin.Accent });
        var row = Tap(Row(10, face,
            Col(1, Row(5, Text(i.Name, 14, null, i.Unread > 0 ? FontWeights.SemiBold : FontWeights.Medium, false).Grow(), call ? Icon("phone", 14, Skin.Good, true) : null, i.Muted ? Icon("bell-slash", 13, Skin.Faint) : null, i.Pin is not null ? Icon("push-pin", 13, Skin.Faint) : null, Tiny(When.Short(i.Last?.At ?? i.At), on ? Skin.Second : null)),
                Row(6, draft is null && i.Last is { Call: true } ? Icon("phone-x", 14, Skin.Bad) : null, under.Grow(), i.Asks ? Badge("New", Skin.AccentStrong, Skin.AccentSoft) : null, i.Unread > 0 ? Round(Text(i.Unread > 99 ? "99+" : $"{i.Unread}", 11.5, Skin.White, FontWeights.SemiBold, false).Middle(), i.Muted ? Skin.Faint : Skin.Accent, 7, new(5, 1, 5, 1)).With(b => b.MinWidth = 19) : null)).Grow().At(v: VerticalAlignment.Center)).Pad(8, 0), () => _shell.OpenChat(i.Key), 8)
            .Called($"{i.Name}{(call ? ", on a call" : "")}{(i.Unread > 0 ? $", {i.Unread} new" : "")}. {words}").Id("chat:" + i.Key);
        (row.Height, row.Margin) = (50, new(0, 0, 0, 2));
        if (on) row.Background = row.Hover = Skin.Pressed; else row.Hover = Skin.Over;
        row.WithMenu(() => MenuOf(i));
        row.MouseDoubleClick += (_, _) => ChatWindow.Open(i.Key);
        Drag(row, i);
        _faces[i.Key] = (face, row);
        How(face, row, i);
        return row;
        static System.Windows.Documents.Inline Added(TextBlock t) { var r = new System.Windows.Documents.Run(""); t.Inlines.Add(r); return r; }
    }

    private ContextMenu MenuOf(RailItem i) => new BeetleMenu().Group([
        Item("Open in its own window", "arrow-square-out", () => ChatWindow.Open(i.Key)),
        Item(i.Pin is null ? "Pin to the top" : "Unpin", i.Pin is null ? "push-pin" : "push-pin-slash", () => _ = Here.Repo.Pin(i, i.Pin is null)).Counts("list.pin"),
        Item(i.Muted ? "Unmute" : "Mute", i.Muted ? "bell" : "bell-slash", () => _ = Here.Repo.Mute(i, !i.Muted)).Counts("list.mute")])
        .Group([i is { IsSilicon: true, Role: "custodian", Handle: { } h } ? Item("Settings", "gear-six", () => _shell.Go("silicon/" + h)) : null])
        .Group([Item("Hide", "eye-slash", () => { _ = Here.Repo.Hide(i, true); Say.Line($"{i.Name} is hidden.", "Undo", () => _ = Here.Repo.Hide(i, false)); }).Counts("list.hide"),
        i.IsSilicon ? null : Item("Remove", "trash", () => Here.Do(async () => { if (await _shell.Confirm($"Remove {i.Name}?", i.IsGroup ? "You leave its messages behind in your list. You stay in the group." : "The chat leaves your list. It comes back when one of you writes.", "Remove", true) && await Here.Repo.Remove(i.Key)) _shell.LeaveChat(i.Key); }), true)]);

    /// <summary>Pinned chats are put in order by dragging one onto another; files dropped on a chat go to it.</summary>
    private void Drag(Press row, RailItem i)
    {
        row.AllowDrop = true;
        row.PreviewMouseLeftButtonDown += (_, e) => _down = e.GetPosition(this);
        row.PreviewMouseMove += (_, e) =>
        {
            if (e.LeftButton != MouseButtonState.Pressed || i.Pin is null || (e.GetPosition(this) - _down).Length < 12) return;
            DragDrop.DoDragDrop(row, new DataObject("beetle/chat", i.Key), DragDropEffects.Move);
        };
        void Over(object s, DragEventArgs e)
        {
            var ok = e.Data.GetDataPresent(DataFormats.FileDrop) || i.Pin is not null && e.Data.GetDataPresent("beetle/chat");
            e.Effects = !ok ? DragDropEffects.None : e.Data.GetDataPresent("beetle/chat") ? DragDropEffects.Move : DragDropEffects.Copy;
            e.Handled = true;
        }
        row.DragEnter += Over;
        row.DragOver += Over;
        row.Drop += (_, e) =>
        {
            e.Handled = true;
            if (e.Data.GetData(DataFormats.FileDrop) is string[] files)
            {
                _shell.OpenChat(i.Key);
                if (Here.Repo.Item(i.Key)?.Unfinished == true) return;
                // It may be open in a window of its own, with another chat in this one.
                var to = Here.Hub.Chats.Of(i.Key);
                foreach (var f in files) if (File.Exists(f)) to.Attach(f); else if (Directory.Exists(f)) Say.Line("A folder can’t be sent. Send the files in it.");
            }
            else if (e.Data.GetData("beetle/chat") is string key && key != i.Key && Here.Repo.Item(key) is { } moved) _ = Here.Repo.PinAt(moved, i);
        };
    }

    // A request can be read before it is answered: whoever wrote is not told.
    private FrameworkElement Reads(Invitation i, FrameworkElement what) => i is { Kind: "request", Cid: { } cid } ? Tap(what, () => _shell.OpenChat("c:" + cid), 9).Called($"Read what {i.Sender.Label} wrote") : what;

    private FrameworkElement Asking(Invitation i)
    {
        var no = Btn("Decline", Kind.Second);
        var yes = Btn(i.Kind == "request" ? "Accept" : "Join", Kind.Primary);
        void Go(Press b, bool accept) => b.Does(async () => { var key = await Here.Repo.Answer(i, accept); if (key is not null) _shell.OpenChat(key); });
        Go(no, false);
        Go(yes, true);
        foreach (var b in new[] { no, yes }) { b.MinHeight = 30; b.Grow(); }
        // Whom they may not want to hear from again.
        var from = i.Kind == "request" ? i.With : i.By;
        var block = from is null || !Blocking.About(from) ? null : IconBtn("prohibit", $"Block {from.Label}", () => Blocking.Ask(from, () => Here.Do(async () => { await _hub.Repo.LoadInvitations(); await _hub.Repo.LoadRail(); })), 30, Skin.Second).Id("block-request");
        return Round(Col(9, Reads(i, Row(10, new Avatar(i.Sender, 38), Col(1, Ai.Beside(Text(i.Kind == "request" ? i.Sender.Label : i.Title.OrNull() ?? i.Sender.Label, 14.5, null, FontWeights.SemiBold, false), i.With), Small(i.Words)).Grow(), i.Unread > 1 ? Tiny(i.Unread.ToString()) : null)), Row(8, block, no, yes)), Skin.White, 14, new(11), Skin.Line).With(b => b.Margin = new(1, 0, 1, 7)).Called($"Request from {i.Sender.Label}");
    }

    private void Hidden()
    {
        var repo = _hub.Repo;
        FrameworkElement List() => Card([.. repo.Hidden.Select(i => (UIElement)ListRow(i.Name, null, null, new Avatar(i.Who, 32), Btn("Show again", Kind.Second, null, () => { _ = repo.Hide(i, false); })))]);
        ISheet s = null!;
        var box = new Border { Child = List() };
        void Again() { if (repo.Hidden.Count == 0) s.Close(); else box.Child = List(); }
        repo.RailChanged += Again;
        s = _shell.Sheet("Hidden", box, 420, () => repo.RailChanged -= Again);
    }

    // ---------- every message ----------

    private async void LookEverywhere(string q)
    {
        var mine = ++_turn;
        if (q.Length < 2 || !Here.Repo.Features.Search) { _searching = false; if (_found.Count > 0) { _found = []; Draw(); } return; }
        _searching = true;
        await Task.Delay(320);
        if (mine != _turn) return;
        try
        {
            var r = await Here.Api.Get($"/api/search?q={q.Enc()}");
            if (mine != _turn) return;
            _found = r["items"].Items.Select(x => (Here.Repo.Item(x["chat"].S("key")) ?? new RailItem { Key = x["chat"].S("key"), Title = x["chat"].S("title"), Kind = x["chat"].S("kind") }, new Entry(x["entry"]))).Take(40).ToList();
            _foundFor = q;
        }
        catch (ApiError) { if (mine != _turn) return; _found = []; }
        _searching = false;
        Draw();
    }

    private FrameworkElement Hit(RailItem i, Entry e, string q)
    {
        var text = Acts.Snippet(e, 160);
        var at = text.IndexOf(q, StringComparison.CurrentCultureIgnoreCase);
        var t = new TextBlock { FontFamily = Skin.Font, FontSize = 13.5, Foreground = Skin.Soft, TextWrapping = TextWrapping.Wrap, MaxHeight = 38, TextTrimming = TextTrimming.CharacterEllipsis };
        if (at >= 0) { var from = Math.Max(0, at - 24); t.Inlines.Add(new System.Windows.Documents.Run((from > 0 ? "…" : "") + text[from..at])); t.Inlines.Add(new System.Windows.Documents.Run(text.Substring(at, q.Length)) { Foreground = Skin.Ink, FontWeight = FontWeights.SemiBold }); t.Inlines.Add(new System.Windows.Documents.Run(text[(at + q.Length)..])); }
        else t.Text = text;
        return Tap(Row(11, new Avatar(i.Who, 32).Top(), Col(1, Row(6, Text(i.Name, 14, null, FontWeights.Medium, false).Grow(), Tiny(When.Short(e.At))), t).Grow()).Pad(9, 7), () => { _shell.OpenChat(i.Key); if (_shell.Chat is { } c && c.Chat.Key == i.Key) Here.Do(() => c.Thread.GoTo(e)); }, 8).Called($"{i.Name}: {text}").With(b => b.Hover = Skin.Over);
    }
}

/// <summary>Starting a chat with someone, or a group.</summary>
public static class NewChat
{
    /// <summary>People the person knows first, then anyone by a name or an id.</summary>
    public static async Task<List<(string Id, Who Who, string Detail)>> Find(string q)
    {
        var known = Here.Repo.Items.Where(i => !i.IsGroup && i.AccountId is not null && (q.Length == 0 || $"{i.Title} {i.AccountId}".Contains(q, StringComparison.CurrentCultureIgnoreCase))).Select(i => (Id: i.AccountId!, Who: i.Who with { Name = i.Name }, Detail: i.AccountId!)).ToList();
        // In an organization everybody there is can be found before a word is typed.
        var org = Here.Repo.Me?.Org;
        if (org is null && q.Length < 2) return known;
        List<Who> more = [];
        try { more = await Here.Repo.Search(q); } catch (ApiError) when (known.Count > 0) { }
        List<(string Id, Who Who, string Detail)> all = [.. known, .. more.Where(w => w.Id != Here.Repo.MyId && known.All(k => k.Id != w.Id)).Select(w => (w.Id, w, w.Id))];
        return org is null ? all : [.. all.OrderByDescending(x => org.Has(x.Id))];
    }

    public static void Open() => Open(false);
    public static void Open(bool group)
    {
        List<(string Id, Who Who)> picked = [];
        ISheet s = null!;
        var name = new Box { Hint = "Group name" }.Show(group);
        var go = Btn("Start", Kind.Primary).Id("start-chat");
        go.IsEnabled = false;
        go.Does(async () =>
        {
            var one = picked.Count == 1 && !group ? Here.Repo.Items.FirstOrDefault(i => i.AccountId == picked[0].Id && !i.IsGroup)?.Key : null;
            var key = one ?? await Here.Repo.StartChat(picked.Select(p => p.Id), picked.Count > 1 || group ? name.Text.Trim() : null);
            s.Close();
            Here.Shell.OpenChat(key);
        });
        s = Here.Shell.Sheet(group ? "New group" : "New chat", Col(12, name, Pickers.People(Find, [Here.Repo.MyId ?? ""], p => { picked = [.. p]; go.IsEnabled = p.Count > 0; name.Show(group || p.Count > 1); }, "Name, or an id like c:name"), go), 440);
    }
}
