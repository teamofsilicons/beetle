using Beetle.App.Sys;

namespace Beetle.App.Views;

/// <summary>
/// Calls have a window of their own. With sound it is a small card, on top while it rings and out of the way of the chat.
/// When somebody's camera is on, or their screen is shown, it grows, their picture fills it, and the controls go away after
/// a while. Made small, it stays on top of everything and shows the other person.
/// </summary>
public sealed class CallWindow : Window
{
    private enum As { Card, Large, Small }
    private static CallWindow? _open;
    private readonly Grid _root = new();
    private readonly Border _card = new() { Padding = new(22, 26, 22, 18) }, _head = new(), _foot = new(), _coming = new(), _adding = new();
    private readonly CallStage _stage = new();
    private readonly SelfView _self = new();
    private readonly DispatcherTimer _hush = new() { Interval = TimeSpan.FromSeconds(4) };
    private As _as = As.Card;
    private bool _small, _keys;
    private System.Windows.Size _large = new(900, 560);
    private string _isCard = "", _isOver = "", _isComing = "";
    private TextBlock? _time, _timeOver;
    private Point? _press;
    private Point _mouse;

    internal CallWindow()
    {
        Title = "Call";
        Icon = Here.Shell?.Icon;
        var a = SystemParameters.WorkArea;
        (Width, Height) = CardSize(a);
        ResizeMode = ResizeMode.CanMinimize;
        Background = Skin.White;
        FontFamily = Skin.Font;
        UseLayoutRounding = true;
        ShowActivated = false;
        Content = _root;
        _adding.Show(false);
        foreach (var e in new UIElement[] { _stage, _card, _self, _head, _foot, _coming, _adding }) _root.Children.Add(e);
        SourceInitialized += (_, _) => Native.Frame(this, _as == As.Card ? 0xFFFFFF : 0x161616);
        (Left, Top) = (a.Right - Width - 24, Math.Max(a.Top, a.Bottom - Height - 24));
        Talk.Media.Every(TimeSpan.FromSeconds(1), _root, Time);
        _hush.Tick += (_, _) => Hush();
        StateChanged += (_, _) => _stage.Ask();
        Closing += (_, _) =>
        {
            _open = null;
            _hush.IsEnabled = false;
            Awake.Watched(false);
            var c = Here.Calls;
            foreach (var r in c.ToShow.ToList()) c.Decline(r.RingId);
            foreach (var o in c.Offers.ToList()) c.NotHere(o.RingId);
            if (c.Waiting is not null) c.NotNow();
            if (c.Now is not null) c.End();
        };
        PreviewKeyDown += (_, e) => { _keys = true; Stir(); };
        PreviewMouseDown += (_, _) => { _keys = false; Stir(); };
        // WPF says that the mouse moved also when only what is under it did, as when the controls go away.
        MouseMove += (_, e) => { var at = e.GetPosition(this); if (at == _mouse) return; _mouse = at; _keys = false; Stir(); };
        MouseLeave += (_, _) => { if (_as == As.Small) _foot.Show(false); };
        KeyDown += (_, e) =>
        {
            // (What is typed there is a name, not Mute.)
            if (_adding.IsVisible) { if (e.Key == Key.Escape) { NoAdding(); e.Handled = true; } return; }
            if (Here.Calls.Now is not { } n) return;
            if (e.Key == Key.Escape && n.Over) { Close(); return; }
            // It goes on: only its window gets small.
            if (e.Key == Key.Escape && _as == As.Large) { Shrink(true); e.Handled = true; return; }
            if (n.Over || Keyboard.Modifiers != ModifierKeys.None) return;
            if (e.Key == Key.M) Here.Calls.Mute(!n.Muted);
            else if (e.Key == Key.V && n.Films) Here.Calls.Film(Here.Calls.Camera?.Wanted != true);
        };
        // The small one is moved by its picture, and a press on it makes it large again.
        MouseLeftButtonDown += (_, e) => { if (_as == As.Small) { _press = new(Left, Top); DragMove(); if (_press is { } p && Math.Abs(p.X - Left) + Math.Abs(p.Y - Top) < 4) Shrink(false); _press = null; } };
    }

    // Wide enough for six buttons beside each other, and high enough for all that is said before the first call.
    private static (double, double) CardSize(Rect screen) => (376, Math.Min(520, screen.Height));

