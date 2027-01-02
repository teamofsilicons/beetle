namespace Beetle.App.Talk;

/// <summary>What a message in the thread can ask of its chat.</summary>
public interface IThread
{
    Core.Chat Chat { get; }
    double Wide { get; }
    bool Selecting { get; }
    bool Picked(Entry e);
    void Pick(Entry e);
    void Do(Act act, Entry e);
    void React(Entry e, React r);
    void PickEmoji(Entry e, UIElement by);
    void GoTo(string id);
    void Person(string id);
    /// <summary>One a silicon added to a message's menu.</summary>
    void Run(ChatAction a, Entry? about);
}

/// <summary>One message: who said it (in a group), what it answers, what came with it, its words, its reactions and where it has got to.</summary>
public sealed class Bubble : Grid
{
    private readonly IThread _t;
    private readonly Entry _e;
    private readonly Flex _acts;
    private readonly Border _bar;
    private readonly Border _flash;

    public static CornerRadius Corners(bool mine, bool first) => mine ? new(18, first ? 18 : 5, 5, 18) : new(first ? 18 : 5, 18, 18, 5);

    public Bubble(IThread t, Entry e, bool first, bool last, string? receipt)
    {
        (_t, _e) = (t, e);
        var chat = t.Chat;
        var (mine, group) = (e.Mine, chat.Group);
        var avatar = group && !mine;
        var sender = e.Role == "silicon" && chat.Silicon ? chat.Who : e.From;
        var wide = t.Wide - (avatar ? 42 : 0);
        Background = Skin.Clear;
        Margin = new(0, first ? 9 : 2, 0, 0);
        var body = Col(3).With(c => { c.HorizontalAlignment = mine ? HorizontalAlignment.Right : HorizontalAlignment.Left; c.MaxWidth = wide; });
        void Put(FrameworkElement x) { x.HorizontalAlignment = mine ? HorizontalAlignment.Right : HorizontalAlignment.Left; body.Children.Add(x); }
        if (e.Forwarded) Put(Row(4, Icon("arrow-bend-up-right", 12, Skin.Faint), Tiny("Forwarded", Skin.Faint)));
        if (e.Reply is { } r) Put(Quote(r, () => { if (!t.Selecting && !r.Gone) t.GoTo(r.Id); }));
        foreach (var a in e.Attachments) Put(Media.Of(a, mine, wide));
        if (!e.Text.IsBlank())
        {
            if (Ui.Emoji.Only(e.Text)) Put(Row(4, [.. Ui.Emoji.Split(e.Text.Trim()).Where(p => p.Emoji).Select(p => (UIElement)Ui.Emoji.Show(p.Text, 46))]));
            else Put(Said(chat, e.Text, e.Marked, mine, sender, first, e.Emojis, t.Person));
        }
        if (e.Failed && e.ErrorText is { } bad) Put(Row(5, Icon("warning", 13, Skin.Soft), Small(bad).AtMost(wide - 24)));

        // Beside the bubble while the pointer is on it: react, answer, and the rest.
        // As much room on every side of its buttons, and corners that lie inside each other: theirs are 9. (It is taller than a line of words, and makes none taller.)
        _acts = Row(2);
        _bar = Round(_acts, Skin.White, 13, new(3), Skin.Line).With(x => { x.Opacity = 0; x.VerticalAlignment = VerticalAlignment.Center; x.Margin = new(6, -4, 6, -4); });
        var line = mine ? Row(0, _bar, body) : Row(0, body, _bar);
        line.HorizontalAlignment = body.HorizontalAlignment;
        var all = Col(0);
        if (group && !mine && first) all.Children.Add(Ai.Beside(Tiny(sender?.Label ?? "Someone").Pad(avatar ? 46 : 12, 0, 0, 2).Left(), sender, null, null, 9.5));
        all.Children.Add(avatar ? Row(6, new Border { Width = 36, Child = last && sender is not null ? Tap(new Avatar(sender, 28), () => t.Person(sender.Id)).Left().Called(sender.Label) : null }.Bottom(), line.Grow()) : line);
        if (e.Reactions.Count > 0) all.Children.Add(Reactions(e).Pad(avatar ? 44 : 2, 3, 2, 0));
        var known = e.Code is not null;
        var foot = Row(4,
            e.Edited ? known ? Tap(Tiny("Edited"), () => t.Do(Act.Edits, e)).With(b => b.Hover = b.Down = Skin.Clear).Tip("What it said before") : Tiny("Edited") : null,
            e.Edited && receipt is not null ? Tiny("·") : null, receipt is null ? null : Tiny(receipt).Id("receipt"),
            e.Pinned is null ? null : Icon("push-pin", 11, Skin.Soft).With(i => { i.IsHitTestVisible = true; i.ToolTip = "Pinned"; }));
        if (foot.Children.Count > 0) all.Children.Add(foot.At(mine ? HorizontalAlignment.Right : HorizontalAlignment.Left).Pad(avatar ? 46 : 8, 2, 6, 0));

        _flash = new Border { CornerRadius = new(12), Background = Skin.AccentSoft, Opacity = 0, IsHitTestVisible = false, Margin = new(-8, -3, -8, -3) };
        Children.Add(_flash);
        if (t.Selecting)
        {
            all.IsHitTestVisible = false;
            var on = t.Picked(e);
            var check = Round(on ? Icon("check", 12, Skin.White) : null, on ? Skin.Accent : Skin.White, 11, null, on ? Skin.Accent : Skin.LineStrong).Wide(22).Tall(22);
            Children.Add(Row(10, check, all.Grow()));
            Cursor = Cursors.Hand;
            MouseLeftButtonUp += (_, _) => t.Pick(e);
            Focusable = true;
            KeyDown += (_, k) => { if (k.Key is Key.Space or Key.Enter) { k.Handled = true; t.Pick(e); } };
            this.Called($"{(on ? "Picked" : "Not picked")}: {Acts.Snippet(e, 80)}");
            return;
        }
        Children.Add(all);
        MouseEnter += (_, _) => { Fill(); _bar.Opacity = 1; };
        MouseLeave += (_, _) => { if (!_open) _bar.Opacity = 0; };
        PreviewMouseRightButtonUp += (_, k) => { k.Handled = true; Menu(null, k.OriginalSource); };
        // (Asked for with the keyboard, it has no place of its own.)
        ContextMenuOpening += (_, k) => { k.Handled = true; Menu(k.CursorLeft < 0 ? body : null, k.OriginalSource); };
    }

