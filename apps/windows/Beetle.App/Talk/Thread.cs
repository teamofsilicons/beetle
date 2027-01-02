namespace Beetle.App.Talk;

/// <summary>The messages of a chat, oldest first, kept at its newest while the reader is there.</summary>
public sealed class Thread_ : Grid
{
    private sealed record Item(string Key, object What, bool First = false, bool Last = false, string? Receipt = null)
    {
        public bool Same(Item o) => Key == o.Key && First == o.First && Last == o.Last && Receipt == o.Receipt && (ReferenceEquals(What, o.What) || What switch { Entry e => o.What is Entry x && e.Json.Equals(x.Json), string s => o.What is string x && s == x, WorkRun w => o.What is WorkRun x && w.Same(x), CallCard c => c.Equals(o.What), Fold f => o.What is Fold x && f.Same(x), Outgoing => false, _ => false });
    }

    private readonly Core.Chat _chat;
    private readonly IThread _t;
    private readonly Flex _list = new() { Down = true, MaxWidth = 860, Margin = new(22, 14, 22, 12) };
    private readonly ScrollViewer _scroll;
    private readonly Press _down;
    private readonly TextBlock _new;
    private readonly Dictionary<string, (Item Item, FrameworkElement View)> _shown = [];
    private readonly HashSet<string> _works = [];       // the turns whose lines are open
    private readonly HashSet<string> _unfolded = [];    // messages of somebody blocked that were opened
    private bool _stick = true, _due, _above;
    private int _missed;

    public Thread_(IThread t)
    {
        _t = t;
        _chat = t.Chat;
        _scroll = Scroll(_list);
        _scroll.ScrollChanged += Scrolled;
        _new = Text("", 12.5, Skin.Accent, FontWeights.SemiBold);
        _down = new Press { Content = Row(6, _new, Icon("arrow-down", 15)), Background = Skin.White, BorderBrush = Skin.Line, BorderThickness = new(1), Radius = new(17), MinHeight = 34, MinWidth = 34, Padding = new(9, 0, 9, 0), HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Bottom, Margin = new(0, 0, 0, 10), Visibility = Visibility.Collapsed }.Tip("Newest messages");
        _down.Click += (_, _) => ToEnd();
        Children.Add(_scroll);
        Children.Add(_down);
        SizeChanged += (_, e) => { if (e.WidthChanged && Math.Abs(e.NewSize.Width - e.PreviousSize.Width) > 24) { _shown.Clear(); Refresh(); } };
    }

    public double Wide => Math.Clamp((ActualWidth is > 0 and var w ? Math.Min(w, 904) : 800) * 0.76, 240, 640);
    public void ToEnd() { _stick = true; _missed = 0; _scroll.ScrollToEnd(); Down(); }
    public void Again() { _shown.Clear(); Refresh(); }

    /// <summary>Drawn again soon, once for all that changes meanwhile.</summary>
    public void Refresh()
    {
        if (_due) return;
        _due = true;
        Dispatcher.BeginInvoke(DispatcherPriority.Background, () => { _due = false; Draw(); });
    }

    public void Arrived() { if (!_stick) { _missed++; Down(); } }

    private static bool Run(Entry a, Entry b) => a.Role == b.Role && a.From?.Id == b.From?.Id && When.SameDay(a.At, b.At) && When.MinutesApart(a.At, b.At) < 5;