    /// <summary>Opens, changes and closes with what the calls say.</summary>
    public static void Follow()
    {
        var c = Here.Calls;
        // A call that is answered has stopped ringing for a moment before it is on: it stays the same window, where they put it.
        if (Nothing(c)) { _open?.Dispatcher.BeginInvoke(() => { if (!Nothing(c)) return; var w = _open; _open = null; w?.Close(); }, DispatcherPriority.Background); return; }
        if (_open is null) { _open = new(); _open.Draw(); _open.Show(); }
        if (c.Rings.Any(c.Heard)) Native.Flash(_open);
        if (c.Waiting is not null) _open.Activate();
        _open.Draw();
    }

    private static bool Nothing(Calls c) => c.Now is null && c.ToShow.Count == 0 && c.Offers.Count == 0 && c.Waiting is null;

    internal static CallWindow? Now => _open;

    // ---------- how large it is ----------

    private void Be(As now)
    {
        Topmost = now == As.Small || Here.Calls.Rings.Any(Here.Calls.Heard);
        if (_as == now) return;
        if (_as == As.Large && WindowState == WindowState.Normal) _large = new(ActualWidth, ActualHeight);
        _as = now;
        if (WindowState == WindowState.Maximized) WindowState = WindowState.Normal;
        var a = SystemParameters.WorkArea;
        var (right, bottom) = (Left + ActualWidth, Top + ActualHeight);
        (MinWidth, MinHeight) = (0, 0);
        WindowStyle = now == As.Small ? WindowStyle.None : WindowStyle.SingleBorderWindow;
        ResizeMode = now switch { As.Card => ResizeMode.CanMinimize, As.Large => ResizeMode.CanResize, _ => ResizeMode.NoResize };
        (Width, Height) = now switch { As.Card => CardSize(a), As.Large => (Math.Min(_large.Width, a.Width - 20), Math.Min(_large.Height, a.Height - 20)), _ => (320, 180) };
        if (now == As.Large) (MinWidth, MinHeight) = (480, 340);
        // Its far corner stays where it was, as far as the screen goes.
        (Left, Top) = (Math.Clamp(right - Width, a.Left, Math.Max(a.Left, a.Right - Width)), Math.Clamp(bottom - Height, a.Top, Math.Max(a.Top, a.Bottom - Height)));
        Background = now == As.Card ? Skin.White : _stage.Background;
        if (IsLoaded) Native.Frame(this, now == As.Card ? 0xFFFFFF : 0x161616);
        _isOver = "";
    }

    internal void Shrink(bool on) { _small = on; Draw(); Stir(); }

    // ---------- the controls go away, and come back ----------

    private void Stir()
    {
        _hush.Stop();
        if (_as == As.Card) return;
        Cursor = null;
        Bare(false);
        _foot.Show(true);
        if (_as == As.Large) _hush.Start();
    }

    private void Hush()
    {
        // Not while a button is about to be pressed, or the keyboard is on one.
        if (_as != As.Large || _adding.IsVisible || _foot.IsMouseOver || _head.IsMouseOver || _self.IsMouseOver || (_keys && _foot.IsKeyboardFocusWithin) || Here.Calls.Now is not { Over: false } || Mouse.Captured is not null) return;
        _hush.Stop();
        Bare(true);
        _foot.Show(false);
        if (_stage.IsMouseOver) Cursor = Cursors.None;
    }
    // That their screen is seen, and whether silicons see them, stays to be read when the rest at the top goes away: it goes on being sent.
    private void Bare(bool on)
    {
        var stays = false;
        if (_head.Child is Border { Child: Flex col }) foreach (UIElement l in col.Children) { var seen = System.Windows.Automation.AutomationProperties.GetAutomationId(l) is "call-seen-by" or "call-shown"; stays |= seen; l.Show(!on || seen); }
        _head.Show(_as == As.Large && (!on || stays));
    }
    internal bool Quiet => _foot.Visibility != Visibility.Visible;

    // ---------- what it shows ----------

    private static string Words_(CallNow n) => n.Sending is { } to && n.Phase == CallPhase.On ? $"Waiting for {to}…" : n.Phase == CallPhase.On && n.AnsweredAt is { } at ? When.Duration((int)(DateTimeOffset.Now - at).TotalMilliseconds) : n.Words;
    private void Time() { if (Here.Calls.Now is { } n) foreach (var t in new[] { _time, _timeOver }) if (t is not null) t.Text = Words_(n); }

