using System.Windows.Documents;
using System.Windows.Interop;
using NAudio;
using Windows.ApplicationModel.DataTransfer;

namespace Beetle.App.Talk;

/// <summary>
/// A call, opened from its card in a chat (web/call-past.js): who was on it and when they came and left, its recording,
/// what was said, and a voicemail. Each only as far as Silicon Ring lets this person have it.
/// </summary>
public sealed class CallPage : Border
{
    // Ring keeps a recording as Opus in MP4, and makes a WAV for who can't play that. Most of Windows can; a PC that turned out not to asks for the other.
    private static bool _opus = true;
    private static string Kind_ => _opus ? "opus=1" : "opus=";

    private readonly Core.Chat _chat;
    private readonly CallCard _card;
    private readonly string _at;
    private readonly Border _recorded = new();
    private ISheet _sheet = null!;
    private CallPast? _past;
    private CallRecording? _recording;
    private bool _open = true;
    private int _asks;

    public static void Open(Core.Chat chat, CallCard card)
    {
        var page = new CallPage(chat, card);
        page._sheet = Here.Shell.Sheet(card.Text, page, 560, page.Closed);
        page.Read();
    }

    private readonly Repo _repo = Here.Repo;

    private CallPage(Core.Chat chat, CallCard card)
    {
        (_chat, _card, _at) = (chat, card, "/api/calls/" + card.RingId.Enc());
        Child = Col(14, When_(card), new Dots { HorizontalAlignment = HorizontalAlignment.Center, Height = 60 });
        _repo.Fed += Heard;
    }

    private void Closed()
    {
        _open = false;
        _repo.Fed -= Heard;
        if (Player.Now?.StartsWith(_at, StringComparison.Ordinal) == true) Player.Stop();
    }

    // It is back from the archive, or the call that was opened while it went on is over.
    private void Heard(J ev)
    {
        if (ev.Type == "call.recording" && ev.So("ringid") == _card.RingId || ev.Type == "call.log" && ev["call"].So("ringid") == _card.RingId) Read();
    }

    private static TextBlock When_(CallCard c) => Small(CallPast.Said(c)).Pad(0, -8, 0, 0);

    private async void Read()
    {
        try
        {
            var got = new CallPast(await Here.Api.Get($"{_at}/past?{Kind_}"));
            if (!_open) return;
            (_past, _recording) = (got, got.Recording);
            _sheet.Name(got.Call.Text);
            Draw(got);
        }
        catch (ApiError e)
        {
            if (!_open || _past is not null && e.Status is not (403 or 404)) return;
            _past = null;
            Child = Col(12, When_(_card), Small(e.Saying), Btn("Try again", Kind.Second, null, Read).Left());
        }
    }

    // ---------- what there is ----------

    private void Draw(CallPast p)
    {
        var vm = p.Voicemail;
        Recorded();
        Child = Col(16,
            When_(p.Call),
            vm is null ? null : Col(8, vm.Ready ? Sound(vm.Mine ? "Your voicemail" : "Voicemail", "voicemail", p.File(_chat.Title, true), vm.Ms ?? 0) : null,
                !vm.Text.IsBlank() ? Words(vm.Text) : vm.Waiting ? Small("Its words are being written down.") : null),
            _recorded.Show(_recording is not null),
            Col(3, [Head("People"), .. p.People.Select(Person)]),
            p.Lines.Count == 0 ? null : Said(p),
            Foot(p));
    }

    private static TextBlock Head(string words) => Text(words, 13, Skin.Second, FontWeights.SemiBold).Pad(0, 0, 0, 3);

    private static FrameworkElement Person(CallPerson one) => Row(10, new Avatar(Faced(one.Who), 24), Text(one.Name, 14, null, FontWeights.Medium, false).Grow(), Small(one.Words)).Tall(30).Called($"{one.Name}, {one.Words}");

    /// <summary>With the face they have in the list of chats, when they are there.</summary>
    private static Who Faced(Who w) => !w.Me && Here.Repo.Items.FirstOrDefault(i => !i.IsGroup && i.AccountId == w.Id) is { } i ? i.Who with { Name = w.Label } : w;

    private static Selectable Words(string text) => new() { Text = text, FontFamily = Skin.Font, FontSize = 14.5, Foreground = Skin.Ink, TextWrapping = TextWrapping.Wrap };

