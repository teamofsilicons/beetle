using Beetle.App.Sys;

namespace Beetle.App.Talk;

/// <summary>Where a message is written: words, files, a GIF, a voice note, with "/" and "@" as one types.</summary>
public sealed class Composer : Grid
{
    private readonly Core.Chat _c;
    private readonly ChatView _view;
    private readonly Box _box;
    private readonly Flex _above = Col(8), _suggest = Col(0), _extra = Row(0);
    private readonly Border _suggestBox;
    private readonly Press _send, _plus, _voice;
    private readonly Border _modelAt = new(), _card, _recordAt = new();
    private bool _setting;
    private int _picked;
    private VoiceRecorder? _recorder;

    public Composer(ChatView view)
    {
        _view = view;
        _c = view.Chat;
        _box = new Box { Bare = true, AcceptsReturn = true, TextWrapping = TextWrapping.Wrap, MaxHeight = 220, MinHeight = 38, FontSize = 15.5, Padding = new(4, 8, 4, 8), VerticalScrollBarVisibility = ScrollBarVisibility.Auto, VerticalContentAlignment = VerticalAlignment.Center, Hint = "Message" }.Id("composer");
        SpellCheck.SetIsEnabled(_box, true);
        _box.TextChanged += (_, _) => { if (!_setting) _c.Typed(_box.Text, _box.CaretIndex); Buttons(); };
        _box.SelectionChanged += (_, _) => { if (!_setting && _box.CaretIndex != _c.Caret) _c.Typed(_box.Text, _box.CaretIndex); };
        _box.PreviewKeyDown += Keys_;
        DataObject.AddPastingHandler(_box, Pasting);
        CommandManager.AddPreviewCanExecuteHandler(_box, (_, e) => { if (e.Command == ApplicationCommands.Paste && Pasteboard.Try(() => Clipboard.ContainsImage() || Clipboard.ContainsFileDropList())) { e.CanExecute = true; e.Handled = true; } });
        CommandManager.AddPreviewExecutedHandler(_box, (_, e) => { if (e.Command == ApplicationCommands.Paste && PasteFiles()) e.Handled = true; });
        _plus = IconBtn("plus", "Add", Add, 36, Skin.Second).Id("add");
        _voice = IconBtn("microphone", "Record a voice note", () => Record(), 36, Skin.Second).Id("voice");
        _send = new Press { Content = Icon("arrow-up", 18, Skin.White), Background = Skin.Accent, Hover = Skin.B(0x4A72F3), Down = Skin.AccentStrong, Width = 34, Height = 34, Radius = new(11), Margin = new(4, 1, 1, 1) }.Tip("Send").Id("send");
        _send.Click += (_, _) => Send();
        _suggestBox = Round(_suggest, Skin.White, 14, new(5), Skin.Line).With(b => { b.Margin = new(0, 0, 0, 6); b.Visibility = Visibility.Collapsed; b.MaxHeight = 320; });
        var line = Row(2, _plus.Bottom(), _extra.Bottom(), _box.Grow(), _modelAt.Bottom(), _voice.Bottom(), _send.Bottom());
        _card = Round(Col(0, _above, line), Skin.White, 19, new(5), Skin.Line);
        Children.Add(Col(0, _suggestBox, _recordAt, _card).With(c => { c.MaxWidth = 860; c.Margin = new(22, 0, 22, 16); }));
        _recordAt.Visibility = Visibility.Collapsed;
        InputFromChat();
        Refresh();
        _c.Changed += OnChat;
        Unloaded += (_, _) => { _recorder?.Dispose(); _recorder = null; };
    }

    public void Close() { _c.Changed -= OnChat; _recorder?.Dispose(); _recorder = null; }
    public void Focus_() { _box.Focus(); _box.CaretIndex = _box.Text.Length; }

    private void OnChat(Part p)
    {
        if (p.HasFlag(Part.Input)) InputFromChat();
        if ((p & (Part.Composer | Part.Header | Part.Custom)) != 0) Refresh();
        if (p.HasFlag(Part.Suggestions)) Suggestions();
    }

    private void InputFromChat()
    {
        if (_box.Text == _c.Input && _box.CaretIndex == _c.Caret) return;
        _setting = true;
        _box.Text = _c.Input;
        _box.CaretIndex = Math.Clamp(_c.Caret, 0, _box.Text.Length);
        _setting = false;
        Buttons();
    }

    private bool Can(string part) => !_c.Interface.Now.Hides(part);