    internal void Draw()
    {
        var c = Here.Calls;
        var n = c.Now;
        var filmed = n is { Over: false } && (c.Seen || (_small && n.Phase == CallPhase.On)) && c.Waiting is null;
        if (!filmed) _small = false;
        Be(!filmed ? As.Card : _small ? As.Small : As.Large);
        _stage.Show(filmed);
        _card.Show(!filmed);
        if (c.Camera is { } cam && n is { Over: false }) { _self.Foot = filmed ? 12 : 96; _self.Take(cam); if (_as == As.Small || (!filmed && (c.ToShow.Count > 0 || c.Offers.Count > 0 || c.Waiting is not null))) _self.Show(false); } else _self.Show(false);
        Awake.Watched(n is { Over: false } && (c.Seen || c.Sharing || c.Camera?.Wanted == true));
        if (_adding.Child is not null) { if (!c.MayAdd || c.Waiting is not null || _as == As.Small) NoAdding(); else AddsAt(); }
        if (filmed && c.Sight is { } s) { _stage.Take(n!, s, _small); Over(n!); } else { _head.Show(false); _foot.Show(false); _coming.Show(false); (_isOver, _isComing) = ("", ""); _timeOver = null; Card(); }
    }

    private static Press Round_(string icon, string words, Brush ground, Brush ink, Action go, double size = 56, bool fill = false)
    {
        var light = ((SolidColorBrush)ground).Color.A < 255;
        return new Press { Content = Icon(icon, size * 0.41, ink, fill), Background = ground, Hover = light ? Skin.B(0xFFFFFF, 0.28) : Skin.Of(Skin.Mix(Rgb(ground), 0, 0.08)), Down = light ? Skin.B(0xFFFFFF, 0.36) : Skin.Of(Skin.Mix(Rgb(ground), 0, 0.16)), Width = size, Height = size, Radius = new(size * 0.32) }.Tip(words).With(b => b.Click += (_, _) => go());
    }
    private static int Rgb(Brush b) { var c = ((SolidColorBrush)b).Color; return c.R << 16 | c.G << 8 | c.B; }

    /// <summary>The buttons of a call that is on, on the card or over the picture.</summary>
    private Flex Buttons(CallNow n, bool dark, double size, double gap)
    {
        var c = Here.Calls;
        var (ground, ink) = dark ? (Skin.B(0xFFFFFF, 0.18), Skin.White) : (Skin.Muted, Skin.Ink);
        var (lit, on) = dark ? (Skin.White, Skin.Ink) : (Skin.Primary, Skin.White);
        // In the card and the small window there is room for so many: then they are smaller.
        var send_ = n.Joined && n.Phase == CallPhase.On && (n.Sending is not null || c.Places.Count > 0);
        var adds = c.MayAdd && _as != As.Small;
        var count = 2 + (n.Films ? 1 : 0) + (n.Shares ? 1 : 0) + (send_ ? 1 : 0) + (adds ? 1 : 0) + (n.Key is not null && _as != As.Small ? 1 : 0) + (_as == As.Card ? 0 : 1);
        if (_as == As.Card && count > 5) (size, gap) = count == 6 ? (45, 8) : (38, 7);
        if (_as == As.Large && count > 7) (size, gap) = (44, 8);
        if (_as == As.Small && count > 6) gap = 6;
        var row = Row(gap, Round_(n.Muted || n.MicOff ? "microphone-slash" : "microphone", n.MicOff ? "The microphone is off" : n.Muted ? "Unmute (M)" : "Mute (M)", n.Muted ? lit : ground, n.Muted ? on : ink, () => { if (n.MicOff) Settings_.Open("ms-settings:privacy-microphone"); else c.Mute(!n.Muted); }, size).Id("call-mute"));
        if (n.Films)
        {
            var film = c.Camera?.Wanted == true;
            row.Children.Add(Round_(film ? "video-camera" : "video-camera-slash", film ? "Stop video (V)" : "Start video (V)", film ? lit : ground, film ? on : ink, () => c.Film(!film), size, film).Id("call-video"));
        }
        if (n.Shares)
        {
            Press share = null!;
            share = c.Sharing ? Round_("x-square", "Stop sharing", lit, on, c.Unshare, size) : Round_("screencast", "Share screen", ground, ink, () => Shares(share), size);
            row.Children.Add(share.Id("call-share"));
        }
        if (send_)
        {
            Press send = null!;
            send = n.Sending is not null ? Round_("arrow-u-up-left", "Take back", lit, on, c.TakeBack, size) : Round_("phone-transfer", "Send to…", ground, ink, () =>
            {
                Menu([.. c.Places.Select(d => (object)Item(d.Label, d.Icon, () => c.SendTo(d)))]).Open(send, true);
                _ = c.FindPlaces();
            }, size);
            row.Children.Add(send.Id("call-send"));
        }
        if (adds) row.Children.Add(Round_("user-plus", "Add people", ground, ink, Adds, size).Id("call-add"));
        if (n.Key is { } k && _as != As.Small) row.Children.Add(Round_("chat-circle", "Open the chat", ground, ink, () => { if (_as == As.Large) Shrink(true); Here.Shell.Raise(); Here.Shell.OpenChat(k, n.By); }, size));
        if (_as == As.Large) row.Children.Add(Round_("picture-in-picture", "Make it small, on top of everything", ground, ink, () => Shrink(true), size).Id("call-small"));
        if (_as == As.Small) row.Children.Add(Round_("arrows-out-simple", "Make it large", ground, ink, () => Shrink(false), size).Id("call-large"));
        row.Children.Add(Round_("phone-disconnect", "End", Skin.Bad, Skin.White, c.End, size, true).Id("call-end"));
        return row;
    }