    private bool _open;

    private void Fill()
    {
        if (_acts.Children.Count > 0) return;
        Press more = null!;
        more = IconBtn("dots-three", "More", () => Menu(more), 28, Skin.Soft).Counts("message.more");
        Press face = null!;
        face = IconBtn("smiley", "React", () => { _open = true; Faces(face); }, 28, Skin.Soft).Counts("message.react");
        Make.Fill(_acts, [Acts.Reactable(_e) ? face : null, IconBtn("arrow-bend-up-left", "Reply", () => _t.Do(Act.Reply, _e), 28, Skin.Soft).Counts("message.reply"), more]);
    }

    /// <summary>The quick reactions, and a way to all of them.</summary>
    private void Faces(UIElement by)
    {
        var p = new System.Windows.Controls.Primitives.Popup { StaysOpen = false };
        p.Child = Round(FaceRow(() => p.IsOpen = false), Skin.White, 20, new(5), Skin.Line);
        p.Closed += (_, _) => { _open = false; if (!IsMouseOver) _bar.Opacity = 0; };
        Float.Open(p, by, new(Placing.Side.Above, Gap: 4, Clear: true));
    }

    private Flex FaceRow(Action close)
    {
        var row = Row(1);
        foreach (var x in Acts.Quick)
        {
            var given = _e.Reactions.Any(r => r.Mine && Acts.Same(r.Emoji, x));
            var b = Tap(Ui.Emoji.Show(x, 23), () => { close(); _t.React(_e, Acts.Tapped(x, _e)); }, 14, new(6)).Called((given ? "Take back " : "React with ") + x);
            if (given) b.Background = Skin.AccentSoft;
            row.Children.Add(b);
        }
        row.Children.Add(IconBtn("plus", "More emoji", () => { close(); _t.PickEmoji(_e, this); }, 35, Skin.Soft));
        return row;
    }

