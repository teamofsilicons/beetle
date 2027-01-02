using Beetle.App.Talk;

namespace Beetle.App.Views;

/// <summary>Everyone the person talks to: their silicons, people and groups, and what asks for an answer.</summary>
public sealed class SideBar : Grid
{
    private readonly Shell _shell;
    private readonly Box _find = new() { Hint = "Search" };
    private readonly Flex _chips = Row(4), _list = Col(0), _foot = Row(2), _head;
    private readonly ScrollViewer _scroll;
    private readonly HashSet<Filter> _filters = [];
    private List<string> _order = [];
    private List<(RailItem Chat, Entry Entry)> _found = [];
    private string _foundFor = "";
    private bool _searching, _slim;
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
            if (e.Key == Key.Escape) { _find.Text = ""; e.Handled = true; _shell.Chat?.Composer.Focus_(); }
            else if (e.Key == Key.Enter && _order.Count > 0) { e.Handled = true; var to = _order[0]; _find.Text = ""; _shell.OpenChat(to); }
            else if (e.Key == Key.Down) { e.Handled = true; _list.MoveFocus(new TraversalRequest(FocusNavigationDirection.First)); }
        };
        _head = Row(4).Pad(12, 11, 9, 8);
        _scroll = Scroll(_list.Pad(7, 0, 7, 10));
        Children.Add(Col(0, _head, _find.Pad(12, 0), new ScrollViewer { Content = _chips.Pad(12, 8, 12, 8), HorizontalScrollBarVisibility = ScrollBarVisibility.Hidden, VerticalScrollBarVisibility = ScrollBarVisibility.Disabled, Focusable = false }.With(SideWheel), _scroll.Grow(), new Border { BorderBrush = Skin.Line, BorderThickness = new(0, 1, 0, 0), Child = _foot.Pad(8, 6) }));
        Loaded += (_, _) => { Off(); Here.Repo.RailChanged += Draw; Here.Calls.Changed += Going; Here.Repo.DoingChanged += Does; Here.Repo.InvitationsChanged += Draw; Here.Hub.Asks.Changed += Draw; Here.Repo.MeChanged += Head; Here.Pc.Changed += Foot; Head(); Draw(); };
        Unloaded += (_, _) => Off();
        SizeChanged += (_, _) => { if (_slim != ActualWidth < 290) { _slim = !_slim; Foot(); } };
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

    private void Off() { Here.Repo.RailChanged -= Draw; Here.Calls.Changed -= Going; Here.Repo.DoingChanged -= Does; Here.Repo.InvitationsChanged -= Draw; Here.Hub.Asks.Changed -= Draw; Here.Repo.MeChanged -= Head; Here.Pc.Changed -= Foot; }
    private static void SideWheel(ScrollViewer s) => s.PreviewMouseWheel += (_, e) => { s.ScrollToHorizontalOffset(s.HorizontalOffset - e.Delta / 2.0); e.Handled = true; };

    public void Find() { _find.Focus(); _find.SelectAll(); }
    public void Mark() { Draw(); Foot(); }
    public void Nth(int n) { if (n < _order.Count) _shell.OpenChat(_order[n]); }
    public void Step(int by)
    {
        if (_order.Count == 0) return;
        var at = _shell.Chat is { } c ? _order.IndexOf(c.Chat.Key) : -1;
        _shell.OpenChat(_order[(at < 0 ? (by > 0 ? 0 : _order.Count - 1) : (at + by + _order.Count) % _order.Count)]);
    }

    private void Head()
    {
        _head.Children.Clear();
        var me = Here.Repo.Me?.Account;
        Press who = null!;
        who = Tap(new Avatar(me?.Who ?? new Who(Here.Repo.MyId ?? "", ""), 32), () => Menu(
            new MenuItem { Header = me?.Name ?? "", IsEnabled = false }, new MenuItem { Header = me?.Id ?? "", IsEnabled = false }, new Separator(),
            Item("Settings", "gear-six", () => _shell.Go("settings")), Item("Keyboard shortcuts", "keyboard", SettingsPage.ShowKeys), new Separator(), Item("Sign out", "sign-out", SettingsPage.SignOut)).Open(who), 10, new(3)).Called("You").Id("me");
        Press add = null!;
        add = IconBtn("note-pencil", "New (Ctrl+N)", () => Menu(Item("New chat", "chat-circle", NewChat.Open), Item("New group", "users-three", () => NewChat.Open(true)), Item("New silicon", "sparkle", () => _shell.Go("new"))).Open(add), 36).Id("new");
        _head.Children.Add(who);
        _head.Children.Add(Text("Chats", 19, null, FontWeights.SemiBold).Pad(5, 0, 0, 0).Grow());
        _head.Children.Add(add);
    }

    private void Foot()
    {
        _foot.Children.Clear();
        var asks = Here.Pc.Requests.Count + Here.Pc.Runner.Waiting.Count;
        void One(string to, string icon, string words, int count = 0)
        {
            var on = _shell.At.Split('/')[0] == to || to == "" && _shell.At == "chat";
            var (mark, badge) = (Icon(icon, 18, on ? Skin.Ink : Skin.Second), count > 0 ? Badge($"{count}", Skin.White, Skin.Accent) : null);
            var name = Text(words, _slim ? 11.5 : 13.5, on ? Skin.Ink : Skin.Second, FontWeights.Medium, false);
            // In a narrow window the words go under their icons.
            FrameworkElement what = _slim ? Col(2, Row(4, mark, badge).Middle(), name.Middle()) : Row(7, mark, name, badge);
            var b = Tap(what.Middle().Pad(4, _slim ? 4 : 7), () => _shell.Go(to), 10).Called(words).Id("go-" + (to.Length == 0 ? "chats" : to)).Grow();
            if (on) b.Background = Skin.Muted;
            _foot.Children.Add(b);
        }
        One("home", "house", "Home");
        One("pc", "desktop", "This PC", asks);
        One("settings", "gear-six", "Settings");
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
            var b = Tap(Text(n > 0 ? $"{words} {n}" : words, 13, on ? Skin.White : Skin.Second, FontWeights.Medium, false).Pad(10, 5), () =>
            {
                // One at a time by a press; Ctrl adds another, as everywhere in Windows.
                if (f == Filter.All) _filters.Clear();
                else if (Keyboard.Modifiers.HasFlag(ModifierKeys.Control)) { if (!_filters.Remove(f)) _filters.Add(f); }
                else { var only = _filters.Count == 1 && _filters.Contains(f); _filters.Clear(); if (!only) _filters.Add(f); }
                Here.Hub.Prefs["filters"] = J.Texts(_filters.Select(x => x.ToString()));
                Draw();
            }, 9).Called(words).Id("filter-" + f);
            b.Background = on ? Skin.Primary : Skin.Muted;
            b.Hover = on ? Skin.B(0x303030) : Skin.Pressed;
            _chips.Children.Add(b);
        }
    }

    // ---------- the list ----------

    private readonly Dictionary<string, (string Is, UIElement Row)> _rows = [];
    private readonly Dictionary<string, (Avatar Face, FrameworkElement Row)> _faces = [];

    private void Draw()
    {
        Chips();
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
        var face = new Avatar(i.Who, 42);
        var call = i.IsGroup && Here.Calls.Going(i.Key) is not null;
        var words = i.Unfinished ? "Not finished. Press to go on." : draft is not null ? draft : i.Last is { } l ? (l.Mine ? "You: " : i.IsGroup && l.From is { } f ? f.FirstName + ": " : "") + l.Text.ReplaceLineEndings(" ") : i.Asks ? "Wants to chat" : i.IsSilicon ? "Say hello" : "";
        var under = Emoji.Line(words, 13.5, i.Unread > 0 && !i.Muted ? Skin.Second : Skin.Soft);
        if (draft is not null) under.Inlines.InsertBefore(under.Inlines.FirstInline ?? Added(under), new System.Windows.Documents.Run("Draft: ") { Foreground = Skin.Accent });
        var row = Tap(Row(11, face,
            Col(2, Row(5, Text(i.Name, 15, null, i.Unread > 0 ? FontWeights.SemiBold : FontWeights.Medium, false).Grow(), call ? Icon("phone", 14, Skin.Good, true) : null, i.Muted ? Icon("bell-slash", 13, Skin.Faint) : null, i.Pin is not null ? Icon("push-pin", 13, Skin.Faint) : null, Tiny(When.Short(i.Last?.At ?? i.At))),
                Row(6, under.Grow(), i.Asks ? Badge("New", Skin.AccentStrong, Skin.AccentSoft) : null, i.Unread > 0 ? Round(Text(i.Unread > 99 ? "99+" : $"{i.Unread}", 11.5, Skin.White, FontWeights.SemiBold, false).Middle(), i.Muted ? Skin.Faint : Skin.Accent, 7, new(5, 1, 5, 1)).With(b => b.MinWidth = 19) : null)).Grow().At(v: VerticalAlignment.Center)).Pad(9, 8), () => _shell.OpenChat(i.Key), 12)
            .Called($"{i.Name}{(call ? ", on a call" : "")}{(i.Unread > 0 ? $", {i.Unread} new" : "")}. {words}").Id("chat:" + i.Key);
        if (on) { row.Background = Skin.White; row.Hover = Skin.White; row.BorderBrush = Skin.Line; row.BorderThickness = new(1); }
        row.ContextMenu = new ContextMenu();
        row.ContextMenuOpening += (_, e) => { row.ContextMenu = MenuOf(i); row.ContextMenu.PlacementTarget = row; row.ContextMenu.IsOpen = true; e.Handled = true; };
        row.MouseDoubleClick += (_, _) => ChatWindow.Open(i.Key);
        Drag(row, i);
        _faces[i.Key] = (face, row);
        How(face, row, i);
        return row;
        static System.Windows.Documents.Inline Added(TextBlock t) { var r = new System.Windows.Documents.Run(""); t.Inlines.Add(r); return r; }
    }

    private ContextMenu MenuOf(RailItem i) => Menu(
        Item("Open in its own window", "arrow-square-out", () => ChatWindow.Open(i.Key)),
        Item(i.Pin is null ? "Pin to the top" : "Unpin", "push-pin", () => _ = Here.Repo.Pin(i, i.Pin is null)),
        Item(i.Muted ? "Unmute" : "Mute", i.Muted ? "bell" : "bell-slash", () => _ = Here.Repo.Mute(i, !i.Muted)),
        Item("Hide", "eye-slash", () => { _ = Here.Repo.Hide(i, true); Say.Line($"{i.Name} is hidden.", "Undo", () => _ = Here.Repo.Hide(i, false)); }),
        new Separator(),
        i is { IsSilicon: true, Role: "custodian", Handle: { } h } ? Item("Settings", "gear-six", () => _shell.Go("silicon/" + h)) : null,
        i.IsSilicon ? null : Item("Remove", "trash", () => Here.Do(async () => { if (await _shell.Confirm($"Remove {i.Name}?", i.IsGroup ? "You leave its messages behind in your list. You stay in the group." : "The chat leaves your list. It comes back when one of you writes.", "Remove", true) && await Here.Repo.Remove(i.Key)) _shell.LeaveChat(i.Key); }), true));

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
        return Round(Col(9, Reads(i, Row(10, new Avatar(i.Sender, 38), Col(1, Text(i.Kind == "request" ? i.Sender.Label : i.Title.OrNull() ?? i.Sender.Label, 14.5, null, FontWeights.SemiBold, false), Small(i.Words)).Grow(), i.Unread > 1 ? Tiny(i.Unread.ToString()) : null)), Row(8, no, yes)), Skin.White, 14, new(11), Skin.Line).With(b => b.Margin = new(1, 0, 1, 7)).Called($"Request from {i.Sender.Label}");
    }

    private void Hidden()
    {
        FrameworkElement List() => Card([.. Here.Repo.Hidden.Select(i => (UIElement)ListRow(i.Name, null, null, new Avatar(i.Who, 32), Btn("Show again", Kind.Second, null, () => { _ = Here.Repo.Hide(i, false); })))]);
        ISheet s = null!;
        var box = new Border { Child = List() };
        void Again() { if (Here.Repo.Hidden.Count == 0) s.Close(); else box.Child = List(); }
        Here.Repo.RailChanged += Again;
        s = _shell.Sheet("Hidden", box, 420, () => Here.Repo.RailChanged -= Again);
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
        return Tap(Row(11, new Avatar(i.Who, 32).Top(), Col(1, Row(6, Text(i.Name, 14, null, FontWeights.Medium, false).Grow(), Tiny(When.Short(e.At))), t).Grow()).Pad(9, 7), () => { _shell.OpenChat(i.Key); if (_shell.Chat is { } c && c.Chat.Key == i.Key) Here.Do(() => c.Thread.GoTo(e)); }, 12).Called($"{i.Name}: {text}");
    }
}

/// <summary>Starting a chat with someone, or a group.</summary>
public static class NewChat
{
    /// <summary>People the person knows first, then anyone by a name or an id.</summary>
    public static async Task<List<(string Id, Who Who, string Detail)>> Find(string q)
    {
        var known = Here.Repo.Items.Where(i => !i.IsGroup && i.AccountId is not null && (q.Length == 0 || $"{i.Title} {i.AccountId}".Contains(q, StringComparison.CurrentCultureIgnoreCase))).Select(i => (Id: i.AccountId!, Who: i.Who with { Name = i.Name }, Detail: i.AccountId!)).ToList();
        if (q.Length < 2) return known;
        List<Who> more = [];
        try { more = await Here.Repo.Search(q); } catch (ApiError) when (known.Count > 0) { }
        return [.. known, .. more.Where(w => w.Id != Here.Repo.MyId && known.All(k => k.Id != w.Id)).Select(w => (w.Id, w, w.Id))];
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