    // Windows has no question of its own here, so one press does not do it: what is shown is said, and which screen is chosen.
    private static async void Shares(Press by)
    {
        var all = await Here.Calls.AllScreens();
        Menu([new MenuItem { Header = "Everyone on the call sees what’s on your screen, notifications too.", IsEnabled = false }, .. all.Select(s => (object)Item(s.Name, "monitor", () => Here.Calls.Share(s.Id)).Id("share-screen"))]).Open(by, true);
    }

    // ---------- adding people ----------

    private readonly List<string> _there = [];

    private void Adds()
    {
        List<(string Id, Who Who)> picked = [];
        var most = Small($"{Adding.Most} at once at the most.", Skin.Warn).Show(false);
        var go = Btn("Add", Kind.Accent, null, () => { NoAdding(); Here.Calls.Add([.. picked.Select(p => p.Who with { Id = p.Id })]); }).Id("call-add-them");
        go.IsEnabled = false;
        _adding.Child = Round(Scroll(Col(10, Row(8, Title("Add people").Grow(), IconBtn("x", "Close", NoAdding, 30).Id("call-add-close")),
            Talk.Pickers.People(NewChat.Find, _there, p => { picked = [.. p]; most.Show(p.Count > Adding.Most); go.IsEnabled = p.Count is > 0 and <= Adding.Most; }, "Name, or an id like c:name", Math.Clamp(ActualHeight - 250, 90, 330)), most, go)), Skin.White, 0, new(18, 14, 18, 16));
        AddsAt();
        _adding.Show(true);
        Activate();
    }

    // All of the card, or in the middle of a picture. A camera can come on, or somebody else be added, while they pick.
    private void AddsAt()
    {
        _there.Clear();
        _there.AddRange(Here.Calls.Now?.There ?? []);
        if ((Here.Calls.Now?.By ?? Here.Hub).Repo.MyId is { } me) _there.Add(me);
        var (large, b) = (_as == As.Large, (Border)_adding.Child);
        _adding.Background = large ? Skin.B(0x000000, 0.35) : Skin.White;
        b.CornerRadius = new(large ? 16 : 0);
        (b.MaxWidth, b.Margin) = (large ? 400 : double.PositiveInfinity, new(large ? 20 : 0));
        b.VerticalAlignment = large ? VerticalAlignment.Center : VerticalAlignment.Stretch;
    }

    private void NoAdding() { _adding.Show(false); _adding.Child = null; Stir(); }

    /// <summary>Taking these off the call, or no longer ringing them: those that the carbon may.</summary>
    internal static ContextMenu Taking(IEnumerable<Face> faces) => Menu([.. faces.Where(Here.Calls.MayRemove).Select(f => (object)Item(f.Taking(), f.On ? "user-minus" : "phone-x", () => Here.Calls.Remove(f), true).Id("call-remove"))]);