    private void Menu(UIElement? by, object? under = null)
    {
        var m = new BeetleMenu();
        if (Acts.Reactable(_e))
        {
            foreach (var x in Acts.Quick)
            {
                var given = _e.Reactions.Any(r => r.Mine && Acts.Same(r.Emoji, x));
                m.Face(Ui.Emoji.Show(x, 23), (given ? "Take back " : "React with ") + x, () => _t.React(_e, Acts.Tapped(x, _e)), given);
            }
            m.Face(Icon("plus", 17, Skin.Soft), "More reactions", () => _t.PickEmoji(_e, this));
        }
        MenuItem Line(Act a) { var (words, icon) = a == Act.Save ? ("Save " + (Acts.Saved(_e)?.Name.OrNull() ?? "file"), "download-simple") : Words(a); return Item(words, icon, () => _t.Do(a, _e), a == Act.Delete).Counts(Counted.Of(a)); }
        var acts = Acts.Groups(Acts.For(_e, Here.Repo.Features, ReportSheet.Can));
        // Words selected with the pointer are copied alone.
        var chosen = Find(this)?.Chosen ?? "";
        m.Group([chosen.Length > 0 ? Item("Copy selection", "copy", () => Pasteboard.Put(chosen)) : null])
            .Group(acts[0].Select(Line))
            .Group([.. acts[1].Select(Line), .. ChatFiles.Ways(under, _e.Attachments.Count == 1 && _e.Attachments[0].Kind is "file" or "link" ? _e.Attachments[0] : null),
                .. _t.Chat.Interface.Now.At("message").Select(a => Item(a.Label, Skin.HasIcon(a.Icon) ? a.Icon : "squares-four", () => _t.Run(a, _e)))])
            .Group(acts[2].Select(Line)).Group(acts[3].Select(Line));
        if (m.Items.Count == 0) return;
        _open = true;
        m.Closed += (_, _) => { _open = false; if (!IsMouseOver) _bar.Opacity = 0; };
        if (by is null) Float.AtPointer(m, this); else m.Open(by);
    }

    private static Selectable? Find(DependencyObject o)
    {
        for (var i = 0; i < VisualTreeHelper.GetChildrenCount(o); i++) { var c = VisualTreeHelper.GetChild(o, i); if (c is Selectable { Chosen.Length: > 0 } s) return s; if (Find(c) is { } f) return f; }
        return null;
    }

    public static (string, string) Words(Act a) => a switch
    {
        Act.Reply => ("Reply", "arrow-bend-up-left"), Act.Copy => ("Copy", "copy"), Act.Forward => ("Forward", "arrow-bend-up-right"), Act.Edit => ("Edit", "pencil-simple"), Act.Pin => ("Pin", "push-pin"), Act.Unpin => ("Unpin", "push-pin-slash"),
        Act.Select => ("Select", "check-circle"), Act.Save => ("Save file", "download-simple"), Act.Reactions => ("Reactions", "smiley"), Act.Info => ("Info", "info"), Act.Edits => ("Earlier versions", "clock-counter-clockwise"),
        Act.Inspect => ("Inspect", "code"), Act.Pack => ("Sticker pack", "sticker"), Act.Report => ("Report", "flag"), _ => ("Delete", "trash"),
    };