    /// <summary>What is above the field: an answer, an edit, another device's draft, and the files that go with it.</summary>
    private void Refresh()
    {
        _above.Children.Clear();
        Flex Line(string icon, FrameworkElement words, Action? close, params UIElement?[] acts) => Row(8, [Icon(icon, 16, Skin.Accent), words.Grow(), .. acts, close is null ? null : IconBtn("x", "Close", close, 26, Skin.Soft)]).Pad(9, 5, 4, 0);
        if (_c.OtherDraft is { } other)
            _above.Children.Add(Line("devices", Col(0, Text("You also wrote here on another device", 13, null, FontWeights.Medium), Small(other.Preview ?? "", null, false)), null, Btn("Use that", Kind.Second, null, () => _c.Resolve(true)), Btn("Keep this", Kind.Quiet, null, () => _c.Resolve(false))));
        if (_c.Editing is { } ed) _above.Children.Add(Line("pencil-simple", Col(0, Text("Editing", 13, null, FontWeights.Medium), Small(ed.Snippet, null, false)), _c.EndEdit));
        else if (_c.Reply is { } r) _above.Children.Add(Line("arrow-bend-up-left", Col(0, Text(r.From.Label.OrNull() ?? "Answer", 13, null, FontWeights.Medium), Emoji.Line(r.Text.ReplaceLineEndings(" "), 13, Skin.Soft)), _c.CancelReply));
        if (_c.Attachments.Count > 0)
        {
            var w = new Wrap { Gap = 8, Margin = new(6, 6, 6, 0) };
            foreach (var a in _c.Attachments) w.Children.Add(Chip(a));
            _above.Children.Add(w);
        }
        if (_c.DraftIssue is { } issue) _above.Children.Add(Tiny(issue, Skin.Warn).Pad(10, 3, 0, 0));
        _extra.Children.Clear();
        var mine = _c.Interface.Now.At("composer").ToList();
        foreach (var a in mine.Take(3)) _extra.Children.Add(ChatView.ActionButton(a, () => _view.Run(a)));
        if (mine.Count > 3) { Press more = null!; more = IconBtn("dots-three", "More", () => Menu([.. mine.Skip(3).Select(a => (object)Item(a.Label, Skin.HasIcon(a.Icon) ? a.Icon : null, () => _view.Run(a)))]).Open(more, true), 36, Skin.Second); _extra.Children.Add(more); }
        var (names, def) = _c.Models();
        _modelAt.Child = _c is { Silicon: true, Guest: false } && names.Count > 1 && Can("model") && _c.Editing is null
            ? Choice([.. names.Select(n => (n, NiceModel(n)))], _c.Model ?? def, m => _c.Model = m).With(b => { b.Background = Skin.Clear; b.BorderThickness = new(0); b.Margin = new(0, 2, 2, 2); }).Tip("Model").Id("model") : null;
        _plus.Show(Can("attach") || Can("gif") || Can("emoji"));
        var accent = Tones.Fill(_c.Interface.Now.Theme.GetValueOrDefault("accent"));
        _send.Background = accent is { } a1 ? Skin.Of(a1) : Skin.Accent;
        _send.Hover = accent is { } a2 ? Skin.Of(Skin.Mix(a2, 0xffffff, 0.12)) : Skin.B(0x4A72F3);
        _send.Down = accent is { } a3 ? Skin.Of(Skin.Mix(a3, 0, 0.13)) : Skin.AccentStrong;
        ((TextBlock)_send.Content).Foreground = accent is { } a4 ? Skin.Of(Tones.On(a4)) : Skin.White;
        _box.Hint = _c.Silicon || !_c.Group ? $"Message {(_c.Who.IsSilicon ? _c.Title : _c.Who.FirstName)}" : "Message";
        Buttons();
    }

    public static string NiceModel(string n) => n.Length > 26 ? n[..25] + "…" : n;

    private FrameworkElement Chip(Attachment a)
    {
        var up = a.Local is { } l ? _c.Uploads.GetValueOrDefault(l) : null;
        var close = new Press { Content = Icon("x", 11, Skin.White), Background = Skin.B(0x1b1b1b, 0.75), Hover = Skin.Ink, Down = Skin.Ink, Width = 20, Height = 20, Radius = new(10), HorizontalAlignment = HorizontalAlignment.Right, VerticalAlignment = VerticalAlignment.Top, Margin = new(0, -6, -6, 0) }.Tip("Take out");
        close.Click += (_, _) => _c.Detach(a);
        FrameworkElement body = a.Kind is "image" or "gif"
            ? Fill(new Grid { Width = 72, Height = 72 }, [new Picture(a.Local is { } f && File.Exists(f) ? f : a.Preview.OrNull() ?? a.Url, 12, false, 200), up is null ? null : new Ring(up)])
            : a.Voice ? new AudioLine(a, false) : Media.FileCard(a, 250, up, up is not null);
        return Fill(new Grid(), [body, close]);
    }