    /// <summary>Somebody on the call, or several there was no room for. Where one may be taken off it, a press offers that.</summary>
    private static FrameworkElement Person_(FrameworkElement look, string name, IReadOnlyList<Face> faces)
    {
        if (!faces.Any(Here.Calls.MayRemove)) return look.Called(name);
        Press b = null!;
        b = Tap(look, () => Taking(faces).Open(b), 10, new(4)).Called(name).Id("call-person");
        return b;
    }

    /// <summary>The others on a call of several: bright once they are on it, pale while it still rings for them.</summary>
    private static FrameworkElement Faces(IReadOnlyList<Face> all, Hub? by)
    {
        var size = all.Count switch { 1 => 96, > 8 => 40, _ => 48 };
        var w = new WrapPanel { HorizontalAlignment = HorizontalAlignment.Center };
        var fits = all.Count > 12 ? 11 : all.Count;
        foreach (var p in all.Take(fits)) w.Children.Add(Person_(Col(4, new Avatar(p.Who, size, by) { Opacity = p.On ? 1 : 0.4 }, all.Count > 1 ? Ai.Beside(Tiny(p.Who.FirstName).AtMost(64).Middle(), p.Who, by, null, 9) : null), $"{Ai.Spoken(p.Who, by)}, {(p.On ? "on the call" : "ringing")}", [p]).Pad(3));
        if (all.Count > fits) w.Children.Add(Person_(Round(Text($"+{all.Count - fits}", 13, Skin.Second).Middle(), Skin.Muted, 12).Wide(size).Tall(size), $"{all.Count - fits} more", [.. all.Skip(fits)]).Pad(3).Top());
        return w;
    }

    /// <summary>What there is to say about the call, a line each.</summary>
    private static IEnumerable<FrameworkElement> Lines_(CallNow n, bool dark)
    {
        var c = Here.Calls;
        if (n.Trouble is { } t)
        {
            var words = Small(CameraException.Words(t), dark ? Skin.White : Skin.Warn).Id("camera-trouble");
            yield return t == CameraTrouble.Refused ? Row(8, words, Tap(Text("Open Settings", 13, dark ? Skin.White : Skin.Accent, FontWeights.SemiBold, false), () => Settings_.Open("ms-settings:privacy-webcam"), 6, new(5, 2, 5, 2)).Id("camera-settings")) : words;
        }
        if (n.StillRung() is { } rung)
        {
            var faces = n.People.Where(p => !p.On && c.MayRemove(p)).ToList();
            var words = Small(rung, dark ? Skin.White : null).Id("call-rings");
            if (faces.Count == 0) yield return words;
            else
            {
                Press stop = null!;
                stop = Tap(Text("Stop", 13, dark ? Skin.White : Skin.Accent, FontWeights.SemiBold, false), () => { if (faces.Count == 1) c.Remove(faces[0]); else Taking(faces).Open(stop); }, 6, new(5, 2, 5, 2)).Called("Stop ringing").Id("call-stop-ring");
                yield return Row(6, words, stop);
            }
        }
        if (n.Note is { } note) yield return Small(note, dark ? Skin.White : Skin.Warn).With(x => x.TextAlignment = dark ? TextAlignment.Left : TextAlignment.Center);
        if (c.Shown is { } shown) yield return Small(shown, dark ? Skin.White : null).With(x => x.TextAlignment = dark ? TextAlignment.Left : TextAlignment.Center).Id("call-shown");
        if (c.SeenBy is { } seen) yield return Small(seen, dark ? Skin.White : null).Id("call-seen-by");
    }
    private static string Kept(CallNow n) => n.Phase is CallPhase.On or CallPhase.Voicemail ? Here.Calls.Seen || Here.Calls.Sharing || Here.Calls.Camera?.Wanted == true ? "Recorded and transcribed. Video is not recorded." : "Recorded and transcribed" : "";

    private string Sign(CallNow? n)
    {
        var c = Here.Calls;
        return $"{(n is null ? "" : n with { People = [], There = [], Others = [] })}|{string.Join(',', n?.People.Select(p => p.ToString()) ?? [])}|{string.Join(',', n?.People.Where(c.MayRemove).Select(p => p.Who.Id) ?? [])}|{c.MayAdd}|{c.Shown}|{c.Camera?.Wanted}|{c.SeenBy}|{c.Places.Count}|{string.Join(',', c.Places.Select(p => p.Id))}|{c.Seen}";
    }