    /// <summary>The words of a message in its bubble.</summary>
    public static Border Said(Core.Chat chat, string text, bool marked, bool mine, Who? sender, bool first, IReadOnlyDictionary<string, string>? emojis = null, Action<string>? person = null)
    {
        var theme = chat.Interface.Now.Theme;
        var own = mine ? Tones.Fill(theme.GetValueOrDefault("bubble") ?? theme.GetValueOrDefault("accent")) : Tones.Ground(theme.GetValueOrDefault("reply"));
        Brush ground = own is { } o ? Skin.Of(o) : mine ? Skin.Accent : sender?.IsSilicon == true ? Skin.Of(Skin.Bubble(sender)) : Skin.Other;
        var light = own is { } g ? Tones.On(g) == 0xffffff : mine;
        return new Border
        {
            Background = ground, CornerRadius = Corners(mine, first), Padding = new(12, 7, 12, 8),
            Child = Rich.Make(text, new RichHow(light ? Skin.White : Skin.Ink, marked, light, 15.5 * ChatSize.By(Here.Hub.Prefs["chat_size"].Text)) { Name = id => chat.Known(id)?.Label, Person = person, Emojis = emojis ?? new Dictionary<string, string>() }),
        };
    }

    public static FrameworkElement Quote(Reply r, Action? go)
    {
        var words = Col(0, Text(r.From.Label, 12.5, Skin.Second, FontWeights.SemiBold, false), Ui.Emoji.Line(r.Gone ? "Deleted message" : r.Text.ReplaceLineEndings(" "), 13, Skin.Soft));
        return Tap(new Border { BorderBrush = Skin.LineStrong, BorderThickness = new(3, 0, 0, 0), Padding = new(8, 1, 8, 1), Child = words, MaxHeight = 42 }, go, 6).AtMost(320).Called($"Answers {r.From.Label}: {r.Text}");
    }

    private Wrap Reactions(Entry e)
    {
        var w = new Wrap { Gap = 4, Right = e.Mine, HorizontalAlignment = e.Mine ? HorizontalAlignment.Right : HorizontalAlignment.Left };
        foreach (var r in e.Reactions)
        {
            var chip = Row(4, Ui.Emoji.Show(r.Emoji, 16, r.Image), r.Count > 1 ? Text($"{r.Count}", 11.5, r.Mine ? Skin.Accent : Skin.Soft, FontWeights.Medium) : null);
            var b = new Press { Content = chip, Background = r.Mine ? Skin.AccentSoft : Skin.White, BorderBrush = r.Mine ? Skin.B(0x3460F0, 0.45) : Skin.Line, BorderThickness = new(1), Radius = new(8), Padding = new(6, 0, 6, 0), MinHeight = 24 }.Tip(r.Names.Count > 0 ? Core.Words.Listed(r.Names) : r.Emoji);
            b.Click += (_, _) => _t.React(e, Acts.Tapped(r));
            w.Children.Add(b);
        }
        return w;
    }

    /// <summary>Shown where it is, for the one who came to see it.</summary>
    public void Flash() => _flash.BeginAnimation(OpacityProperty, new System.Windows.Media.Animation.DoubleAnimation(1, 0, TimeSpan.FromSeconds(1.8)) { BeginTime = TimeSpan.FromSeconds(0.4) });
}

/// <summary>The rows of a thread that are not a message.</summary>
public static class Lines
{
    public static FrameworkElement Day(string text) => Text(text, 12, Skin.Soft, FontWeights.Medium).Middle().Pad(0, 18, 0, 5);
    public static FrameworkElement Divider(string text) => Row(10, new Border { Height = 1, Background = Skin.Line }.Grow(), Text(text, 12, Skin.Soft, FontWeights.Medium), new Border { Height = 1, Background = Skin.Line }.Grow()).Pad(12, 12);

    /// <summary>Messages of somebody they blocked, in a group: one line that opens them.</summary>
    public static FrameworkElement Folded(Fold f, Action open) =>
        Tap(Row(8, Icon("prohibit", 15, Skin.Soft), Small(f.Who.Label, Skin.Soft, false), f.Ids.Count > 1 ? Tiny($"{f.Ids.Count}") : null, Icon("caret-down", 12, Skin.Faint)), open, 10, new(11, 7, 11, 7)).With(b => { b.BorderBrush = Skin.Line; b.BorderThickness = new(1); })
            .Left().Pad(42, 9, 0, 0).Called($"{Words.Count(f.Ids.Count, "message")} from {f.Who.Label}. Show").Id("fold");