    private List<Item> Items()
    {
        var o = new List<Item>();
        if (_chat.LoadingOlder) o.Add(new("older", "older"));
        var work = !_chat.Interface.Now.Hides("activity");
        var list = _chat.Entries.Where(e => e.Bubbly || e.Role == "divider" || e.Role == "silicon" && (e.Steps.Count > 0 && work || e.ErrorText is not null)).ToList();
        var mine = list.LastOrDefault(e => e.Mine)?.Id;
        string? day = null;
        // The calls, where they happened: one between two messages ends the run they are in (CallRow.cs).
        var calls = CallLog.Among(_chat.Calls.Shown, [.. list.Select(e => e.At)]);
        void Rang(int i)
        {
            foreach (var c in calls.GetValueOrDefault(i) ?? [])
            {
                if (When.Parse(c.At) is { } d && d.ToLocalTime().ToString("yyyyMMdd") is var k && k != day) { day = k; o.Add(new("d-" + k, When.DayLine(c.At))); }
                o.Add(new("call-" + c.RingId, c));
            }
        }
        for (var i = 0; i < list.Count; i++)
        {
            Rang(i);
            var e = list[i];
            if (o.Count > 0 && o[^1].What is WorkRun run && run.Takes(e)) { o[^1] = o[^1] with { What = run.And(e) }; continue; }
            if (e.At is { } at && When.Parse(at) is { } d && d.ToLocalTime().ToString("yyyyMMdd") is var k && k != day) { day = k; o.Add(new("d-" + k, When.DayLine(at))); }
            if (e.Role == "divider") { o.Add(new("dv-" + e.Id, (object)("|" + (e.Text.OrNull() ?? "New session")))); continue; }
            // What somebody they blocked writes in a group is one line, for as many as follow each other.
            if (_chat.Group && !_unfolded.Contains(e.Id) && Here.Hub.Trust.Blocks.Folds(e))
            {
                if (o.Count > 0 && o[^1].What is Fold f && f.Takes(e)) o[^1] = o[^1] with { What = f.And(e) };
                else o.Add(new("f-" + e.Id, new Fold(e.From!, [e.Id])));
                continue;
            }
            if (!e.Bubbly) { o.Add(new("w-" + e.Id, WorkRun.Of(e))); continue; }
            var receipt = e.Mine && e.Id == mine && _chat.Out.Count == 0 ? e.Status switch { "read" => "Read", "delivered" => "Delivered", "sent" => "Sent", _ => null } : null;
            var (before, after) = (i > 0 && !calls.ContainsKey(i) ? list[i - 1] : null, i + 1 < list.Count && !calls.ContainsKey(i + 1) ? list[i + 1] : null);
            o.Add(new(e.Nonce is { } n ? "m-" + n : "m-" + e.Id, e, before is not { Bubbly: true } || !Run(before, e), after is not { Bubbly: true } || !Run(e, after), receipt));
        }
        Rang(list.Count);
        o.AddRange(_chat.Out.Select(x => new Item("m-" + x.Nonce, x)));
        if (_chat.Live is { } l) o.Add(new("live", l));
        else if (_chat.Blocked is { } b) o.Add(new("stuck", b));
        else if (_chat.Failed is { } bad) o.Add(new("failed", bad));
        if (_chat.Typing.Names.Count > 0 && _chat.Live is null) o.Add(new("typing", _chat.Typing.Names));
        return o;
    }

    private FrameworkElement View(Item i) => i.What switch
    {
        string when i.Key == "older" => new Dots { HorizontalAlignment = HorizontalAlignment.Center, Margin = new(0, 6, 0, 8) },
        string s when s.StartsWith('|') => Lines.Divider(s[1..]),
        string s => Lines.Day(s),
        WorkRun w => Lines.Work(w, _works),
        CallCard c => CallRow.Make(_chat, c),
        Fold f => Lines.Folded(f, () => { _unfolded.UnionWith(f.Ids); _stick = false; Refresh(); }),
        Entry e => new Bubble(_t, e, i.First, i.Last, i.Receipt),
        Outgoing o => Lines.Going(_chat, o, Wide),
        Live l => Lines.Live(_chat, l),
        FailedTurn x => Lines.Failed(_chat, x),
        Blocked b => Lines.Stuck(b, _chat.Title, () => Here.Shell.Go("home")),
        IReadOnlyList<string> n => Lines.Typing(n),
        _ => new Border(),
    };