    // Over the picture: who and how long at the top, and the buttons at the foot.
    private void Over(CallNow n)
    {
        Coming();
        var sign = $"{_as}|{Sign(n)}|{_stage.Lead?.Key}";
        if (sign == _isOver) return;
        _isOver = sign;
        _time = null;
        var col = Col(3, Ai.Beside(Text(Here.Accounts.With(n.Title, n.By), 16, Skin.White, FontWeights.SemiBold, false), n.Group ? null : n.Who, n.By, Skin.White), _timeOver = Text(Words_(n), 13, Skin.B(0xFFFFFF, 0.85), null, false));
        foreach (var l in Lines_(n, true)) col.Children.Add(l);
        col.Children.Add(Text(Kept(n), 11.5, Skin.B(0xFFFFFF, 0.7), null, false));
        _head.Child = Round(col, Skin.B(0x000000, 0.42), 12, new(13, 9, 13, 10));
        _head.At(HorizontalAlignment.Left, VerticalAlignment.Top).Pad(12);
        _foot.Child = Round(Buttons(n, true, _as == As.Small ? 34 : 48, _as == As.Small ? 8 : 12), Skin.B(0x000000, 0.42), _as == As.Small ? 13 : 20, new(_as == As.Small ? 6 : 10));
        _foot.At(HorizontalAlignment.Center, VerticalAlignment.Bottom).Pad(0, 0, 0, _as == As.Small ? 8 : 16);
        if (_as == As.Small) { _head.Show(false); _foot.Show(IsMouseOver); }
        else Stir();
    }

    // Answering goes to the account that is called. The call that was on stays with its own until it ends.
    private static void To(Hub? by) { if (by is not null) Here.Accounts.Use(by); }

    // Somebody else calls, or a call is sent here, while there is a picture: said above it, and nothing is taken away.
    private void Coming()
    {
        var c = Here.Calls;
        var r = c.ToShow.LastOrDefault();
        var o = r is null ? c.Offers.LastOrDefault() : null;
        var sign = $"{_as}|{r}|{o}";
        if (sign == _isComing) return;
        _isComing = sign;
        _coming.Show((r is not null || o is not null) && _as == As.Large);
        if (r is null && o is null) return;
        if (_as == As.Small) { Shrink(false); return; }
        var (who, by) = (r?.From ?? o!.With, r is null ? o!.By : r.By);
        _coming.Child = Round(Row(12, new Avatar(who, 40, by), Col(1, Ai.Beside(Text(Here.Accounts.With(who.Label, by), 15, null, FontWeights.SemiBold, false), who, by), Small(r is null ? "Take your call here?" : Calls.WordsFor(r))).At(v: VerticalAlignment.Center).Grow(), r is not null
            ? Row(8, Btn("Decline", Kind.Second, null, () => c.Decline(r.RingId)), Btn("End and answer", Kind.Primary, null, () => { To(by); c.Answer(r.RingId); }))
            : Row(8, Btn("Not here", Kind.Second, null, () => c.NotHere(o!.RingId)), Btn("End and take it", Kind.Primary, null, () => { To(by); c.Take(o!.RingId); }))), Skin.White, 14, new(12, 9, 9, 9));
        _coming.At(HorizontalAlignment.Center, VerticalAlignment.Top).Pad(12, 12, 12, 0);
    }