    private void Buttons()
    {
        var has = !_box.Text.IsBlank() || _c.Attachments.Count > 0;
        _send.Show(has || _c.Editing is not null || !Can("voice"));
        _send.IsEnabled = has;
        _voice.Show(!has && _c.Editing is null && Can("voice"));
        ((TextBlock)_send.Content).Text = Skin.Glyph(_c.Editing is null ? "arrow-up" : "check");
    }

    private void Send() { _c.Send(); _view.Thread.ToEnd(); _box.Focus(); }

    // ---------- keys ----------

    private void Keys_(object s, KeyEventArgs e)
    {
        var open = _c.Suggestions.Count > 0;
        if (e.Key == Key.ImeProcessed) return;
        switch (e.Key)
        {
            case Key.Down when open: _picked = (_picked + 1) % _c.Suggestions.Count; Suggestions(false); e.Handled = true; break;
            case Key.Up when open: _picked = (_picked + _c.Suggestions.Count - 1) % _c.Suggestions.Count; Suggestions(false); e.Handled = true; break;
            case Key.Tab or Key.Enter when open && Keyboard.Modifiers == ModifierKeys.None: _c.Pick(_c.Suggestions[Math.Clamp(_picked, 0, _c.Suggestions.Count - 1)]); _box.Focus(); e.Handled = true; break;
            case Key.Escape when open: _c.CloseSuggestions(); e.Handled = true; break;
            case Key.Enter when !Keyboard.Modifiers.HasFlag(ModifierKeys.Shift): Send(); e.Handled = true; break;
            case Key.Escape when _c.Editing is not null: _c.EndEdit(); e.Handled = true; break;
            case Key.Escape when _c.Reply is not null: _c.CancelReply(); e.Handled = true; break;
            case Key.Up when _box.Text.Length == 0 && _c.LastEditable is { } last: _c.StartEdit(last); e.Handled = true; break;
            case Key.PageUp: _view.Thread.Page(true); e.Handled = true; break;
            case Key.PageDown: _view.Thread.Page(false); e.Handled = true; break;
        }
    }

    private void Suggestions(bool fresh = true)
    {
        if (fresh) _picked = 0;
        _suggest.Children.Clear();
        for (var i = 0; i < _c.Suggestions.Count; i++)
        {
            var x = _c.Suggestions[i];
            var b = Tap(Row(10, x.Who is { } w ? new Avatar(w, 26) : Icon(x.Icon ?? "slash", 17, Skin.Second).With(t => t.Width = 26), Text(x.Title, 14.5, null, FontWeights.Medium, false), Small(x.Detail, null, false).Grow()).Pad(8, 5), () => { _c.Pick(x); _box.Focus(); }).Called(x.Title);
            if (i == _picked) b.Background = Skin.Muted;
            _suggest.Children.Add(b);
        }
        _suggestBox.Show(_c.Suggestions.Count > 0);
    }

    // ---------- files ----------

    private void Add() => Menu(
        Can("attach") ? Item("Photo or file", "paperclip", PickFiles) : null, Can("attach") ? Item("Camera", "camera", TakePhoto) : null,
        Can("attach") && !_c.Guest && Here.Repo.Features.Briefcase ? Item("From Briefcase", "briefcase", PickBriefcase) : null,
        Can("gif") && Here.Repo.Features.Gifs ? Item("GIF", "gif", PickGif) : null, Can("gif") && Here.Repo.Features.Stickers ? Item("Sticker", "sticker", PickSticker) : null,
        Can("emoji") ? Item("Emoji", "smiley", PickEmoji) : null).Open(_plus, true);

    public void PickFiles()
    {
        var d = new Microsoft.Win32.OpenFileDialog { Multiselect = true, Title = "Attach files", Filter = "All files|*.*|Pictures and videos|*.png;*.jpg;*.jpeg;*.gif;*.webp;*.heic;*.mp4;*.mov;*.webm" };
        if (d.ShowDialog(Here.Shell) == true) Attach(d.FileNames);
    }

    public void PickGif() => Pickers.Gif(_plus, g => { _c.AttachGif(g); _box.Focus(); });
    public void PickSticker() => Pickers.Sticker(_plus, s => { _c.Send(s); _view.Thread.ToEnd(); _box.Focus(); });
    public void PickBriefcase() => BriefcaseSheet.Open(link => { _c.AddLink(link); _box.Focus(); });
    public void PickEmoji() => Pickers.Emoji(_plus, (e, _) => { _c.InsertText(e); _box.Focus(); }, true);
    public void TakePhoto() => CameraSheet.Open(f => { _c.Attach(f, "Photo.jpg", "image/jpeg"); _box.Focus(); });

    public void Attach(IEnumerable<string> files)
    {
        foreach (var f in files)
        {
            if (Directory.Exists(f)) { Say.Line("A folder can’t be sent. Send the files in it."); continue; }
            if (File.Exists(f)) _c.Attach(f);
        }
        _box.Focus();
    }