    /// <summary>The recording as it is now: made in a moment, in Ring's archive, on its way back, or there.</summary>
    private void Recorded()
    {
        var mine = ++_asks;
        if (_recording is not { } r || _past is not { } p) { _recorded.Child = null; return; }
        if (r.Words is not { } words) { _recorded.Child = Sound("Recording", "audio", p.File(_chat.Title), r.Ms ?? p.Call.Ms ?? 0); return; }
        var back = r.State == "archived" ? Btn("Get it back", Kind.Second).Does(async () => { _recording = new CallRecording((await Here.Api.Post($"{_at}/recording/restore?{Kind_}"))["recording"]); Recorded(); }) : null;
        _recorded.Child = Round(Row(10, Icon("microphone", 17, Skin.Soft), Small(words, Skin.Second).Grow(), back), Skin.Muted, 11, new(12, 10, 12, 10));
        if (r.State == "making") Look(mine);
    }

    private async void Look(int mine)
    {
        while (_open && mine == _asks)
        {
            await Task.Delay(4000);
            if (!_open || mine != _asks) return;
            try
            {
                var now = (await Here.Api.Get($"{_at}/recording?{Kind_}")).Opt("recording", x => new CallRecording(x));
                if (!_open || mine != _asks || now?.State == "making") continue;
                _recording = now;
                Recorded();
                _recorded.Show(now is not null);
                if (now?.State == "ready") _times?.Invoke();
            }
            catch (ApiError) { }
        }
    }

    // ---------- the sound ----------

    private Attachment File(string what, string name) => new() { Kind = "audio", Url = $"{_at}/{what}?{Kind_}", Name = name + (_opus ? ".m4a" : ".wav"), Mime = _opus ? "audio/mp4" : "audio/wav" };

    private bool _fetching;
    private async Task Play(string what, string name, double? from, Action<double>? part = null)
    {
        var a = File(what, name);
        if (Player.Now != a.Url)
        {
            // Two lines pressed one after the other are one fetch.
            if (_fetching) return;
            _fetching = true;
            string file;
            try { file = await ChatFiles.Fetch(a, part); } finally { _fetching = false; }
            if (!_open) return;
            try { Player.Toggle(a.Url, file); }
            catch (Exception e) when (e is System.Runtime.InteropServices.COMException or MmException or InvalidOperationException)
            {
                Player.Stop();
                if (!_opus) { Say.Line("This PC can’t play that sound.", "Save", () => Here.Do(() => ChatFiles.Save(a))); return; }
                _opus = false;
                Read();
                return;
            }
        }
        else if (from is null || !Player.Playing) Player.Toggle(a.Url, "");
        if (from is { } to && Player.Length > TimeSpan.Zero) Player.Seek(to / Player.Length.TotalMilliseconds);
    }

    /// <summary>One sound of the call: how far it is, to press at another place, and a way to keep it.</summary>
    private FrameworkElement Sound(string label, string what, string name, int ms)
    {
        var id = File(what, name).Url;
        var time = Tiny("").At(HorizontalAlignment.Right, VerticalAlignment.Center);
        var bar = new Meter_(0, null, 5) { Cursor = Cursors.Hand, VerticalAlignment = VerticalAlignment.Center, IsHitTestVisible = false };
        var track = new Border { Child = bar, Background = Skin.Clear, Height = 16, Cursor = Cursors.Hand };
        var play = IconBtn("play", "Play", null, 34, Skin.AccentStrong, true).With(b => { b.Background = Skin.AccentSoft; b.Radius = new(17); });
        void Far(double p) { if (play.Busy) time.Text = $"Loading… {p:P0}"; }
        play.Does(async () => { await Play(what, name, null, p => Dispatcher.BeginInvoke(() => Far(p))); play.Later(Show); });
        track.MouseLeftButtonDown += (_, e) => { var to = ms * Math.Clamp(e.GetPosition(track).X / Math.Max(1, track.ActualWidth), 0, 1); e.Handled = true; Here.Do(() => Play(what, name, to)); };
        void Show()
        {
            var on = Player.Now == id;
            if (!play.Busy) play.Content = Icon(on && Player.Playing ? "pause" : "play", 18, Skin.AccentStrong, true);
            bar.Value = on ? Player.Part : 0;
            time.Text = $"{CallPast.Clock(on ? (int)Player.At.TotalMilliseconds : 0)} / {CallPast.Clock(ms)}";
        }
        var box = Round(Row(10, play, Col(2, Row(8, Text(label, 13, null, FontWeights.Medium, false).Grow(), time), track).Grow().At(v: VerticalAlignment.Center),
            IconBtn("download-simple", $"Save the {label.ToLowerInvariant()}", null, 32, Skin.Second).Does(() => ChatFiles.Save(File(what, name)))), null, 12, new(8), Skin.Line);
        box.Loaded += (_, _) => { Player.Changed += Show; Show(); };
        box.Unloaded += (_, _) => Player.Changed -= Show;
        return box;
    }