    /// <summary>Under an answer that failed: ask the same again, and what was said about it.</summary>
    public static FrameworkElement Failed(Chat chat, FailedTurn x) => Row(8,
        x.Asked is null ? null : Btn("Ask again", Kind.Second, "arrow-clockwise", chat.AskAgain).Id("message-again"),
        x.Turn.Detail is { } d ? Btn("What happened", Kind.Quiet, null, () => Here.Shell.Sheet("What happened", Rich.Code(Words.Clip(d, 20_000)), 560)).Id("what-happened") : null).Left().Pad(0, 6, 0, 2);

    /// <summary>
    /// What turns did when their words came by themselves, or when they said nothing: a quiet line. Opened, one turn shows
    /// its steps, several show a line each. <paramref name="open"/>: the turns whose lines are open, so that a line drawn again is as it was left.
    /// </summary>
    public static FrameworkElement Work(WorkRun run, HashSet<string> open, bool inside = false)
    {
        var turns = run.Turns;
        var one = turns.Count == 1 ? turns[0] : null;
        var bad = one?.ErrorText;
        var opens = turns.Any(e => e.Steps.Count > 0);
        string Name(Entry e, bool within) => within ? "in:" + e.Id : e.Id;
        bool Open() => opens && turns.Any(e => open.Contains(Name(e, inside)));
        var more = new Border();
        var caret = opens ? Icon("caret-down", 11, Skin.Faint) : null;
        void Draw()
        {
            // Made the first time it is opened.
            if (Open() && more.Child is null) more.Child = one is not null ? Steps(one.Steps) : new Border { BorderBrush = Skin.Line, BorderThickness = new(1, 0, 0, 0), Margin = new(12, 2, 0, 0), Padding = new(3, 0, 0, 0), Child = Col(0, [.. turns.Select(e => (UIElement)Work(WorkRun.Of(e), open, true))]) };
            more.Show(Open());
            if (caret is not null) caret.Text = Skin.Glyph(Open() ? "caret-up" : "caret-down");
        }
        Press head = null!;
        void Turn()
        {
            // One turn that is open to its steps is open to them too once it is among several.
            if (Open()) foreach (var e in turns) { open.Remove(Name(e, inside)); if (one is not null) open.Remove(Name(e, true)); }
            else { open.Add(Name(turns[0], inside)); if (one is not null) open.Add(Name(one, true)); }
            Draw();
            // However much came under it, the line itself stays in sight.
            if (Open()) head.Later(() => head.BringIntoView(), DispatcherPriority.ContextIdle);
        }
        head = Tap(Row(6, inside && bad is null ? null : Icon(bad is null ? "sparkle" : "warning", 14, Skin.Soft), Small(bad ?? run.Words), caret), opens ? Turn : null, 8, new(6, 3, 6, 3)).Left();
        Draw();
        return Col(2, head, more).Pad(0, inside ? 0 : 5, 0, inside ? 0 : 1);
    }

    public static FrameworkElement Steps(IEnumerable<Step> list) => Col(5, [.. list.Select(s => (UIElement)Col(1,
        Row(7, Icon(s.Status switch { "done" or "ok" or "completed" => "check", "failed" or "error" => "warning", _ => "circle-notch" }, 12, Skin.Faint), Small(s.Label.OrNull() ?? s.Kind, Skin.Second, false)),
        s.Detail.IsBlank() || s.Kind == "think" ? null : Text(s.Detail.Length > 400 ? s.Detail[..400] + "…" : s.Detail, 12, Skin.Soft).With(t => { t.FontFamily = Skin.Mono; t.Margin = new(19, 0, 0, 0); t.MaxHeight = 66; })))]).Pad(12, 2, 0, 4);