    private void Pasting(object s, DataObjectPastingEventArgs e)
    {
        // Only plain words come in, whatever they looked like where they were copied.
        if (e.SourceDataObject.GetDataPresent(DataFormats.UnicodeText, true) && e.SourceDataObject.GetData(DataFormats.UnicodeText, true) is string t) e.DataObject = new DataObject(DataFormats.UnicodeText, t);
    }

    private bool PasteFiles()
    {
        if (Pasteboard.Try(() => Clipboard.ContainsFileDropList() ? Clipboard.GetFileDropList().Cast<string>().ToList() : null) is { Count: > 0 } files) { Attach(files); return true; }
        if (Pasteboard.Try(() => Clipboard.ContainsText()) || Pasteboard.Try(() => Clipboard.ContainsImage() ? Clipboard.GetImage() : null) is not { } image) return false;
        var file = Path.Combine(Here.Hub.Places.Files, $"Pasted {DateTime.Now:yyyy-MM-dd HH.mm.ss.fff}.png");
        var png = new System.Windows.Media.Imaging.PngBitmapEncoder { Frames = { System.Windows.Media.Imaging.BitmapFrame.Create(image) } };
        using (var f = File.Create(file)) png.Save(f);
        _c.Attach(file, "Picture.png", "image/png");
        return true;
    }

    // ---------- a voice note ----------

    public async void Record()
    {
        if (_recorder is not null) return;
        if (Here.Calls.Busy) { Say.Line("The microphone is your call’s until it is over."); return; }
        try { _recorder = await VoiceRecorder.Start(Here.Hub.Places.Files); }
        catch (PcProblem e) { Say.Line(e.Message, e.Settings is null ? null : "Settings", e.Settings is { } u ? () => Settings_.Open(u) : null); return; }
        Player.Stop();
        var time = Text("0:00", 15, Skin.Ink, FontWeights.Medium);
        var bars = new Levels();
        var dot = Round(null, Skin.Bad, 5).Wide(10).Tall(10);
        var r = _recorder;
        void End() { Here.Calls.Changed -= Called; _recorder = null; _recordAt.Child = null; _recordAt.Show(false); _card.Show(true); _box.Focus(); }
        async void Finish(bool send) { Here.Calls.Changed -= Called; var ms = r.Ms; var f = await r.Finish(); End(); if (f is null || ms < 400) return; _c.Voice(f, ms, send); if (send) _view.Thread.ToEnd(); }
        // The microphone is the call's now. What was said so far is kept, to listen to and send later.
        void Called() { if (_recorder != r) Here.Calls.Changed -= Called; else if (Here.Calls.Busy) Finish(false); }
        var go = new Press { Content = Icon("arrow-up", 18, Skin.White), Background = Skin.Accent, Hover = Skin.B(0x4A72F3), Down = Skin.AccentStrong, Width = 34, Height = 34, Radius = new(11) }.Tip("Send").Id("voice-send");
        go.Click += (_, _) => Finish(true);
        _recordAt.Child = Round(Row(10, IconBtn("trash", "Throw away", () => { r.Dispose(); End(); }, 34, Skin.Soft), dot.At(v: VerticalAlignment.Center), time, bars.Grow(), Btn("Listen first", Kind.Quiet, null, () => Finish(false)), go), Skin.White, 19, new(6), Skin.Line);
        Media.Every(TimeSpan.FromMilliseconds(80), time, () => { time.Text = When.Duration(r.Ms); bars.Add(r.Level); dot.Opacity = r.Ms / 500 % 2 == 0 ? 1 : 0.35; });
        r.Broke += () => Dispatcher.BeginInvoke(() => { if (_recorder == r) { Say.Line("The microphone went away."); Finish(false); } });
        _card.Show(false);
        _recordAt.Show(true);
        go.Focus();
        Here.Calls.Changed += Called;
        // One may have started while the microphone did.
        Called();
    }
}

/// <summary>How loud it is, as it goes.</summary>
public sealed class Levels : FrameworkElement
{
    private readonly List<double> _all = [];
    public void Add(double v) { _all.Add(v); if (_all.Count > 400) _all.RemoveRange(0, 100); InvalidateVisual(); }
    protected override void OnRender(DrawingContext d)
    {
        var n = (int)(ActualWidth / 5);
        var list = _all.TakeLast(n).ToList();
        for (var i = 0; i < list.Count; i++) { var h = 3 + Math.Clamp(list[i], 0, 1) * (Math.Min(30, ActualHeight) - 3); d.DrawRoundedRectangle(Skin.Accent, null, new Rect(ActualWidth - (list.Count - i) * 5, (ActualHeight - h) / 2, 3, h), 1.5, 1.5); }
    }
}