    private void Draw()
    {
        var items = Items();
        var keys = items.Select(i => i.Key).ToHashSet();
        // A turn that only worked is over, and its line has taken it in.
        var settles = _stick && _shown.ContainsKey("live") && items.Count > 0 && items[^1].What is WorkRun && SystemParameters.ClientAreaAnimation ? _scroll.ExtentHeight : 0;
        foreach (var gone in _shown.Keys.Where(k => !keys.Contains(k)).ToList()) _shown.Remove(gone);
        var views = new List<FrameworkElement>(items.Count);
        foreach (var i in items)
        {
            if (_shown.TryGetValue(i.Key, out var was) && was.Item.Same(i)) { views.Add(was.View); continue; }
            var v = View(i);
            _shown[i.Key] = (i, v);
            views.Add(v);
        }
        // Only what moved is touched: the rest keeps its place and its selection.
        var kids = _list.Children;
        for (var n = 0; n < views.Count; n++)
        {
            if (n < kids.Count && ReferenceEquals(kids[n], views[n])) continue;
            if (kids.Contains(views[n])) kids.Remove(views[n]);
            else if (n < kids.Count && !views.Contains((FrameworkElement)kids[n])) kids.RemoveAt(n);
            kids.Insert(Math.Min(n, kids.Count), views[n]);
        }
        while (kids.Count > views.Count) kids.RemoveAt(kids.Count - 1);
        if (settles > 0) Settle(settles);
        if (_stick) this.Later(() => _scroll.ScrollToEnd());
    }

    /// <summary>Its row at the end is gone: what is above comes down to its place, instead of being there at once.</summary>
    private void Settle(double was)
    {
        _scroll.ScrollToEnd();
        _scroll.UpdateLayout();
        var by = was - Math.Max(_scroll.ExtentHeight, _scroll.ViewportHeight);
        if (by is <= 1 or > 400) return;
        var move = new TranslateTransform();
        _list.RenderTransform = move;
        move.BeginAnimation(TranslateTransform.YProperty, new System.Windows.Media.Animation.DoubleAnimation(-by, 0, TimeSpan.FromMilliseconds(220)) { EasingFunction = new System.Windows.Media.Animation.CubicEase() });
    }

    private void Scrolled(object s, ScrollChangedEventArgs e)
    {
        if (!ReferenceEquals(e.OriginalSource, _scroll)) return;
        if (e.ExtentHeightChange != 0 && _stick) { _scroll.ScrollToEnd(); return; }
        // Older messages came in above: what was being read stays where it is.
        if (e.ExtentHeightChange > 0 && _above) { _above = false; _scroll.ScrollToVerticalOffset(e.VerticalOffset + e.ExtentHeightChange); return; }
        if (e.ExtentHeightChange == 0 && e.ViewportHeightChange == 0) _stick = e.VerticalOffset >= _scroll.ScrollableHeight - 40;
        else if (_stick) _scroll.ScrollToEnd();
        if (_stick) _missed = 0;
        Down();
        if (e.VerticalOffset < 500 && _chat.HasOlder && !_chat.LoadingOlder && !_stick) Older();
    }

    private async void Older() { _above = true; await _chat.LoadOlder(); await Dispatcher.InvokeAsync(() => { }, DispatcherPriority.ContextIdle); _above = false; }

    private void Down() { _new.Text = _missed > 0 ? $"{_missed} new" : ""; _new.Show(_missed > 0); _down.Show(!_stick); }

    /// <summary>Takes the reader to a message, reading further back until it is there.</summary>
    public async Task GoTo(Entry e)
    {
        if (!await _chat.Reach(e)) { Say.Line("That message is not here any more."); return; }
        Go(e.Id);
    }

    public bool Go(string id)
    {
        var e = _chat.Entries.FirstOrDefault(x => x.Id == id || x.Code == id);
        if (e is null) return false;
        _stick = false;
        Draw();
        this.Later(() =>
        {
            if (!_shown.TryGetValue(e.Nonce is { } n ? "m-" + n : "m-" + e.Id, out var v)) return;
            UpdateLayout();
            var y = v.View.TranslatePoint(new(0, 0), _list).Y;
            _scroll.ScrollToVerticalOffset(Math.Max(0, y - _scroll.ViewportHeight / 3));
            (v.View as Bubble)?.Flash();
        }, DispatcherPriority.ContextIdle);
        return true;
    }

    public void Page(bool up) { if (up) _scroll.PageUp(); else _scroll.PageDown(); }
}