    public static FrameworkElement Stuck(Blocked b, string silicon, Action fix) => Row(6, Icon("warning", 14, Skin.Soft), Small(b.Words(silicon, Here.Repo.Space.IsOrg)).AtMost(520), b.Button is { } w ? Btn(w, Kind.Quiet, null, fix).With(x => { x.MinHeight = 26; x.Padding = new(8, 0, 8, 0); }) : null).Left().Pad(6, 8, 0, 2);

    /// <summary>A silicon working on a reply: its words as they come, or what it is doing now.</summary>
    public static FrameworkElement Live(Core.Chat chat, Live live)
    {
        FrameworkElement body = live.Text.IsBlank() ? Wait(Skin.Of(Skin.Bubble(chat.Who))) : Bubble.Said(chat, live.Text, true, false, chat.Who, true).AtMost(680).Left();
        return Col(3, body, chat.Interface.Now.Hides("activity") ? null : LiveLine(live)).Pad(0, 9, 0, 0).Called($"{chat.Title} is working");
    }

    public static string? LiveWords(Live live)
    {
        if (live.Steps.Count == 0) return null;
        if (!live.Text.IsBlank()) return $"Working · {live.Steps.Count} step{(live.Steps.Count == 1 ? "" : "s")}";
        return (live.Steps[^1].Label.OrNull() ?? "Working").TrimEnd(' ', '.', ':', '…') + "…";
    }

    private static FrameworkElement? LiveLine(Live live)
    {
        if (LiveWords(live) is not { } words) return null;
        var steps = Steps(live.Steps).Show(false);
        return Col(0, Tap(Tiny(words), () => steps.Show(!steps.IsVisible), 6, new(8, 2, 8, 2)).Left(), steps);
    }

    private static Border Wait(Brush ground) => new Border { Background = ground, CornerRadius = Bubble.Corners(false, true), Padding = new(15, 11, 13, 11), Child = new Dots(Skin.B(0x1b1b1b, 0.5), 7) }.Left();
    public static FrameworkElement Typing(IReadOnlyList<string> names) => Row(8, Wait(Skin.Other), Tiny(string.Join(", ", names) + (names.Count == 1 ? " is typing" : " are typing"))).Left().Pad(0, 9, 0, 0);

    /// <summary>One of the carbon's own on its way.</summary>
    public static FrameworkElement Going(Core.Chat chat, Outgoing o, double wide)
    {
        var body = Col(3).With(c => { c.HorizontalAlignment = HorizontalAlignment.Right; c.MaxWidth = wide; });
        foreach (var a in o.Attachments) body.Children.Add(Media.Of(a, true, wide, a.Local is { } l ? chat.Uploads.GetValueOrDefault(l) : null, !o.Failed && !o.Waiting).Right());
        if (!o.Text.IsBlank()) body.Children.Add((Ui.Emoji.Only(o.Text) ? Ui.Emoji.Line(o.Text.Trim(), 36) : (FrameworkElement)Bubble.Said(chat, o.Text, false, true, null, true)).Right());
        UIElement Act(string w, Brush ink, Action go) => Tap(Text(w, 11.5, ink, FontWeights.SemiBold), go, 5, new(4, 1, 4, 1));
        async void Drop() { if (await Here.Shell.Confirm(SureWords.DeleteUnsent)) chat.Discard(o.Nonce); }
        var foot = o.Failed ? Row(3, Icon("warning-circle", 12, Skin.Bad), Tiny(SureWords.NotSent, Skin.Bad).Tip(SureWords.NotSentLong), Act("Try again", Skin.Accent, () => chat.Retry(o.Nonce)), Act("Delete", Skin.Soft, Drop))
            : o.Waiting ? Row(3, Icon("clock", 12, Skin.Faint), Tiny("Sends when you’re online"), Act("Delete", Skin.Soft, Drop)) : Row(3, Icon("clock", 12, Skin.Faint).Tip("Sending"));
        return Col(2, body, foot.Right().Pad(0, 0, 5, 0)).Pad(0, 7, 0, 0);
    }
}