    private void Card()
    {
        var c = Here.Calls;
        var sign = $"{Sign(c.Now)}|{string.Join(',', c.ToShow.Select(r => $"{r.RingId}{r.Video}{r.Others.Count}"))}|{string.Join(',', c.Offers.Select(o => o.RingId))}|{c.Waiting is null}|{c.Voice}";
        if (sign == _isCard) return;
        _isCard = sign;
        _time = null;
        if (c.Waiting is not null)
        {
            TextBlock Says(string words, Brush ink) => Text(words, 14, ink).With(t => t.TextAlignment = TextAlignment.Center);
            _card.Child = Col(14, Icon("record", 34, Skin.Bad).Middle(), Title(c.Notice.Before ? "Before your next call" : "Before your first call").Middle(),
                // (On a small screen, or with large text, the words move and both answers stay.)
                Scroll(Col(9, c.Notice.Before ? Says(CallNotice.Changed, Skin.Ink).Id("notice-changed") : null, Says(CallNotice.Recorded, Skin.Second), Says(CallNotice.Heard, Skin.Second))).Grow(), Btn(c.Answers ? "Agree and answer" : "Agree and call", Kind.Primary, null, c.Agree).With(b => b.MinHeight = 40).Id("call-agree"), Btn("Not now", Kind.Quiet, null, c.NotNow).Id("call-not-now"));
            return;
        }
        if (c.ToShow.LastOrDefault() is { } r)
        {
            var busy = c.Busy;
            FrameworkElement Way(string icon, string words, Brush ground, Action go, string id) => Col(6, Round_(icon, words, ground, Skin.White, go, 56, true).Id(id).Middle(), Small(words).Middle());
            void Take(bool video) { To(r.By); c.Answer(r.RingId, video); Activate(); }
            // Two ways to take a video call. With sound only the camera stays off.
            var ways = Row(r.Video ? 26 : 46, Way("phone-disconnect", "Decline", Skin.Bad, () => c.Decline(r.RingId), "call-decline"),
                Way("phone", r.Video ? "Sound only" : busy ? "End and answer" : "Answer", Skin.Good, () => Take(false), "call-answer"),
                r.Video ? Way("video-camera", "Video", Skin.Good, () => Take(true), "call-answer-video") : null);
            _card.Child = Col(6, new Avatar(r.From, 96, r.By).Middle(), Ai.Beside(Title(Here.Accounts.With(r.From.Label, r.By)).With(t => t.TextAlignment = TextAlignment.Center).Middle().Pad(0, 14, 0, 0).Id("call-from"), r.From, r.By), Small(Calls.WordsFor(r)).With(t => t.TextAlignment = TextAlignment.Center), busy && r.Video ? Small("The call you are on ends when you answer.").Middle() : null, new Border().Grow(), ways.Middle());
            return;
        }
        if (c.Offers.LastOrDefault() is { } o)
        {
            _card.Child = Col(6, new Avatar(o.With, 96, o.By).Middle(), Title("Take your call here?").With(t => t.TextAlignment = TextAlignment.Center).Pad(0, 14, 0, 0), Small(o.Group && o.Others.Count > 0 ? Calls.NamesOf([o.With.FirstName, .. o.Others.Select(x => x.FirstName)]) : Here.Accounts.With(o.With.Label, o.By)).With(t => t.TextAlignment = TextAlignment.Center), Small($"It is on {o.From.Called} now.").Middle(), new Border().Grow(),
                Btn(c.Busy ? "End this one and take it" : "Take it here", Kind.Primary, "phone", () => { To(o.By); c.Take(o.RingId); Activate(); }).With(b => b.MinHeight = 40).Id("offer-take"), Btn("Not here", Kind.Quiet, null, () => c.NotHere(o.RingId)).Id("offer-not"));
            return;
        }
        if (c.Now is not { } n) return;
        var state = Small(Words_(n)).With(t => t.TextAlignment = TextAlignment.Center).Id("call-state");
        if (n.Phase == CallPhase.On) _time = state;
        var people = n.People.Count > 0 ? Faces(n.People, n.By) : new Avatar(n.Who, 96, n.By).Middle();
        var col = Col(6, people, Ai.Beside(Title(Here.Accounts.With(n.Title, n.By)).With(t => t.TextAlignment = TextAlignment.Center).Middle().Pad(0, 14, 0, 0), n.Group ? null : n.Who, n.By), state, c.Voice && n.Phase == CallPhase.On ? Row(6, new Dots(Skin.Good), Tiny("Talking")).Middle() : null);
        foreach (var l in Lines_(n, false)) col.Children.Add(l.Middle());
        col.Children.Add(new Border().Grow());
        if (!n.Over && Kept(n) is { Length: > 0 } kept) col.Children.Add(Tiny(kept).Middle().Pad(0, 0, 0, 8));
        col.Children.Add(n.Over ? Row(8, n.Key is { } key ? Btn("Call again", Kind.Second, "phone", () => { c.End(); c.Place(key, n.Title, n.Who, n.Group); }) : null, Btn("Close", Kind.Primary, null, c.End)).Middle() : Buttons(n, false, 50, 9).Middle());
        _card.Child = col;
    }
}
