using Beetle.App.Sys;

namespace Beetle.App.Views;

/// <summary>Calls have a window of their own: small, on top while it rings, and out of the way of the chat.</summary>
public sealed class CallWindow : Window
{
    private static CallWindow? _open;
    private readonly Border _in = new() { Padding = new(22, 26, 22, 22) };
    private string _is = "";
    private TextBlock? _time;

    private CallWindow()
    {
        Title = "Call";
        Icon = Here.Shell.Icon;
        Width = 330;
        Height = 430;
        ResizeMode = ResizeMode.CanMinimize;
        Background = Skin.White;
        FontFamily = Skin.Font;
        UseLayoutRounding = true;
        ShowActivated = false;
        Content = _in;
        SourceInitialized += (_, _) => Native.Frame(this, 0xFFFFFF);
        var a = SystemParameters.WorkArea;
        (Left, Top) = (a.Right - Width - 24, a.Bottom - Height - 24);
        Media_();
        Closing += (_, _) =>
        {
            _open = null;
            foreach (var r in Here.Calls.Rings.ToList()) Here.Calls.Decline(r.RingId);
            if (Here.Calls.Waiting is not null) Here.Calls.NotNow();
            if (Here.Calls.Now is not null) Here.Calls.End();
        };
        KeyDown += (_, e) => { if (e.Key == Key.M && Here.Calls.Now is { Over: false } n) Here.Calls.Mute(!n.Muted); else if (e.Key == Key.Escape && Here.Calls.Now is { Over: true }) Close(); };
    }

    private void Media_() => Talk.Media.Every(TimeSpan.FromSeconds(1), _in, () => { if (_time is not null && Here.Calls.Now?.AnsweredAt is { } at) _time.Text = When.Duration((int)(DateTimeOffset.Now - at).TotalMilliseconds); });

    /// <summary>Opens, changes and closes with what the calls say.</summary>
    public static void Follow()
    {
        var c = Here.Calls;
        if (c.Now is null && c.Rings.Count == 0 && c.Waiting is null) { var w = _open; _open = null; w?.Close(); return; }
        if (_open is null) { _open = new(); _open.Show(); }
        _open.Topmost = c.Rings.Count > 0;
        if (c.Rings.Count > 0) Native.Flash(_open);
        if (c.Waiting is not null) _open.Activate();
        _open.Draw();
    }

    private static Press Round_(string icon, string words, Brush ground, Brush ink, Action go) =>
        new Press { Content = Icon(icon, 23, ink), Background = ground, Hover = Skin.Of(Skin.Mix(Rgb(ground), 0, 0.08)), Down = Skin.Of(Skin.Mix(Rgb(ground), 0, 0.16)), Width = 56, Height = 56, Radius = new(18) }.Tip(words).With(b => b.Click += (_, _) => go());
    private static int Rgb(Brush b) { var c = ((SolidColorBrush)b).Color; return c.R << 16 | c.G << 8 | c.B; }

    private void Draw()
    {
        var c = Here.Calls;
        var sign = $"{c.Now}|{string.Join(',', c.Now?.People.Select(p => p.ToString()) ?? [])}|{string.Join(',', c.Rings.Select(r => r.RingId))}|{c.Waiting is null}|{c.Voice}";
        if (sign == _is) return;
        _is = sign;
        _time = null;
        if (c.Waiting is not null)
        {
            _in.Child = Col(14, Icon("record", 34, Skin.Bad).Middle(), Title("Calls are recorded").Middle(), Text("Silicon Ring records calls and writes them down, so that you and your silicons can look back at them. Everyone on the call is told.", 14, Skin.Second).With(t => t.TextAlignment = TextAlignment.Center),
                new Border().Grow(), Btn("Agree and go on", Kind.Primary, null, c.Agree).With(b => b.MinHeight = 40).Id("call-agree"), Btn("Not now", Kind.Quiet, null, c.NotNow));
            return;
        }
        if (c.Rings.LastOrDefault() is { } r)
        {
            var busy = c.Busy;
            _in.Child = Col(6, new Avatar(r.From, 96).Middle(), Title(r.From.Label).With(t => t.TextAlignment = TextAlignment.Center).Pad(0, 14, 0, 0), Small(Calls.WordsFor(r)).With(t => t.TextAlignment = TextAlignment.Center), new Border().Grow(),
                Row(46, Col(6, Round_("phone-disconnect", "Decline", Skin.Bad, Skin.White, () => c.Decline(r.RingId)).Id("call-decline"), Small("Decline").Middle()), Col(6, Round_("phone", "Answer", Skin.Good, Skin.White, () => { c.Answer(r.RingId); Activate(); }).Id("call-answer"), Small(busy ? "End and answer" : "Answer").Middle())).Middle());
            return;
        }
        if (c.Now is not { } n) return;
        var words = n.Phase == CallPhase.On && n.AnsweredAt is { } at ? When.Duration((int)(DateTimeOffset.Now - at).TotalMilliseconds) : n.Words;
        var state = Small(words).With(t => t.TextAlignment = TextAlignment.Center);
        if (n.Phase == CallPhase.On) _time = state;
        var people = n.Group && n.People.Count > 0 ? (FrameworkElement)new WrapPanel { HorizontalAlignment = HorizontalAlignment.Center }.With(w => { foreach (var p in n.People.Take(12)) w.Children.Add(Col(4, new Avatar(p.Who, 48) { Opacity = p.On ? 1 : 0.4 }, Tiny(p.Who.FirstName).Middle()).Pad(7)); }) : new Avatar(n.Who, 96).Middle();
        _in.Child = Col(6, people, Title(n.Title).With(t => t.TextAlignment = TextAlignment.Center).Pad(0, 14, 0, 0), state, c.Voice && n.Phase == CallPhase.On ? Row(6, new Dots(Skin.Good), Tiny("Talking")).Middle() : null,
            n.Note is { } note ? Small(note, Skin.Warn).With(t => t.TextAlignment = TextAlignment.Center) : null, n.Heard is { } heard ? Small("“" + Words.Clip(heard, 160) + "”").With(t => t.TextAlignment = TextAlignment.Center) : null, new Border().Grow(),
            n.Over ? Row(8, n.Key is { } key ? Btn("Call again", Kind.Second, "phone", () => { c.End(); c.Place(key, n.Title, n.Who, n.Group); }) : null, Btn("Close", Kind.Primary, null, c.End)).Middle()
                : Row(22, Round_(n.Muted || n.MicOff ? "microphone-slash" : "microphone", n.MicOff ? "The microphone is off" : n.Muted ? "Unmute (M)" : "Mute (M)", n.Muted ? Skin.Primary : Skin.Muted, n.Muted ? Skin.White : Skin.Ink, () => { if (n.MicOff) Settings_.Open("ms-settings:privacy-microphone"); else c.Mute(!n.Muted); }),
                    n.Key is { } k ? Round_("chat-circle", "Open the chat", Skin.Muted, Skin.Ink, () => { Here.Shell.Raise(); Here.Shell.OpenChat(k); }) : null, Round_("phone-disconnect", "End", Skin.Bad, Skin.White, c.End).Id("call-end")).Middle());
    }
}