    // ---------- what was said ----------

    // Draws the lines again: their times play the recording once it is there.
    private Action? _times;
    private const int First = 200;

    private FrameworkElement Said(CallPast p)
    {
        var list = Col(0);
        var count = Small("").Show(false);
        var q = "";
        var room = First;
        void Lines()
        {
            var found = p.Found(q);
            var looking = !q.IsBlank();
            count.Text = found.Count == 0 ? "Nothing found" : $"{found.Count} found";
            count.Show(looking);
            list.Children.Clear();
            for (var i = 0; i < Math.Min(room, found.Count); i++) list.Children.Add(Line(p, found[i], looking || i == 0 || Of(found[i - 1].From) != Of(found[i].From), q));
            if (found.Count > room) list.Children.Add(Btn("More", Kind.Quiet, null, () => { room += First; Lines(); }).Middle());
        }
        _times = Lines;
        Lines();
        var box = new Box { Hint = "Search what was said" };
        var turn = 0;
        box.Changes(async t => { var mine = ++turn; await Task.Delay(120); if (mine != turn) return; (q, room) = (t, First); Lines(); });
        return Col(6, Head("What was said").Pad(0), Row(10, box.Grow(), count), list);
        static string Of(Who w) => w.Uuid ?? w.Id;
    }

    private FrameworkElement Line(CallPast p, CallLine l, bool first, string q)
    {
        var words = Words("");
        foreach (var (text, hit) in CallPast.Marked(l.Text, q)) words.Inlines.Add(hit ? new Run(text) { Background = Skin.B(0xFFE58A), Foreground = Skin.Ink } : new Run(text));
        var clock = CallPast.Clock(l.Ms);
        FrameworkElement time = _recording?.State == "ready" ? Tap(Tiny(clock), () => Here.Do(() => Play("audio", p.File(_chat.Title), l.Ms)), 6, new(5, 2, 5, 2)).Tip($"Play from {clock}") : Tiny(clock).Pad(5, 2);
        return Row(10, first ? new Avatar(Faced(l.From), 24).Top() : new Border { Width = 24 }, Col(1, first ? Small(l.Name, Skin.Ink).With(t => t.FontWeight = FontWeights.Medium) : null, words).Grow(), time.Top()).Pad(0, first ? 9 : 2, 0, 0);
    }

    // ---------- what can be done with it ----------

    private FrameworkElement? Foot(CallPast p)
    {
        var back = CallRow.Rings(_chat) ? p.Call.Back : null;
        if (p.Lines.Count == 0 && back is null) return null;
        return Row(8, p.Lines.Count == 0 ? null : Btn("Copy transcript", Kind.Second, "copy", () => { if (Pasteboard.Put(p.Copied)) Say.Line("Transcript copied."); }),
            p.Lines.Count == 0 ? null : Btn("Share", Kind.Second, "share-network", () => Share(p)),
            back is null ? null : Btn(back, Kind.Primary, p.Call.Video ? "video-camera" : "phone", () => { _sheet.Close(); CallRow.Ring(_chat, p.Call.Video); })).Right();
    }

    /// <summary>Through Windows' own share window. Where there is none the words are copied, to paste anywhere.</summary>
    private void Share(CallPast p)
    {
        try
        {
            var window = new WindowInteropHelper(Window.GetWindow(this) ?? Here.Shell).Handle;
            var manager = DataTransferManagerInterop.GetForWindow(window);
            void Ask(DataTransferManager _, DataRequestedEventArgs e)
            {
                manager.DataRequested -= Ask;
                e.Request.Data.Properties.Title = p.Call.Text;
                e.Request.Data.SetText(p.Copied);
            }
            manager.DataRequested += Ask;
            DataTransferManagerInterop.ShowShareUIForWindow(window);
        }
        catch (Exception) { if (Pasteboard.Put(p.Copied)) Say.Line("Transcript copied."); }
    }
}
